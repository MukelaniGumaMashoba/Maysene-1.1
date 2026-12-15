"use client";

import { formatNumber } from "@/lib/reports/dates";
import type { ActivityResponse, ReportGroupBy } from "@/lib/reports/types";
import { REPORT_COLORS } from "@/lib/reporting/theme";
import { GroupCharts } from "@/components/reporting/GroupCharts";
import { ReportKpiCard } from "@/components/reporting/ReportKpiCard";
import { ReportTableCard } from "@/components/reporting/ReportTableCard";
import {
  ReportErrorState,
  ReportLoadingState,
} from "@/components/reporting/ReportStates";
import { useReportFetch } from "./useReportFetch";

function groupTitle(groupBy: ReportGroupBy): string {
  if (groupBy === "fleet") return "Vehicle";
  if (groupBy === "customer") return "Customer";
  return "Driver";
}

export function ActivityReport({
  from,
  to,
  refreshKey,
  groupBy,
}: {
  from: string;
  to: string;
  refreshKey: number;
  groupBy: ReportGroupBy;
}) {
  const url = `/api/reports/trips/activity?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&groupBy=${groupBy}`;
  const { data, loading, error, retry } = useReportFetch<ActivityResponse>(
    url,
    refreshKey
  );

  if (loading && !data) return <ReportLoadingState />;
  if (error && !data) {
    return <ReportErrorState message={error} onRetry={retry} />;
  }
  if (!data) return null;

  const { totals, groups } = data;
  const title = groupTitle(groupBy);
  const groupNote =
    groupBy === "driver"
      ? "Loads with multiple drivers count for each driver."
      : groupBy === "fleet"
        ? "Fleet is the vehicle registration from the load assignment."
        : "Customer comes from the load's client details.";

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-12 md:gap-4">
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label="Total loads"
        value={formatNumber(totals.issued)}
        hint="All loads created in range"
        accent={REPORT_COLORS.blue}
      />
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label="Completed"
        value={formatNumber(totals.completed)}
        hint="Completed / delivered / offloading"
        accent={REPORT_COLORS.completed}
      />
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label="Outstanding"
        value={formatNumber(totals.outstanding)}
        hint="Neither accepted nor completed"
        accent={REPORT_COLORS.outstanding}
      />
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label={`${title}s`}
        value={formatNumber(groups.length)}
        hint="With loads in range"
        accent={REPORT_COLORS.blueDark}
      />

      <GroupCharts
        groups={groups}
        groupBy={groupBy}
        from={from}
        to={to}
        variant="activity"
      />

      <ReportTableCard
        className="col-span-2 md:col-span-12"
        title={`${title} summary`}
        description={`Grouped totals for the selected range. ${groupNote}`}
      >
        <table className="w-full min-w-[900px] text-xs">
          <thead>
            <tr className="border-b border-border bg-muted/50 text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2 text-left font-medium">{title}</th>
              <th className="px-4 py-2 text-right font-medium">Loads</th>
              <th className="px-4 py-2 text-right font-medium">Completed</th>
              <th className="px-4 py-2 text-right font-medium">Accepted</th>
              <th className="px-4 py-2 text-right font-medium">Accepted only</th>
              <th className="px-4 py-2 text-right font-medium">Outstanding</th>
              <th className="px-4 py-2 text-right font-medium">Delayed</th>
              <th className="px-4 py-2 text-right font-medium">Avg turnaround</th>
              <th className="px-4 py-2 text-right font-medium">Estimated KM</th>
              <th className="px-4 py-2 text-right font-medium">Actual KM</th>
            </tr>
          </thead>
          <tbody>
            {groups.length === 0 ? (
              <tr>
                <td
                  colSpan={10}
                  className="px-4 py-8 text-center text-muted-foreground"
                >
                  No loads in this range.
                </td>
              </tr>
            ) : (
              groups.map((group) => (
                <tr
                  key={group.key}
                  className="border-b border-border/60 last:border-b-0"
                >
                  <td className="px-4 py-2 font-medium text-foreground">
                    {group.key || "Unassigned"}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatNumber(group.metrics.issued)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatNumber(group.metrics.completed)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatNumber(group.metrics.accepted)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatNumber(group.metrics.acceptedOnly)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatNumber(group.metrics.outstanding)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatNumber(group.metrics.delayed)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {group.metrics.completed > 0
                      ? `${(group.metrics.turnaroundHours / group.metrics.completed).toFixed(1)}h`
                      : "—"}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatNumber(group.metrics.estimatedKm)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatNumber(group.metrics.actualKm)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </ReportTableCard>
    </div>
  );
}
