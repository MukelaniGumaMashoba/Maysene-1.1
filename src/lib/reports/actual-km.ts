import {
  flushPendingMileageWrites,
  normalizeMileageAt,
  preloadMileageCache,
} from "@/lib/mileage/mileage-cache";
import {
  getTripMileage,
  isMileageConfigured,
} from "@/lib/mileage/trip-mileage";

export interface ActualKmRow {
  fleet: string;
  estimatedDistance: number;
  actualDistance: number;
}

export interface ActualKmOptions {
  deadlineMs?: number;
  timeoutMs?: number;
  concurrency?: number;
}

const DEFAULT_CONCURRENCY = 16;
const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_DEADLINE_MS = 15000;

function round2(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function vehicleKey(row: ActualKmRow): string {
  const reg = String(row.fleet ?? "").trim();
  if (!reg || reg.toLowerCase() === "unassigned") return "";
  return reg;
}

/**
 * Reads each vehicle's odometer at the start and end of the report date range
 * (Africa/Johannesburg) and returns closing - opening in km.
 */
export async function getVehiclePeriodActualKm(
  registrations: string[],
  from: string,
  to: string,
  options?: ActualKmOptions
): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (!isMileageConfigured()) return result;

  const uniqueRegs = Array.from(
    new Set(
      registrations
        .map((reg) => String(reg ?? "").trim())
        .filter((reg) => reg && reg.toLowerCase() !== "unassigned")
    )
  );
  if (uniqueRegs.length === 0) return result;

  const openingIso = normalizeMileageAt(`${from}T00:00:00+02:00`);
  const closingIso = normalizeMileageAt(`${to}T23:59:59+02:00`);
  if (!openingIso || !closingIso) return result;

  const deadline = Date.now() + (options?.deadlineMs ?? DEFAULT_DEADLINE_MS);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const concurrency = Math.max(1, options?.concurrency ?? DEFAULT_CONCURRENCY);

  try {
    await preloadMileageCache(
      uniqueRegs.flatMap((reg) => [
        { reg, at: openingIso },
        { reg, at: closingIso },
      ])
    );
  } catch {
    // Cache preload failures are non-fatal; readings are fetched directly.
  }

  let nextIndex = 0;
  const worker = async () => {
    for (;;) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= uniqueRegs.length) return;

      const remaining = deadline - Date.now();
      if (remaining <= 0) return;

      const reg = uniqueRegs[index];
      try {
        const mileage = await getTripMileage(reg, openingIso, closingIso, {
          timeoutMs: Math.min(timeoutMs, remaining),
          cachePreloaded: true,
        });
        if (mileage.openingKm !== "" && mileage.closingKm !== "") {
          const diff =
            Number(mileage.closingKm) - Number(mileage.openingKm);
          if (Number.isFinite(diff) && diff >= 0) {
            result.set(reg, round2(diff));
          }
        }
      } catch {
        // Keep the vehicle's existing actual values if mileage is unavailable.
      }
    }
  };

  const workers = Array.from(
    { length: Math.min(concurrency, uniqueRegs.length) },
    () => worker()
  );
  await Promise.all(workers);

  try {
    await flushPendingMileageWrites();
  } catch {
    // Cache write failures must not fail a report.
  }

  return result;
}

/**
 * Fills actual distance where trips have no stored actual value by allocating
 * each vehicle's period mileage across its trips, weighted by estimated km.
 * Trips with a stored actual distance are preserved and deducted from the
 * vehicle total so mileage is never double counted.
 */
export async function enrichBaseRowsActualKm<T extends ActualKmRow>(
  rows: T[],
  from: string,
  to: string,
  options?: ActualKmOptions
): Promise<T[]> {
  if (rows.length === 0) return rows;

  const periodByVehicle = await getVehiclePeriodActualKm(
    rows.map(vehicleKey),
    from,
    to,
    options
  );
  if (periodByVehicle.size === 0) return rows;

  const result = rows.map((row) => ({ ...row }));
  const indicesByVehicle = new Map<string, number[]>();

  result.forEach((row, index) => {
    const reg = vehicleKey(row);
    if (!reg || !periodByVehicle.has(reg)) return;
    const list = indicesByVehicle.get(reg) ?? [];
    list.push(index);
    indicesByVehicle.set(reg, list);
  });

  for (const [reg, indices] of indicesByVehicle) {
    const periodTotal = periodByVehicle.get(reg) ?? 0;
    if (!(periodTotal > 0)) continue;

    let knownActual = 0;
    const fallbackIndices: number[] = [];

    for (const index of indices) {
      const actual = Number(result[index].actualDistance ?? 0);
      if (Number.isFinite(actual) && actual > 0) {
        knownActual += actual;
      } else {
        fallbackIndices.push(index);
      }
    }

    if (fallbackIndices.length === 0) continue;

    const residual = round2(Math.max(0, periodTotal - knownActual));
    if (!(residual > 0)) continue;

    const rawWeights = fallbackIndices.map((index) => {
      const estimated = Number(result[index].estimatedDistance ?? 0);
      return Number.isFinite(estimated) && estimated > 0 ? estimated : 0;
    });
    const hasWeights = rawWeights.some((weight) => weight > 0);
    const weights = hasWeights
      ? rawWeights
      : fallbackIndices.map(() => 1);
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    if (!(totalWeight > 0)) continue;

    let lastEligible = -1;
    for (let i = 0; i < weights.length; i += 1) {
      if (weights[i] > 0) lastEligible = i;
    }

    let allocated = 0;
    for (let i = 0; i < fallbackIndices.length; i += 1) {
      if (weights[i] <= 0) continue;
      const rowIndex = fallbackIndices[i];
      let amount: number;
      if (i === lastEligible) {
        amount = round2(residual - allocated);
      } else {
        amount = round2((residual * weights[i]) / totalWeight);
        allocated = round2(allocated + amount);
      }
      result[rowIndex] = {
        ...result[rowIndex],
        actualDistance: Math.max(0, amount),
      };
    }
  }

  return result;
}
