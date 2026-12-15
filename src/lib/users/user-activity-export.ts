import type { Cell, Sheet } from "write-excel-file/node";
import { formatDateTime, todaySAST } from "@/lib/reports/dates";
import { buildSheet, styledCell } from "@/lib/reports/excel";
import {
  classifyUserActivity,
  filterUserActivityRows,
  formatUserRole,
  sortUserActivityRows,
  summarizeUserActivity,
  userActivityStatusLabel,
  USER_ACTIVITY_STATUS_META,
  type UserActivityRow,
  type UserActivityStatusFilter,
} from "./user-activity";

export const USER_ACTIVITY_HEADER_STYLE = {
  fontWeight: "bold" as const,
  backgroundColor: "#1F4E78",
  textColor: "#FFFFFF",
  borderColor: "#CBD5E1",
  borderStyle: "thin" as const,
};

const LAST_LOGIN_FORMAT = "yyyy/mm/dd h:mm:ss AM/PM";
const CREATED_FORMAT = "yyyy/mm/dd";

const USER_HEADERS = [
  "Email",
  "Role",
  "Company",
  "Created",
  "Last Login",
  "Status",
];
const USER_WIDTHS = [34, 18, 16, 18, 26, 22];

function dateCell(
  value: string | null | undefined,
  format: string,
  fill: string
): Cell {
  if (!value) return styledCell("", { backgroundColor: fill });
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return styledCell(String(value), { backgroundColor: fill });
  }
  return {
    value: date,
    type: Date,
    format,
    backgroundColor: fill,
  } as Cell;
}

function userRowCells(row: UserActivityRow, today: string): Cell[] {
  const status = classifyUserActivity(row.last_sign_in_at, today);
  const meta = USER_ACTIVITY_STATUS_META[status];
  const fillStyle = { backgroundColor: meta.fill };
  const statusStyle = {
    backgroundColor: meta.fill,
    fontWeight: "bold" as const,
    textColor: meta.textColor,
  };

  return [
    styledCell(row.email, fillStyle),
    styledCell(formatUserRole(row.role), fillStyle),
    styledCell(row.company || "Maysene", fillStyle),
    dateCell(row.created_at, CREATED_FORMAT, meta.fill),
    row.last_sign_in_at
      ? dateCell(row.last_sign_in_at, LAST_LOGIN_FORMAT, meta.fill)
      : styledCell("Never", fillStyle),
    styledCell(meta.label, statusStyle),
  ];
}

function usersSheet(
  name: string,
  rows: UserActivityRow[],
  today: string
): Sheet<any> {
  return buildSheet({
    name,
    headers: USER_HEADERS,
    rows: rows.map((row) => userRowCells(row, today)),
    widths: USER_WIDTHS,
    headerStyle: USER_ACTIVITY_HEADER_STYLE,
    freezeHeader: true,
    autoFilter: true,
    dateFormat: LAST_LOGIN_FORMAT,
  });
}

export function buildUserActivitySheets(
  rows: UserActivityRow[],
  options: {
    search?: string | null;
    role?: string | null;
    status?: UserActivityStatusFilter | null;
    today?: string;
    generatedAt?: Date;
  } = {}
): Sheet<any>[] {
  const today = options.today ?? todaySAST();
  const status = options.status ?? "all";
  const generatedAt = options.generatedAt ?? new Date();

  const filtered = sortUserActivityRows(
    filterUserActivityRows(
      rows,
      {
        search: options.search ?? undefined,
        role: options.role ?? undefined,
        status,
      },
      today
    )
  );
  const summary = summarizeUserActivity(filtered, today);

  const loggedInToday = filtered.filter(
    (row) => classifyUserActivity(row.last_sign_in_at, today) === "today"
  );

  const users = usersSheet("Users", filtered, today);
  const todaySheet = usersSheet("Logged In Today", loggedInToday, today);

  const roleRows: Cell[][] = summary.byRole.map((role) => [
    role.label,
    role.total,
    role.today,
    role.active,
    role.stale,
    role.never,
  ]);
  roleRows.push([
    styledCell("Total", { fontWeight: "bold" as const }),
    styledCell(summary.total, { fontWeight: "bold" as const }),
    styledCell(summary.today, {
      fontWeight: "bold" as const,
      backgroundColor: USER_ACTIVITY_STATUS_META.today.fill,
    }),
    styledCell(summary.active, {
      fontWeight: "bold" as const,
      backgroundColor: USER_ACTIVITY_STATUS_META.active.fill,
    }),
    styledCell(summary.stale, {
      fontWeight: "bold" as const,
      backgroundColor: USER_ACTIVITY_STATUS_META.stale.fill,
    }),
    styledCell(summary.never, {
      fontWeight: "bold" as const,
      backgroundColor: USER_ACTIVITY_STATUS_META.never.fill,
    }),
  ]);

  const byRoleSheet = buildSheet({
    name: "By Role",
    headers: [
      "Role",
      "Total",
      "Logged in today",
      "Active last 7 days",
      "Inactive (> 7 days)",
      "Never logged in",
    ],
    rows: roleRows,
    widths: [24, 10, 18, 18, 16, 18],
    headerStyle: USER_ACTIVITY_HEADER_STYLE,
    freezeHeader: true,
    autoFilter: true,
  });

  const summaryRows: Cell[][] = [
    ["Report", "User activity & system utilisation"],
    ["Generated", formatDateTime(generatedAt.toISOString())],
    ["Today (SAST)", today],
    ["Total users", summary.total],
    ["Drivers", summary.drivers],
    ["Office / other", summary.office],
    [
      "Logged in today",
      styledCell(summary.today, {
        backgroundColor: USER_ACTIVITY_STATUS_META.today.fill,
        textColor: USER_ACTIVITY_STATUS_META.today.textColor,
        fontWeight: "bold" as const,
      }),
    ],
    [
      "Active last 7 days",
      styledCell(summary.active, {
        backgroundColor: USER_ACTIVITY_STATUS_META.active.fill,
        textColor: USER_ACTIVITY_STATUS_META.active.textColor,
        fontWeight: "bold" as const,
      }),
    ],
    [
      "Inactive (> 7 days)",
      styledCell(summary.stale, {
        backgroundColor: USER_ACTIVITY_STATUS_META.stale.fill,
        textColor: USER_ACTIVITY_STATUS_META.stale.textColor,
        fontWeight: "bold" as const,
      }),
    ],
    [
      "Never logged in",
      styledCell(summary.never, {
        backgroundColor: USER_ACTIVITY_STATUS_META.never.fill,
        textColor: USER_ACTIVITY_STATUS_META.never.textColor,
        fontWeight: "bold" as const,
      }),
    ],
  ];

  if (options.search) summaryRows.push(["Search contains", options.search]);
  if (options.role && options.role !== "all") {
    summaryRows.push(["Role", formatUserRole(options.role)]);
  }
  if (status !== "all") {
    summaryRows.push(["Last login filter", userActivityStatusLabel(status)]);
  }

  const summarySheet = buildSheet({
    name: "Summary",
    headers: ["Metric", "Value"],
    rows: summaryRows,
    widths: [24, 40],
    headerStyle: USER_ACTIVITY_HEADER_STYLE,
    freezeHeader: true,
    autoFilter: false,
  });

  return [users, todaySheet, byRoleSheet, summarySheet];
}
