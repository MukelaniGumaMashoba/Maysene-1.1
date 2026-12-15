import { addDays, formatDate, monthLabel } from "../reports/dates";
import {
  addMetrics,
  EMPTY_METRICS,
  type SummaryMetrics,
} from "../reports/types";

export type ReportInterval = "auto" | "day" | "week" | "month";
export type ResolvedInterval = "day" | "week" | "month";

export interface MetricBucket {
  key: string;
  label: string;
  fullLabel: string;
}

export interface MetricBucketRow extends MetricBucket {
  metrics: SummaryMetrics;
}

export function daysInclusive(from: string, to: string): number {
  const start = new Date(`${from}T00:00:00Z`).getTime();
  const end = new Date(`${to}T00:00:00Z`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.max(1, Math.round((end - start) / 86400000) + 1);
}

/** Auto preserves the existing behaviour: daily up to 31 days, monthly beyond. */
export function resolveInterval(
  from: string,
  to: string,
  interval: ReportInterval
): ResolvedInterval {
  if (interval !== "auto") return interval;
  return daysInclusive(from, to) <= 31 ? "day" : "month";
}

export function bucketStart(
  isoDate: string,
  interval: ResolvedInterval
): string {
  if (interval === "day") return isoDate;
  if (interval === "month") return `${isoDate.slice(0, 7)}-01`;

  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  const offset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - offset);
  return date.toISOString().slice(0, 10);
}

export function nextBucket(
  start: string,
  interval: ResolvedInterval
): string {
  if (interval === "day") return addDays(start, 1);
  if (interval === "week") return addDays(start, 7);
  const [year, month] = start.split("-").map(Number);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}

function shortDayLabel(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString("en-ZA", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  });
}

export function formatBucketLabel(
  start: string,
  interval: ResolvedInterval
): string {
  if (interval === "month") return monthLabel(start.slice(0, 7));
  return shortDayLabel(start);
}

export function formatBucketFullLabel(
  start: string,
  interval: ResolvedInterval
): string {
  if (interval === "month") return monthLabel(start.slice(0, 7));
  if (interval === "week") return `Week of ${formatDate(start)}`;
  return formatDate(start);
}

export function buildBucketList(
  from: string,
  to: string,
  interval: ResolvedInterval
): MetricBucket[] {
  const first = bucketStart(from, interval);
  const buckets: MetricBucket[] = [];
  let cursor = first;
  let guard = 0;

  while (cursor <= to && guard < 2500) {
    buckets.push({
      key: cursor,
      label: formatBucketLabel(cursor, interval),
      fullLabel: formatBucketFullLabel(cursor, interval),
    });
    cursor = nextBucket(cursor, interval);
    guard += 1;
  }

  return buckets;
}

/**
 * Aggregates daily summary rows into complete date buckets for the range.
 * Count metrics are zero-filled for buckets with no loads; average metrics
 * are derived by the caller and may stay null when there is no denominator.
 */
export function buildMetricBuckets(
  rows: { date: string; metrics: SummaryMetrics }[],
  from: string,
  to: string,
  interval: ResolvedInterval
): MetricBucketRow[] {
  const buckets = buildBucketList(from, to, interval);
  const map = new Map<string, MetricBucketRow>();

  for (const bucket of buckets) {
    map.set(bucket.key, { ...bucket, metrics: { ...EMPTY_METRICS } });
  }

  for (const row of rows) {
    if (!row.date) continue;
    const key = bucketStart(row.date, interval);
    const bucket = map.get(key);
    if (!bucket) continue;
    bucket.metrics = addMetrics(bucket.metrics, row.metrics);
  }

  return buckets.map((bucket) => map.get(bucket.key)!);
}

export function round2(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}
