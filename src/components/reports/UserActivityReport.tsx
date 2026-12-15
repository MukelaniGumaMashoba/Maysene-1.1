"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTime, formatNumber } from "@/lib/reports/dates";
import {
  classifyUserActivity,
  filterUserActivityRows,
  formatUserRole,
  sortUserActivityRows,
  summarizeUserActivity,
  USER_ACTIVITY_STATUS_META,
  type UserActivityResponse,
  type UserActivityStatusFilter,
} from "@/lib/users/user-activity";
import { REPORT_COLORS } from "@/lib/reporting/theme";
import { ReportChartCard } from "@/components/reporting/ReportChartCard";
import {
  ReportDonutChart,
  ReportHorizontalBarChart,
} from "@/components/reporting/ReportCharts";
import { ReportKpiCard } from "@/components/reporting/ReportKpiCard";
import { ReportTableCard } from "@/components/reporting/ReportTableCard";
import {
  ReportErrorState,
  ReportLoadingState,
} from "@/components/reporting/ReportStates";
import { cn } from "@/lib/utils";
import { useReportFetch } from "./useReportFetch";

const PAGE_SIZE = 15;

function ActivityStatusBadge({ status }: { status: ReturnType<typeof classifyUserActivity> }) {
  const meta = USER_ACTIVITY_STATUS_META[status];
  return (
    <span
      title={meta.description}
      className={cn(
        "inline-flex items-center rounded-[3px] border px-1.5 py-0.5 text-[10px] font-medium",
        meta.badgeClass
      )}
    >
      {meta.shortLabel}
    </span>
  );
}

export function UserActivityReport({
  refreshKey,
  search,
  role,
  status,
}: {
  refreshKey: number;
  search: string;
  role: string;
  status: UserActivityStatusFilter;
}) {
  const [page, setPage] = useState(0);

  useEffect(() => {
    setPage(0);
  }, [search, role, status]);

  const { data, loading, error, retry } = useReportFetch<UserActivityResponse>(
    "/api/reports/users/activity",
    refreshKey
  );

  const today = data?.today ?? "";
  const allRows = useMemo(() => data?.users ?? [], [data?.users]);

  const filteredRows = useMemo(
    () =>
      sortUserActivityRows(
        filterUserActivityRows(
          allRows,
          { search, role, status },
          today || undefined
        )
      ),
    [allRows, search, role, status, today]
  );

  const summary = useMemo(
    () => summarizeUserActivity(filteredRows, today || undefined),
    [filteredRows, today]
  );

  const todayRows = useMemo(
    () =>
      filteredRows.filter(
        (row) =>
          classifyUserActivity(row.last_sign_in_at, today || undefined) ===
          "today"
      ),
    [filteredRows, today]
  );

  if (loading && !data) return <ReportLoadingState />;
  if (error && !data) {
    return <ReportErrorState message={error} onRetry={retry} />;
  }
  if (!data) return null;

  const total = filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages - 1);
  const pagedRows = filteredRows.slice(
    currentPage * PAGE_SIZE,
    (currentPage + 1) * PAGE_SIZE
  );
  const fromRow = total === 0 ? 0 : currentPage * PAGE_SIZE + 1;
  const toRow = Math.min(total, (currentPage + 1) * PAGE_SIZE);

  const roleChartRows = summary.byRole.map((item) => ({
    name: item.label,
    users: item.total,
  }));

  const statusChartData = (
    ["today", "active", "stale", "never"] as const
  ).map((key) => ({
    name:
      key === "today"
        ? "Logged in today"
        : key === "active"
          ? "Active (1–7 days)"
          : key === "stale"
            ? "Inactive (> 7 days)"
            : "Never",
    value: summary[key],
    fill: USER_ACTIVITY_STATUS_META[key].chartColor,
  }));

  const roleChartHeight = Math.max(
    220,
    Math.min(340, roleChartRows.length * 32 + 70)
  );

  const roleCsv = {
    title: "Users by role",
    filename: `user-activity-by-role-${today}`,
    columns: [
      { key: "role", label: "Role" },
      { key: "users", label: "Users" },
    ],
    rows: roleChartRows.map((item) => ({
      role: item.name,
      users: item.users,
    })),
  };

  const statusCsv = {
    title: "Login activity",
    filename: `user-activity-status-${today}`,
    columns: [
      { key: "status", label: "Status" },
      { key: "users", label: "Users" },
    ],
    rows: statusChartData.map((item) => ({
      status: item.name,
      users: item.value,
    })),
  };

  const todayColumnCount = 4;
  const usersColumnCount = 6;

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-12 md:gap-4">
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label="Total users"
        value={formatNumber(summary.total)}
        hint={`${formatNumber(summary.drivers)} drivers · ${formatNumber(summary.office)} office / other`}
        accent={REPORT_COLORS.blue}
      />
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label="Logged in today"
        value={formatNumber(summary.today)}
        hint={`Signed in on ${formatDate(today)}`}
        accent={USER_ACTIVITY_STATUS_META.today.chartColor}
      />
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label="Active last 7 days"
        value={formatNumber(summary.active)}
        hint="Signed in 1 to 7 days ago"
        accent={USER_ACTIVITY_STATUS_META.active.chartColor}
      />
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label="Never logged in"
        value={formatNumber(summary.never)}
        hint="No sign-in recorded"
        accent={USER_ACTIVITY_STATUS_META.never.chartColor}
      />

      <ReportChartCard
        className="col-span-2 md:col-span-6"
        title="Users by role"
        description="Maysene user accounts by role in the current filter scope."
        empty={summary.total === 0 || roleChartRows.length === 0}
        emptyMessage="No users match the selected filters."
        csv={roleCsv}
      >
        <ReportHorizontalBarChart
          data={roleChartRows}
          nameKey="name"
          valueKey="users"
          label="Users"
          color={REPORT_COLORS.blue}
          height={roleChartHeight}
        />
      </ReportChartCard>

      <ReportChartCard
        className="col-span-2 md:col-span-6"
        title="Login activity"
        description="Account utilisation based on the most recent sign-in."
        empty={summary.total === 0}
        emptyMessage="No users match the selected filters."
        csv={statusCsv}
      >
        <ReportDonutChart
          data={statusChartData}
          height={300}
          centerLabel="Users"
          centerValue={formatNumber(summary.total)}
        />
      </ReportChartCard>

      <ReportTableCard
        className="col-span-2 md:col-span-12"
        title="Logged in today"
        description={`Users whose latest sign-in was today (${formatDate(today)}), Africa/Johannesburg.`}
        footer={`${formatNumber(todayRows.length)} of ${formatNumber(summary.total)} users in the current filter scope`}
      >
        <table className="w-full min-w-[720px] text-xs">
          <thead>
            <tr className="border-b border-border bg-muted/50 text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2 text-left font-medium">Email</th>
              <th className="px-4 py-2 text-left font-medium">Role</th>
              <th className="px-4 py-2 text-left font-medium">Company</th>
              <th className="px-4 py-2 text-left font-medium">Last Login</th>
            </tr>
          </thead>
          <tbody>
            {todayRows.length === 0 ? (
              <tr>
                <td
                  colSpan={todayColumnCount}
                  className="px-4 py-8 text-center text-muted-foreground"
                >
                  No users have logged in today in this filter scope.
                </td>
              </tr>
            ) : (
              todayRows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-border/60 last:border-b-0"
                >
                  <td className="px-4 py-2 font-medium text-foreground">
                    {row.email}
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">
                    {formatUserRole(row.role)}
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">
                    {row.company || "Maysene"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 text-muted-foreground">
                    {formatDateTime(row.last_sign_in_at)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </ReportTableCard>

      <ReportTableCard
        className="col-span-2 md:col-span-12"
        title="User activity"
        description="Maysene users sorted by latest login. Users who never logged in appear last."
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {total === 0
                ? "No rows"
                : `Showing ${fromRow}–${toRow} of ${formatNumber(total)} users`}
              {loading ? " · updating…" : ""}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={currentPage === 0 || loading}
                onClick={() => setPage((value) => Math.max(0, value - 1))}
              >
                <ChevronLeft className="mr-1 h-3 w-3" />
                Previous
              </Button>
              <span>
                Page {currentPage + 1} of {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={currentPage + 1 >= totalPages || loading}
                onClick={() => setPage((value) => value + 1)}
              >
                Next
                <ChevronRight className="ml-1 h-3 w-3" />
              </Button>
            </div>
          </div>
        }
      >
        <table className="w-full min-w-[920px] text-xs">
          <thead>
            <tr className="border-b border-border bg-muted/50 text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2 text-left font-medium">Email</th>
              <th className="px-4 py-2 text-left font-medium">Role</th>
              <th className="px-4 py-2 text-left font-medium">Company</th>
              <th className="px-4 py-2 text-left font-medium">Created</th>
              <th className="px-4 py-2 text-left font-medium">Last Login</th>
              <th className="px-4 py-2 text-left font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {pagedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={usersColumnCount}
                  className="px-4 py-8 text-center text-muted-foreground"
                >
                  No users found for the selected filters.
                </td>
              </tr>
            ) : (
              pagedRows.map((row) => {
                const rowStatus = classifyUserActivity(
                  row.last_sign_in_at,
                  today || undefined
                );
                return (
                  <tr
                    key={row.id}
                    className="border-b border-border/60 last:border-b-0 hover:bg-muted/30"
                  >
                    <td className="px-4 py-2 font-medium text-foreground">
                      {row.email}
                    </td>
                    <td className="px-4 py-2 text-muted-foreground">
                      {formatUserRole(row.role)}
                    </td>
                    <td className="px-4 py-2 text-muted-foreground">
                      {row.company || "Maysene"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-muted-foreground">
                      {formatDate(row.created_at)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-muted-foreground">
                      {row.last_sign_in_at
                        ? formatDateTime(row.last_sign_in_at)
                        : "Never"}
                    </td>
                    <td className="px-4 py-2">
                      <ActivityStatusBadge status={rowStatus} />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </ReportTableCard>
    </div>
  );
}
