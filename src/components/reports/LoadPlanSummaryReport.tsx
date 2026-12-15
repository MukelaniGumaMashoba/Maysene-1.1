"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/reports/dates";
import { TRIP_SUMMARY_HEADERS } from "@/lib/reports/load-plan-summary";
import type {
  LoadPlanDetailPageResponse,
  LoadPlanSummaryResponse,
  ReportGroupBy,
} from "@/lib/reports/types";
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

export function LoadPlanSummaryReport({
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
  const [page, setPage] = useState(0);
  const pageSize = 25;

  useEffect(() => {
    setPage(0);
  }, [from, to, groupBy]);

  const metaUrl = `/api/reports/trips/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&groupBy=${groupBy}`;
  const detailUrl = `/api/reports/trips/summary/detail?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&page=${page}&pageSize=${pageSize}`;
  const meta = useReportFetch<LoadPlanSummaryResponse>(metaUrl, refreshKey);
  const detailState = useReportFetch<LoadPlanDetailPageResponse>(
    detailUrl,
    refreshKey,
    { keepPreviousData: true }
  );
  const loading = meta.loading || detailState.loading;

  if (meta.loading && !meta.data) return <ReportLoadingState />;
  if (meta.error && !meta.data) {
    return <ReportErrorState message={meta.error} onRetry={meta.retry} />;
  }
  if (detailState.error && !detailState.data) {
    return (
      <ReportErrorState
        message={detailState.error}
        onRetry={detailState.retry}
      />
    );
  }
  if (!meta.data || !detailState.data) return <ReportLoadingState />;

  const { totals, groups } = meta.data;
  const detail = detailState.data.detail;
  const title = groupTitle(groupBy);
  const fromRow = detail.total === 0 ? 0 : detail.page * detail.pageSize + 1;
  const toRow = Math.min(detail.total, (detail.page + 1) * detail.pageSize);
  const totalPages = Math.max(1, Math.ceil(detail.total / detail.pageSize));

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
        variant="summary"
      />

      <ReportTableCard
        className="col-span-2 md:col-span-12"
        title={`Summary by ${title.toLowerCase()}`}
        description="Aggregated from the same loads shown below."
      >
        <table className="w-full min-w-[860px] text-xs">
          <thead>
            <tr className="border-b border-border bg-muted/50 text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2 text-left font-medium">{title}</th>
              <th className="px-4 py-2 text-right font-medium">Loads</th>
              <th className="px-4 py-2 text-right font-medium">Completed</th>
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
                  colSpan={8}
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

      <ReportTableCard
        className="col-span-2 md:col-span-12"
        title="Exact load plan report"
        description="Same columns and values as the /load-plan Summary export, for all loads in the range."
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {detail.total === 0
                ? "No rows"
                : `Showing ${fromRow}–${toRow} of ${formatNumber(detail.total)} loads`}
              {loading ? " · updating…" : ""}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={page === 0 || loading}
                onClick={() => setPage((value) => Math.max(0, value - 1))}
              >
                <ChevronLeft className="mr-1 h-3 w-3" />
                Previous
              </Button>
              <span>
                Page {page + 1} of {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={page + 1 >= totalPages || loading}
                onClick={() => setPage((value) => value + 1)}
              >
                Next
                <ChevronRight className="ml-1 h-3 w-3" />
              </Button>
            </div>
          </div>
        }
      >
        <table className="w-full min-w-[1900px] text-[11px]">
          <thead>
            <tr className="border-b border-border bg-muted/50 text-[10px] uppercase tracking-wide text-muted-foreground">
              {TRIP_SUMMARY_HEADERS.map((header) => (
                <th
                  key={header}
                  className="whitespace-nowrap px-2 py-2 text-left font-medium"
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {detail.rows.length === 0 ? (
              <tr>
                <td
                  colSpan={TRIP_SUMMARY_HEADERS.length}
                  className="px-4 py-8 text-center text-muted-foreground"
                >
                  No loads in this range.
                </td>
              </tr>
            ) : (
              detail.rows.map((row, index) => (
                <tr
                  key={`${row["Load nr"]}-${index}`}
                  className="border-b border-border/60 last:border-b-0"
                >
                  {TRIP_SUMMARY_HEADERS.map((header) => (
                    <td
                      key={header}
                      className="whitespace-nowrap px-2 py-1.5 text-foreground"
                    >
                      {String(row[header] ?? "")}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </ReportTableCard>
    </div>
  );
}
