import {
  flushPendingMileageWrites,
  normalizeMileageAt,
  preloadMileageCache,
  type MileageCacheKey,
} from "../mileage/mileage-cache";
import { getTripMileage, isMileageConfigured } from "../mileage/trip-mileage";
import { createdAtBounds } from "./dates";
import {
  buildLoadPlanSummaryRow,
  getTripMileageRequest,
  TRIP_EXPORT_COLUMNS,
} from "./load-plan-summary";
import {
  mapSummaryRow,
  metricsFromBaseRows,
  type BaseMetricInput,
  type ReportGroupBy,
  type SummaryDailyRow,
  type SummaryGroup,
} from "./types";

const PAGE_SIZE = 1000;
const MILEAGE_CONCURRENCY = 16;
const EXPORT_MILEAGE_DEADLINE_MS = 120_000;
const DETAIL_MILEAGE_DEADLINE_MS = 12_000;
const MILEAGE_TIMEOUT_MS = 8000;

export type ReportDimension =
  | "total"
  | "driver"
  | "fleet"
  | "customer"
  | "status";

export type ReportClient = any;

export async function fetchAllRpc(
  supabase: ReportClient,
  fn: string,
  params: Record<string, unknown>
): Promise<any[]> {
  const rows: any[] = [];
  let from = 0;

  for (;;) {
    const { data, error } = await supabase
      .rpc(fn, params)
      .range(from, from + PAGE_SIZE - 1);

    if (error) throw new Error(error.message);

    const batch = (data ?? []) as any[];
    rows.push(...batch);

    if (batch.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return rows;
}

export async function getSummaryDaily(
  supabase: ReportClient,
  from: string,
  to: string,
  dimension: string
): Promise<SummaryDailyRow[]> {
  const rows = await fetchAllRpc(supabase, "get_trip_report_daily", {
    p_from: from,
    p_to: to,
    p_dimension: dimension,
  });
  return rows.map((row) => mapSummaryRow(row));
}

/**
 * Fetch daily summary rows for one or more dimensions in a single call.
 * The RPC refreshes dirty historical dates first, reads history from the
 * summary table and computes today live once.
 */
export async function getReportDashboardRows(
  supabase: ReportClient,
  from: string,
  to: string,
  dimensions: ReportDimension[]
): Promise<Record<ReportDimension, SummaryDailyRow[]>> {
  const wanted = Array.from(new Set(dimensions));
  const { data, error } = await supabase.rpc("report_trip_dashboard", {
    p_from: from,
    p_to: to,
    p_dimensions: wanted,
  });
  if (error) throw new Error(error.message);

  const payload = (Array.isArray(data) ? data[0] : data) as {
    rows?: Record<string, unknown>[];
  } | null;
  const grouped = Object.fromEntries(
    wanted.map((dimension) => [dimension, [] as SummaryDailyRow[]])
  ) as Record<ReportDimension, SummaryDailyRow[]>;

  for (const row of payload?.rows ?? []) {
    const dimension = String(row.dimension ?? "");
    if (!(dimension in grouped)) continue;
    grouped[dimension as ReportDimension].push(mapSummaryRow(row));
  }

  return grouped;
}

export type BaseRow = BaseMetricInput & {
  tripPk: number;
  createdDate: string;
  tripId: string;
  tripStatus: string;
  cargo: string;
  origin: string;
  destination: string;
  customer: string;
  fleet: string;
  drivers: string[];
  driverNames: string;
  acceptedAt: string | null;
  completedAt: string | null;
  plannedStartAt: string | null;
  plannedEndAt: string | null;
  actualStartAt: string | null;
  actualEndAt: string | null;
  category: string;
};

function mapBaseRow(row: Record<string, any>): BaseRow {
  return {
    tripPk: Number(row.trip_pk ?? 0),
    createdDate: String(row.created_date ?? ""),
    tripId: String(row.trip_id ?? ""),
    tripStatus: String(row.trip_status ?? ""),
    cargo: String(row.cargo ?? ""),
    origin: String(row.origin ?? ""),
    destination: String(row.destination ?? ""),
    customer: String(row.customer ?? "Unassigned"),
    fleet: String(row.fleet ?? "Unassigned"),
    drivers: Array.isArray(row.drivers) ? row.drivers.map(String) : [],
    driverNames: String(row.driver_names ?? ""),
    hasAccepted: Boolean(row.has_accepted),
    hasCompleted: Boolean(row.has_completed),
    acceptedAt: row.accepted_at ?? null,
    completedAt: row.completed_at ?? null,
    plannedStartAt: row.planned_start_at ?? null,
    plannedEndAt: row.planned_end_at ?? null,
    actualStartAt: row.actual_start_at ?? null,
    actualEndAt: row.actual_end_at ?? null,
    delayHours: row.delay_hours == null ? null : Number(row.delay_hours),
    turnaroundHours:
      row.turnaround_hours == null ? null : Number(row.turnaround_hours),
    actualHours: row.actual_hours == null ? null : Number(row.actual_hours),
    estimatedDistance: Number(row.estimated_distance ?? 0),
    actualDistance: Number(row.actual_distance ?? 0),
    delayStatus: String(row.delay_status ?? "in_progress"),
    category: String(row.category ?? "outstanding"),
  };
}

export async function getBaseRows(
  supabase: ReportClient,
  from: string,
  to: string
): Promise<BaseRow[]> {
  const rows = await fetchAllRpc(supabase, "report_trip_base", {
    p_from: from,
    p_to: to,
  });
  return rows.map(mapBaseRow);
}

export function groupBaseRows(
  rows: BaseRow[],
  groupBy: ReportGroupBy
): SummaryGroup[] {
  const map = new Map<string, BaseRow[]>();

  const push = (key: string, row: BaseRow) => {
    const list = map.get(key) ?? [];
    list.push(row);
    map.set(key, list);
  };

  for (const row of rows) {
    if (groupBy === "driver") {
      const drivers = row.drivers.length > 0 ? row.drivers : ["Unassigned"];
      for (const driver of drivers) push(driver || "Unassigned", row);
    } else if (groupBy === "fleet") {
      push(row.fleet || "Unassigned", row);
    } else {
      push(row.customer || "Unassigned", row);
    }
  }

  return Array.from(map.entries())
    .map(([key, list]) => ({ key, metrics: metricsFromBaseRows(list) }))
    .sort((a, b) => {
      if (b.metrics.issued !== a.metrics.issued) {
        return b.metrics.issued - a.metrics.issued;
      }
      return a.key.localeCompare(b.key);
    });
}

export function statusBreakdownFromBase(
  rows: BaseRow[]
): { key: string; count: number }[] {
  const map = new Map<string, number>();
  for (const row of rows) {
    const key = row.tripStatus || "unknown";
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return Array.from(map.entries())
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

export async function getTripsPage(
  supabase: ReportClient,
  from: string,
  to: string,
  page: number,
  pageSize: number
): Promise<{ trips: any[]; total: number }> {
  const { start, end } = createdAtBounds(from, to);
  const fromIndex = page * pageSize;
  const toIndex = fromIndex + pageSize - 1;

  const { data, error, count } = await supabase
    .from("trips")
    .select(TRIP_EXPORT_COLUMNS, { count: "exact" })
    .gte("created_at", start)
    .lt("created_at", end)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .range(fromIndex, toIndex);

  if (error) throw new Error(error.message);
  return { trips: data ?? [], total: count ?? 0 };
}

export async function getAllTripsForExport(
  supabase: ReportClient,
  from: string,
  to: string
): Promise<any[]> {
  const { start, end } = createdAtBounds(from, to);
  const rows: any[] = [];
  let fromIndex = 0;

  for (;;) {
    const { data, error } = await supabase
      .from("trips")
      .select(TRIP_EXPORT_COLUMNS)
      .gte("created_at", start)
      .lt("created_at", end)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(fromIndex, fromIndex + PAGE_SIZE - 1);

    if (error) throw new Error(error.message);

    const batch = (data ?? []) as any[];
    rows.push(...batch);

    if (batch.length < PAGE_SIZE) break;

    fromIndex = rows.length;
    if (fromIndex > 1_000_000) break;
  }

  return rows;
}

export async function buildExactSummaryRows(
  trips: any[],
  options?: { deadlineMs?: number; concurrency?: number }
): Promise<Record<string, string | number>[]> {
  const results: Record<string, string | number>[] = new Array(trips.length);
  if (trips.length === 0) return results;

  let nextIndex = 0;
  const mileageConfigured = isMileageConfigured();
  const deadline =
    Date.now() + (options?.deadlineMs ?? EXPORT_MILEAGE_DEADLINE_MS);
  const concurrency = Math.max(1, options?.concurrency ?? MILEAGE_CONCURRENCY);

  const requests = trips.map((trip) => getTripMileageRequest(trip));

  // Preload all cached readings for the page/batch in one database call.
  if (mileageConfigured) {
    const keys: MileageCacheKey[] = [];
    for (const request of requests) {
      if (!request.reg) continue;
      const openingIso = normalizeMileageAt(request.openingAt);
      if (openingIso) keys.push({ reg: request.reg, at: openingIso });
      if (request.closingAt) {
        const closingIso = normalizeMileageAt(request.closingAt);
        if (closingIso) keys.push({ reg: request.reg, at: closingIso });
      }
    }
    if (keys.length > 0) {
      try {
        await preloadMileageCache(keys);
      } catch {
        // Cache failures are non-fatal.
      }
    }
  }

  const worker = async () => {
    for (;;) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= trips.length) return;

      const trip = trips[index];
      const request = requests[index];

      let mileage = { openingKm: "", closingKm: "", actualKm: "" };
      const remaining = deadline - Date.now();
      if (mileageConfigured && remaining > 0) {
        try {
          mileage = await getTripMileage(
            request.reg,
            request.openingAt,
            request.closingAt,
            {
              timeoutMs: Math.min(MILEAGE_TIMEOUT_MS, remaining),
              cachePreloaded: true,
            }
          );
        } catch {
          // keep blanks, same as the single-load report
        }
      }

      results[index] = buildLoadPlanSummaryRow(trip, mileage);
    }
  };

  const workers = Array.from(
    { length: Math.min(concurrency, Math.max(1, trips.length)) },
    () => worker()
  );
  await Promise.all(workers);

  if (mileageConfigured) {
    try {
      await flushPendingMileageWrites();
    } catch {
      // Cache write failures must not fail the report.
    }
  }

  return results;
}

export async function getExactSummaryPage(
  supabase: ReportClient,
  from: string,
  to: string,
  page: number,
  pageSize: number
): Promise<{ rows: Record<string, string | number>[]; total: number }> {
  const { trips, total } = await getTripsPage(
    supabase,
    from,
    to,
    page,
    pageSize
  );
  const rows = await buildExactSummaryRows(trips, {
    deadlineMs: DETAIL_MILEAGE_DEADLINE_MS,
    concurrency: MILEAGE_CONCURRENCY,
  });
  return { rows, total };
}
