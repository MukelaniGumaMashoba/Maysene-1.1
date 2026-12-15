export const SAST_TIME_ZONE = "Africa/Johannesburg";
export const SAST_OFFSET = "+02:00";

/** Current calendar date in Africa/Johannesburg as YYYY-MM-DD. */
export function todaySAST(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SAST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function isValidDateString(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

export function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function monthKey(isoDate: string): string {
  return isoDate.slice(0, 7);
}

export function monthLabel(key: string): string {
  const [year, month] = key.split("-").map(Number);
  if (!year || !month) return key;
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleString("en-ZA", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export type RangePreset =
  | "today"
  | "yesterday"
  | "this_week"
  | "7d"
  | "30d"
  | "this_month"
  | "last_month"
  | "this_quarter"
  | "this_year";

export const RANGE_PRESETS: { value: RangePreset; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "this_week", label: "This week" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "this_quarter", label: "This quarter" },
  { value: "this_year", label: "This year" },
];

export function getPresetRange(
  preset: RangePreset,
  today: string = todaySAST()
): { from: string; to: string } {
  if (preset === "today") return { from: today, to: today };
  if (preset === "yesterday") {
    const yesterday = addDays(today, -1);
    return { from: yesterday, to: yesterday };
  }
  if (preset === "7d") return { from: addDays(today, -6), to: today };
  if (preset === "this_month") {
    return { from: `${today.slice(0, 7)}-01`, to: today };
  }
  if (preset === "last_month") {
    const [year, month] = today.split("-").map(Number);
    const first = new Date(Date.UTC(year, month - 2, 1));
    const last = new Date(Date.UTC(year, month - 1, 0));
    return {
      from: first.toISOString().slice(0, 10),
      to: last.toISOString().slice(0, 10),
    };
  }
  if (preset === "this_week") {
    const [year, month, day] = today.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    const offset = (date.getUTCDay() + 6) % 7;
    return { from: addDays(today, -offset), to: today };
  }
  if (preset === "this_quarter") {
    const [year, month] = today.split("-").map(Number);
    const startMonth = Math.floor((month - 1) / 3) * 3 + 1;
    return {
      from: `${year}-${String(startMonth).padStart(2, "0")}-01`,
      to: today,
    };
  }
  if (preset === "this_year") {
    return { from: `${today.slice(0, 4)}-01-01`, to: today };
  }
  return { from: addDays(today, -29), to: today };
}

/**
 * Convert an inclusive YYYY-MM-DD SAST range into UTC timestamp-without-tz
 * strings, matching how trips.created_at is stored (timestamp without tz in
 * UTC). Use with `.gte("created_at", start)` and `.lt("created_at", end)`.
 */
export function createdAtBounds(
  from: string,
  to: string
): { start: string; end: string } {
  const start = new Date(`${from}T00:00:00${SAST_OFFSET}`);
  const endExclusive = new Date(`${addDays(to, 1)}T00:00:00${SAST_OFFSET}`);
  const format = (date: Date) =>
    date.toISOString().slice(0, 19).replace("T", " ");
  return { start: format(start), end: format(endExclusive) };
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("en-ZA", {
    timeZone: SAST_TIME_ZONE,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value.includes("T") ? value : `${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString("en-ZA", {
    timeZone: value.includes("T") ? SAST_TIME_ZONE : "UTC",
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
}

export function formatNumber(value: number | null | undefined, digits = 0): string {
  const number = Number(value ?? 0);
  if (!Number.isFinite(number)) return "0";
  return number.toLocaleString("en-ZA", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatHours(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const hours = Number(value);
  const sign = hours < 0 ? "-" : "";
  const abs = Math.abs(hours);
  const h = Math.floor(abs);
  const m = Math.round((abs - h) * 60);
  return `${sign}${h}h ${m}m`;
}
