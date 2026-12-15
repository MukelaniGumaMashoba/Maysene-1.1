"use client";

import { useMemo } from "react";
import { formatNumber } from "@/lib/reports/dates";
import type { TurnaroundResponse } from "@/lib/reports/types";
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
  ReportHorizontalBarChart,
  ReportLineChart,
} from "@/components/reporting/ReportCharts";
import { ReportKpiCard } from "@/components/reporting/ReportKpiCard";
import { ReportTableCard } from "@/components/reporting/ReportTableCard";
import {
  ReportErrorState,
  ReportLoadingState,
} from "@/components/reporting/ReportStates";
import { useReportFetch } from "./useReportFetch";

export function TurnaroundReport({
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
  const url = `/api/reports/trips/turnaround?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  const { data, loading, error, retry } = useReportFetch<TurnaroundResponse>(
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
    return buildMetricBuckets(data.daily, from, to, resolvedInterval);
  }, [data, from, to, resolvedInterval]);

  const trendData = useMemo(() => {
    const isDaily = resolvedInterval === "day";
    return bucketRows.map((bucket, index) => {
      const metrics = bucket.metrics;
      const planned = metrics.onTime + metrics.delayed;
      const rawTurnaround =
        metrics.completed > 0
          ? round2(metrics.turnaroundHours / metrics.completed)
          : null;
      const rawDelay =
        planned > 0 ? round2(metrics.delayHours / planned) : null;

      let turnaround = rawTurnaround;
      let delay = rawDelay;

      if (isDaily) {
        const windowStart = Math.max(0, index - 6);
        let completedSum = 0;
        let turnaroundSum = 0;
        let plannedSum = 0;
        let delaySum = 0;

        for (let i = windowStart; i <= index; i += 1) {
          const windowMetrics = bucketRows[i].metrics;
          completedSum += windowMetrics.completed;
          turnaroundSum += windowMetrics.turnaroundHours;
          plannedSum += windowMetrics.onTime + windowMetrics.delayed;
          delaySum += windowMetrics.delayHours;
        }

        turnaround =
          completedSum > 0 ? round2(turnaroundSum / completedSum) : null;
        delay = plannedSum > 0 ? round2(delaySum / plannedSum) : null;
      }

      return {
        label: bucket.label,
        loads: metrics.issued,
        completed: metrics.completed,
        planned,
        rawTurnaround,
        rawDelay,
        turnaround,
        delay,
      };
    });
  }, [bucketRows, resolvedInterval]);

  const donutData = useMemo(() => {
    if (!data) return [];
    return [
      {
        name: "On time",
        value: data.totals.onTime,
        fill: REPORT_COLORS.onTime,
      },
      {
        name: "Delayed",
        value: data.totals.delayed,
        fill: REPORT_COLORS.delayed,
      },
      {
        name: "No plan",
        value: data.totals.noPlan,
        fill: REPORT_COLORS.noPlan,
      },
      {
        name: "In progress",
        value: data.totals.inProgress,
        fill: REPORT_COLORS.inProgress,
      },
    ];
  }, [data]);

  const statusData = useMemo(() => {
    if (!data) return [];
    return data.statusBreakdown.map((item) => ({
      name: item.key || "unknown",
      loads: item.count,
    }));
  }, [data]);

  if (loading && !data) return <ReportLoadingState />;
  if (error && !data) {
    return <ReportErrorState message={error} onRetry={retry} />;
  }
  if (!data) return null;

  const { totals, statusBreakdown } = data;
  const isEmpty = totals.issued === 0;
  const planned = totals.onTime + totals.delayed;
  const onTimePct = planned > 0 ? (totals.onTime / planned) * 100 : 0;
  const avgTurnaround =
    totals.completed > 0 ? totals.turnaroundHours / totals.completed : 0;
  const avgDelay = planned > 0 ? totals.delayHours / planned : 0;
  const trendHasData = trendData.some(
    (row) => row.turnaround != null || row.delay != null
  );
  const statusTotal = donutData.reduce((sum, item) => sum + item.value, 0);

  const donutCsv = {
    title: "On-time vs delayed",
    filename: `turnaround-delay-mix-${from}_${to}`,
    columns: [
      { key: "category", label: "Category" },
      { key: "count", label: "Loads" },
      { key: "share", label: "Share (%)" },
    ],
    rows: donutData.map((item) => ({
      category: item.name,
      count: item.value,
      share: statusTotal > 0 ? round2((item.value / statusTotal) * 100) : 0,
    })),
  };

  const statusCsv = {
    title: "Load status breakdown",
    filename: `turnaround-status-${from}_${to}`,
    columns: [
      { key: "status", label: "Load status" },
      { key: "loads", label: "Loads" },
    ],
    rows: statusData.map((item) => ({
      status: item.name,
      loads: item.loads,
    })),
  };

  const isDailyTrend = resolvedInterval === "day";
  const trendCsv = {
    title: "Turnaround and delay over time",
    filename: `turnaround-trend-${from}_${to}`,
    columns: isDailyTrend
      ? [
          { key: "period", label: "Period" },
          { key: "start", label: "Period start" },
          { key: "loads", label: "Loads" },
          { key: "completed", label: "Completed loads" },
          { key: "planned", label: "Planned loads" },
          { key: "rawTurnaround", label: "Daily avg turnaround (h)" },
          { key: "rawDelay", label: "Daily avg delay (h)" },
          { key: "turnaround", label: "7-day avg turnaround (h)" },
          { key: "delay", label: "7-day avg delay (h)" },
        ]
      : [
          { key: "period", label: "Period" },
          { key: "start", label: "Period start" },
          { key: "loads", label: "Loads" },
          { key: "completed", label: "Completed loads" },
          { key: "planned", label: "Planned loads" },
          { key: "turnaround", label: "Avg turnaround (h)" },
          { key: "delay", label: "Avg delay (h)" },
        ],
    rows: bucketRows.map((bucket, index) => {
      const row = trendData[index];
      const base = {
        period: bucket.fullLabel,
        start: bucket.key,
        loads: bucket.metrics.issued,
        completed: row?.completed ?? 0,
        planned: row?.planned ?? 0,
      };
      if (isDailyTrend) {
        return {
          ...base,
          rawTurnaround: row?.rawTurnaround ?? "",
          rawDelay: row?.rawDelay ?? "",
          turnaround: row?.turnaround ?? "",
          delay: row?.delay ?? "",
        };
      }
      return {
        ...base,
        turnaround: row?.turnaround ?? "",
        delay: row?.delay ?? "",
      };
    }),
  };

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-12 md:gap-4">
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label="Total loads"
        value={formatNumber(totals.issued)}
        hint={`${formatNumber(totals.completed)} completed · ${formatNumber(totals.outstanding)} outstanding`}
        accent={REPORT_COLORS.blue}
      />
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label="On time"
        value={formatNumber(totals.onTime)}
        hint={`${onTimePct.toFixed(1)}% of planned loads`}
        accent={REPORT_COLORS.onTime}
      />
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label="Delayed"
        value={formatNumber(totals.delayed)}
        hint={`No plan ${formatNumber(totals.noPlan)} · In progress ${formatNumber(totals.inProgress)}`}
        accent={REPORT_COLORS.delayed}
      />
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label="Avg turnaround"
        value={formatNumber(avgTurnaround, 1)}
        unit="h"
        hint={`Avg delay ${formatNumber(avgDelay, 1)}h across planned loads`}
        accent={REPORT_COLORS.blueDark}
      />

      <ReportChartCard
        className="col-span-2 md:col-span-6"
        title="On-time vs delayed"
        description="Delay is actual completion minus planned end."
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
        title="Load status breakdown"
        description="Current trips.status for the selected range."
        empty={isEmpty || statusData.length === 0}
        emptyMessage="No loads in this range."
        csv={statusCsv}
      >
        <ReportHorizontalBarChart
          data={statusData}
          nameKey="name"
          valueKey="loads"
          label="Loads"
          color={REPORT_COLORS.blue}
          height={280}
        />
      </ReportChartCard>

      <ReportChartCard
        className="col-span-2 md:col-span-12"
        title="Turnaround and delay over time"
        description={
          isDailyTrend
            ? "Weighted 7-day rolling average of turnaround per completed load and delay per planned load."
            : `Weighted average hours per completed load and per planned load, by ${resolvedInterval}.`
        }
        periodLabel={intervalLabel}
        footer={
          isDailyTrend
            ? "Weighted by completed/planned loads over the trailing 7 days. All loads are included; no outliers removed."
            : "Weighted by completed/planned loads. All loads are included; no outliers removed."
        }
        empty={isEmpty || !trendHasData}
        emptyMessage="No turnaround data in this range."
        csv={trendCsv}
      >
        <ReportLineChart
          data={trendData}
          xKey="label"
          height={340}
          yTickFormatter={(value) => formatNumber(value, 1)}
          series={[
            {
              key: "turnaround",
              label: isDailyTrend
                ? "7-day avg turnaround (h)"
                : "Avg turnaround (h)",
              color: REPORT_COLORS.blue,
            },
            {
              key: "delay",
              label: isDailyTrend
                ? "7-day avg delay (h)"
                : "Avg delay (h)",
              color: REPORT_COLORS.delayed,
            },
          ]}
        />
      </ReportChartCard>

      <ReportTableCard
        className="col-span-2 md:col-span-12"
        title="Load status summary"
        description="Counts by trips.status."
      >
        <table className="w-full min-w-[420px] text-xs">
          <thead>
            <tr className="border-b border-border bg-muted/50 text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2 text-left font-medium">Load status</th>
              <th className="px-4 py-2 text-right font-medium">Loads</th>
              <th className="px-4 py-2 text-right font-medium">Share</th>
            </tr>
          </thead>
          <tbody>
            {statusBreakdown.length === 0 ? (
              <tr>
                <td
                  colSpan={3}
                  className="px-4 py-8 text-center text-muted-foreground"
                >
                  No loads in this range.
                </td>
              </tr>
            ) : (
              statusBreakdown.map((row) => (
                <tr
                  key={row.key}
                  className="border-b border-border/60 last:border-b-0"
                >
                  <td className="px-4 py-2 font-medium capitalize text-foreground">
                    {row.key.replace(/-/g, " ")}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatNumber(row.count)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {totals.issued > 0
                      ? `${((row.count / totals.issued) * 100).toFixed(1)}%`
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
