import { SAST_TIME_ZONE, todaySAST } from "@/lib/reports/dates";

export type UserActivityStatus = "today" | "active" | "stale" | "never";
export type UserActivityStatusFilter = "all" | UserActivityStatus;

export interface UserActivityRow {
  id: string;
  email: string;
  role: string;
  company: string;
  created_at: string | null;
  last_sign_in_at: string | null;
}

export interface UserActivityRoleOption {
  value: string;
  label: string;
}

export interface UserActivityResponse {
  today: string;
  generatedAt: string;
  roles: UserActivityRoleOption[];
  summary: UserActivitySummary;
  users: UserActivityRow[];
}

/** Users who signed in before this many days are considered inactive. */
export const USER_ACTIVITY_ACTIVE_DAYS = 7;

export interface UserActivityStatusMeta {
  /** Full label used in exports and tooltips. */
  label: string;
  /** Short label used on UI badges. */
  shortLabel: string;
  description: string;
  /** Excel fill for rows in this bucket. */
  fill: string;
  /** Excel text colour for the status cell. */
  textColor: string;
  /** UI badge classes. */
  badgeClass: string;
  /** Chart colour. */
  chartColor: string;
}

export const USER_ACTIVITY_STATUS_META: Record<
  UserActivityStatus,
  UserActivityStatusMeta
> = {
  today: {
    label: "Logged in today",
    shortLabel: "Today",
    description: "Signed in today (Africa/Johannesburg).",
    fill: "#7CEB8F",
    textColor: "#064E1E",
    badgeClass: "border-green-700 bg-green-500 text-white",
    chartColor: "#22c55e",
  },
  active: {
    label: "Active (within 7 days)",
    shortLabel: "Active",
    description: "Signed in 1 to 7 days ago.",
    fill: "#C6F68D",
    textColor: "#1A2E05",
    badgeClass: "border-lime-600 bg-lime-400 text-lime-950",
    chartColor: "#a3e635",
  },
  stale: {
    label: "Inactive (> 7 days)",
    shortLabel: "Inactive",
    description: "No sign-in in the last 7 days.",
    fill: "#FFE45E",
    textColor: "#7C4A03",
    badgeClass: "border-amber-600 bg-amber-400 text-amber-950",
    chartColor: "#facc15",
  },
  never: {
    label: "Never logged in",
    shortLabel: "Never",
    description: "No sign-in has been recorded.",
    fill: "#FFA3A3",
    textColor: "#7F1D1D",
    badgeClass: "border-red-700 bg-red-500 text-white",
    chartColor: "#f87171",
  },
};

export const USER_ACTIVITY_STATUS_OPTIONS: {
  value: UserActivityStatusFilter;
  label: string;
}[] = [
  { value: "all", label: "All users" },
  { value: "today", label: "Logged in today" },
  { value: "active", label: "Active last 7 days" },
  { value: "stale", label: "Inactive (> 7 days)" },
  { value: "never", label: "Never logged in" },
];

export function parseUserActivityStatus(
  value: string | null | undefined
): UserActivityStatusFilter | null {
  if (!value || value === "all") return "all";
  if (
    value === "today" ||
    value === "active" ||
    value === "stale" ||
    value === "never"
  ) {
    return value;
  }
  return null;
}

export function userActivityStatusLabel(
  status: UserActivityStatusFilter
): string {
  return (
    USER_ACTIVITY_STATUS_OPTIONS.find((option) => option.value === status)
      ?.label ?? "All users"
  );
}

export function normalizeRoleKey(role: string | null | undefined): string {
  return String(role ?? "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

const ROLE_LABELS: Record<string, string> = {
  driver: "Driver",
  office: "Office",
  "fleet manager": "Fleet Manager",
  admin: "Admin",
  "call centre": "Call Centre",
  "call center": "Call Centre",
  fc: "FC",
};

export function formatUserRole(role: string | null | undefined): string {
  const key = normalizeRoleKey(role);
  if (!key) return "Unassigned";
  if (ROLE_LABELS[key]) return ROLE_LABELS[key];
  return key
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/** Calendar date (YYYY-MM-DD) of an instant in Africa/Johannesburg. */
export function sastDayKey(value: string | Date): string | null {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SAST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function dayKeyToUtcMs(dayKey: string): number {
  const [year, month, day] = dayKey.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

export function classifyUserActivity(
  lastSignInAt: string | null | undefined,
  today: string = todaySAST()
): UserActivityStatus {
  if (!lastSignInAt) return "never";
  const day = sastDayKey(lastSignInAt);
  if (!day) return "never";

  const daysAgo = Math.round(
    (dayKeyToUtcMs(today) - dayKeyToUtcMs(day)) / 86_400_000
  );

  if (daysAgo <= 0) return "today";
  if (daysAgo <= USER_ACTIVITY_ACTIVE_DAYS) return "active";
  return "stale";
}

export function userActivityTimestamp(
  row: Pick<UserActivityRow, "last_sign_in_at">
): number | null {
  if (!row.last_sign_in_at) return null;
  const timestamp = new Date(row.last_sign_in_at).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

/** Latest sign-in first; users who never signed in come last; email tie-break. */
export function sortUserActivityRows<
  T extends Pick<UserActivityRow, "last_sign_in_at" | "email">
>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const aTime = userActivityTimestamp(a);
    const bTime = userActivityTimestamp(b);

    if (aTime !== null && bTime !== null && aTime !== bTime) {
      return bTime - aTime;
    }
    if (aTime !== null && bTime === null) return -1;
    if (aTime === null && bTime !== null) return 1;

    return String(a.email ?? "").localeCompare(String(b.email ?? ""), undefined, {
      sensitivity: "base",
    });
  });
}

export interface UserActivityFilters {
  search?: string;
  role?: string;
  status?: UserActivityStatusFilter;
}

export function filterUserActivityRows<T extends UserActivityRow>(
  rows: T[],
  filters: UserActivityFilters,
  today: string = todaySAST()
): T[] {
  const search = (filters.search ?? "").trim().toLowerCase();
  const role = normalizeRoleKey(filters.role);
  const status = filters.status ?? "all";

  return rows.filter((row) => {
    if (role && role !== "all" && normalizeRoleKey(row.role) !== role) {
      return false;
    }
    if (
      status !== "all" &&
      classifyUserActivity(row.last_sign_in_at, today) !== status
    ) {
      return false;
    }
    if (search) {
      const haystack = [
        row.email,
        row.role,
        formatUserRole(row.role),
        row.company,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });
}

export interface UserActivityRoleBreakdown {
  role: string;
  label: string;
  total: number;
  today: number;
  active: number;
  stale: number;
  never: number;
}

export interface UserActivitySummary {
  total: number;
  today: number;
  active: number;
  stale: number;
  never: number;
  drivers: number;
  office: number;
  byRole: UserActivityRoleBreakdown[];
}

export function summarizeUserActivity(
  rows: UserActivityRow[],
  today: string = todaySAST()
): UserActivitySummary {
  const summary: UserActivitySummary = {
    total: 0,
    today: 0,
    active: 0,
    stale: 0,
    never: 0,
    drivers: 0,
    office: 0,
    byRole: [],
  };

  const roles = new Map<string, UserActivityRoleBreakdown>();

  for (const row of rows) {
    const status = classifyUserActivity(row.last_sign_in_at, today);
    summary.total += 1;
    summary[status] += 1;

    const roleKey = normalizeRoleKey(row.role) || "unassigned";
    if (roleKey === "driver") summary.drivers += 1;
    else summary.office += 1;

    let entry = roles.get(roleKey);
    if (!entry) {
      entry = {
        role: roleKey,
        label: formatUserRole(row.role),
        total: 0,
        today: 0,
        active: 0,
        stale: 0,
        never: 0,
      };
      roles.set(roleKey, entry);
    }
    entry.total += 1;
    entry[status] += 1;
  }

  summary.byRole = Array.from(roles.values()).sort(
    (a, b) => b.total - a.total || a.label.localeCompare(b.label)
  );

  return summary;
}

export function getUserActivityRoles(
  rows: UserActivityRow[]
): UserActivityRoleOption[] {
  const roles = new Map<string, string>();
  for (const row of rows) {
    const key = normalizeRoleKey(row.role) || "unassigned";
    if (!roles.has(key)) roles.set(key, formatUserRole(row.role));
  }
  return Array.from(roles.entries())
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
