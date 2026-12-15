import { addDays, isValidDateString, todaySAST } from "./dates";
import type { ReportGroupBy } from "./types";

export type ParsedRange =
  | { ok: true; from: string; to: string }
  | { ok: false; error: string };

export function parseRange(searchParams: URLSearchParams): ParsedRange {
  const today = todaySAST();
  const rawTo = searchParams.get("to");
  const rawFrom = searchParams.get("from");

  const to = rawTo && isValidDateString(rawTo) ? rawTo : today;
  const from =
    rawFrom && isValidDateString(rawFrom) ? rawFrom : addDays(to, -29);

  if (from > to) {
    return { ok: false, error: "from must be on or before to" };
  }

  // Keep accidental multi-year exports bounded.
  if (addDays(from, 366 * 5) < to) {
    return { ok: false, error: "Date range is too large" };
  }

  return { ok: true, from, to };
}

export function parseGroupBy(value: string | null): ReportGroupBy {
  if (value === "fleet" || value === "customer" || value === "driver") {
    return value;
  }
  return "driver";
}

export function parseNumber(
  value: string | null,
  fallback: number,
  min: number,
  max: number
): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

export type ReportKind =
  | "overview"
  | "turnaround"
  | "activity"
  | "summary"
  | "changes"
  | "cancellations"
  | "reassignments"
  | "amendments";

export function parseReportKind(value: string | null): ReportKind | null {
  if (
    value === "overview" ||
    value === "turnaround" ||
    value === "activity" ||
    value === "summary" ||
    value === "changes" ||
    value === "cancellations" ||
    value === "reassignments" ||
    value === "amendments"
  ) {
    return value;
  }
  return null;
}
