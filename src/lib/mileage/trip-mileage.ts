import {
  getCachedMileageReading,
  normalizeMileageAt,
  preloadMileageCache,
} from "./mileage-cache";

const ROUTING_BASE_URL = process.env.NEXT_PUBLIC_ROUTING;
const API_KEY = process.env.MAYSENE_API_KEY;

export type MileageReading = {
  km: number | null;
  time: string | null;
  error?: string;
};

export type TripMileage = {
  openingKm: string;
  closingKm: string;
  actualKm: string;
};

export function isMileageConfigured(): boolean {
  return Boolean(ROUTING_BASE_URL);
}

export function isValidMileageDate(value: string): boolean {
  return !Number.isNaN(Date.parse(value));
}

export async function fetchMileageAt(
  reg: string,
  at: string,
  timeoutMs = 8000
): Promise<MileageReading> {
  const url = `${ROUTING_BASE_URL}/api/vehicle/${encodeURIComponent(reg)}/mileage/start?at=${encodeURIComponent(at)}`;

  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(API_KEY ? { "x-api-key": API_KEY } : {}),
    },
    cache: "no-store",
    signal: AbortSignal.timeout(Math.max(500, timeoutMs)),
  });

  if (!response.ok) {
    return { km: null, time: null, error: `HTTP ${response.status}` };
  }

  const payload = await response.json();
  const data = payload?.data;

  return {
    km: typeof data?.start_mileage === "number" ? data.start_mileage : null,
    time: data?.mileage_time ?? null,
  };
}

/**
 * Mirrors the behaviour of /api/vehicle/mileage/trip, returning the formatted
 * strings used by the load-plan summary export.
 */
export async function getTripMileage(
  reg: string,
  openingAt: string,
  closingAt?: string,
  options?: { timeoutMs?: number; cachePreloaded?: boolean }
): Promise<TripMileage> {
  if (
    !ROUTING_BASE_URL ||
    !reg ||
    !openingAt ||
    !isValidMileageDate(openingAt) ||
    (closingAt && !isValidMileageDate(closingAt))
  ) {
    return { openingKm: "", closingKm: "", actualKm: "" };
  }

  const openingIso = normalizeMileageAt(openingAt);
  const closingIso = closingAt ? normalizeMileageAt(closingAt) : null;
  if (!openingIso) {
    return { openingKm: "", closingKm: "", actualKm: "" };
  }

  if (!options?.cachePreloaded) {
    await preloadMileageCache([
      { reg, at: openingIso },
      ...(closingIso ? [{ reg, at: closingIso }] : []),
    ]);
  }

  const timeoutMs = options?.timeoutMs ?? 8000;
  const fetchReading = (atIso: string) =>
    getCachedMileageReading(reg, atIso, () =>
      fetchMileageAt(reg, atIso, timeoutMs).catch(() => ({
        km: null,
        time: null,
      }))
    );

  const [opening, closing] = await Promise.all([
    fetchReading(openingIso),
    closingIso ? fetchReading(closingIso) : Promise.resolve(null),
  ]);

  const openingKm = opening?.km != null ? String(opening.km) : "";
  const closingKm =
    closing?.km != null ? String(closing.km) : "";
  const actualKm =
    opening?.km != null && closing?.km != null
      ? String(closing.km - opening.km)
      : "";

  return { openingKm, closingKm, actualKm };
}
