"use client";

import { useMemo } from "react";
import { formatNumber, monthLabel } from "@/lib/reports/dates";
import type {
  MonthlySummary,
  SummaryResponse,
} from "@/lib/reports/types";
import {
  buildMetricBuckets,
  resolveInterval,
  round2,
  type ReportInterval,
} from "@/lib/reporting/series";
import { REPORT_COLORS } from "@/lib/reporting/theme";
import { ReportChartCard } from "@/components/reporting/ReportChartCard";
import {
  ReportDonutChart,
  ReportStackedBarChart,
  ReportTrendChart,
} from "@/components/reporting/ReportCharts";
import { ReportKpiCard } from "@/components/reporting/ReportKpiCard";
import { ReportTableCard } from "@/components/reporting/ReportTableCard";
import {
  ReportErrorState,
  ReportLoadingState,
} from "@/components/reporting/ReportStates";
import { useReportFetch } from "./useReportFetch";

export function LoadOverviewReport({
  from,
  to,
  refreshKey,
  interval,
}: {
  from: string;
  to: string;
  refreshKey: number;
  interval: ReportInterval;
}) {
  const url = `/api/reports/trips/overview?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  const { data, loading, error, retry } = useReportFetch<SummaryResponse>(
    url,
    refreshKey
  );

  const resolvedInterval = resolveInterval(from, to, interval);
  const intervalLabel =
    resolvedInterval === "day"
      ? "Daily"
      : resolvedInterval === "week"
        ? "Weekly"
        : "Monthly";

  const bucketRows = useMemo(() => {
    if (!data) return [];
    return buildMetricBuckets(
      data.daily,
      from,
      to,
      resolvedInterval
    );
  }, [data, from, to, resolvedInterval]);

  const trendData = useMemo(
    () =>
      bucketRows.map((bucket) => ({
        label: bucket.label,
        issued: bucket.metrics.issued,
        completed: bucket.metrics.completed,
        outstanding: bucket.metrics.outstanding,
      })),
    [bucketRows]
  );

  const statusMixData = useMemo(
    () =>
      bucketRows.map((bucket) => ({
        label: bucket.label,
        completed: bucket.metrics.completed,
        acceptedOnly: bucket.metrics.acceptedOnly,
        outstanding: bucket.metrics.outstanding,
      })),
    [bucketRows]
  );

  const donutData = useMemo(() => {
    if (!data) return [];
    return [
      {
        name: "Completed",
        value: data.totals.completed,
        fill: REPORT_COLORS.completed,
      },
      {
        name: "Accepted only",
        value: data.totals.acceptedOnly,
        fill: REPORT_COLORS.acceptedOnly,
      },
      {
        name: "Outstanding",
        value: data.totals.outstanding,
        fill: REPORT_COLORS.outstanding,
      },
    ];
  }, [data]);

  if (loading && !data) return <ReportLoadingState />;
  if (error && !data) {
    return <ReportErrorState message={error} onRetry={retry} />;
  }
  if (!data) return null;

  const { totals, monthly } = data;
  const isEmpty = totals.issued === 0;

  const trendCsv = {
    title: "Load volume over time",
    filename: `load-overview-trend-${from}_${to}`,
    columns: [
      { key: "period", label: "Period" },
      { key: "start", label: "Period start" },
      { key: "issued", label: "Issued" },
      { key: "accepted", label: "Accepted" },
      { key: "completed", label: "Completed" },
      { key: "outstanding", label: "Outstanding" },
      { key: "acceptedOnly", label: "Accepted only" },
    ],
    rows: bucketRows.map((bucket) => ({
      period: bucket.fullLabel,
      start: bucket.key,
      issued: bucket.metrics.issued,
      accepted: bucket.metrics.accepted,
      completed: bucket.metrics.completed,
      outstanding: bucket.metrics.outstanding,
      acceptedOnly: bucket.metrics.acceptedOnly,
    })),
  };

  const donutCsv = {
    title: "Category distribution",
    filename: `load-overview-category-mix-${from}_${to}`,
    columns: [
      { key: "category", label: "Category" },
      { key: "count", label: "Loads" },
      { key: "share", label: "Share (%)" },
    ],
    rows: donutData.map((item) => ({
      category: item.name,
      count: item.value,
      share: totals.issued > 0 ? round2((item.value / totals.issued) * 100) : 0,
    })),
  };

  const statusMixCsv = {
    title: "Status mix over time",
    filename: `load-overview-status-mix-${from}_${to}`,
    columns: [
      { key: "period", label: "Period" },
      { key: "start", label: "Period start" },
      { key: "completed", label: "Completed" },
      { key: "acceptedOnly", label: "Accepted only" },
      { key: "outstanding", label: "Outstanding" },
    ],
    rows: bucketRows.map((bucket) => ({
      period: bucket.fullLabel,
      start: bucket.key,
      completed: bucket.metrics.completed,
      acceptedOnly: bucket.metrics.acceptedOnly,
      outstanding: bucket.metrics.outstanding,
    })),
  };

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-12 md:gap-4">
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label="Loads issued"
        value={formatNumber(totals.issued)}
        hint="All loads created in range"
        accent={REPORT_COLORS.issued}
      />
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label="Accepted"
        value={formatNumber(totals.accepted)}
        hint="Accepted at any point"
        accent={REPORT_COLORS.accepted}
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

      <ReportChartCard
        className="col-span-2 md:col-span-12"
        title="Load volume over time"
        description="Issued, Completed and Outstanding across the selected range."
        periodLabel={intervalLabel}
        footer="Accepted includes completed; the partition below uses Accepted only."
        empty={isEmpty}
        emptyMessage="No loads in this range."
        csv={trendCsv}
      >
        <ReportTrendChart
          data={trendData}
          xKey="label"
          height={360}
          series={[
            {
              key: "issued",
              label: "Issued",
              color: REPORT_COLORS.issued,
              type: "area",
            },
            {
              key: "completed",
              label: "Completed",
              color: REPORT_COLORS.completed,
            },
            {
              key: "outstanding",
              label: "Outstanding",
              color: REPORT_COLORS.outstanding,
            },
          ]}
        />
      </ReportChartCard>

      <ReportChartCard
        className="col-span-2 md:col-span-6"
        title="Category distribution"
        description="Completed, Accepted only and Outstanding add up to issued."
        empty={isEmpty}
        emptyMessage="No loads in this range."
        csv={donutCsv}
      >
        <ReportDonutChart
          data={donutData}
          height={280}
          centerLabel="Loads"
          centerValue={formatNumber(totals.issued)}
        />
      </ReportChartCard>

      <ReportChartCard
        className="col-span-2 md:col-span-6"
        title="Status mix over time"
        description="Completed, Accepted only and Outstanding per period."
        periodLabel={intervalLabel}
        empty={isEmpty}
        emptyMessage="No loads in this range."
        csv={statusMixCsv}
      >
        <ReportStackedBarChart
          data={statusMixData}
          xKey="label"
          height={280}
          series={[
            {
              key: "completed",
              label: "Completed",
              color: REPORT_COLORS.completed,
            },
            {
              key: "acceptedOnly",
              label: "Accepted only",
              color: REPORT_COLORS.acceptedOnly,
            },
            {
              key: "outstanding",
              label: "Outstanding",
              color: REPORT_COLORS.outstanding,
            },
          ]}
        />
      </ReportChartCard>

      <MonthlySummaryTable monthly={monthly} />
    </div>
  );
}

function MonthlySummaryTable({ monthly }: { monthly: MonthlySummary[] }) {
  return (
    <div className="col-span-2 md:col-span-12">
      <ReportTableCard
        title="Monthly summary"
        description="Loads created per month in the selected range."
      >
        <table className="w-full min-w-[720px] text-xs">
          <thead>
            <tr className="border-b border-border bg-muted/50 text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2 text-left font-medium">Month</th>
              <th className="px-4 py-2 text-right font-medium">Issued</th>
              <th className="px-4 py-2 text-right font-medium">Accepted</th>
              <th className="px-4 py-2 text-right font-medium">Completed</th>
              <th className="px-4 py-2 text-right font-medium">Outstanding</th>
              <th className="px-4 py-2 text-right font-medium">Accepted only</th>
              <th className="px-4 py-2 text-right font-medium">Completion %</th>
            </tr>
          </thead>
          <tbody>
            {monthly.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-8 text-center text-muted-foreground"
                >
                  No loads in this range.
                </td>
              </tr>
            ) : (
              monthly.map((row) => (
                <tr
                  key={row.month}
                  className="border-b border-border/60 last:border-b-0"
                >
                  <td className="px-4 py-2 font-medium text-foreground">
                    {monthLabel(row.month)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatNumber(row.metrics.issued)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatNumber(row.metrics.accepted)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatNumber(row.metrics.completed)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatNumber(row.metrics.outstanding)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatNumber(row.metrics.acceptedOnly)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {row.metrics.issued > 0
                      ? `${((row.metrics.completed / row.metrics.issued) * 100).toFixed(1)}%`
                      : "0%"}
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
