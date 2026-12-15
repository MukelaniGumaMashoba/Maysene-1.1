"use client";

import type { ReportGroupBy, SummaryGroup } from "@/lib/reports/types";
import { REPORT_COLORS } from "@/lib/reporting/theme";
import {
  ReportHorizontalBarChart,
  ReportStackedHorizontalBarChart,
} from "./ReportCharts";
import { ReportChartCard } from "./ReportChartCard";

function groupLabels(groupBy: ReportGroupBy) {
  if (groupBy === "fleet") return { single: "vehicle", plural: "vehicles" };
  if (groupBy === "customer") return { single: "customer", plural: "customers" };
  return { single: "driver", plural: "drivers" };
}

export function GroupCharts({
  groups,
  groupBy,
  from,
  to,
  variant,
}: {
  groups: SummaryGroup[];
  groupBy: ReportGroupBy;
  from: string;
  to: string;
  variant: "activity" | "summary";
}) {
  const { single, plural } = groupLabels(groupBy);
  const topGroups = groups.slice(0, 10);
  const chartHeight = Math.max(220, Math.min(340, topGroups.length * 30 + 60));

  const loadsData = topGroups.map((group) => ({
    name: group.key || "Unassigned",
    loads: group.metrics.issued,
  }));

  const stackData = topGroups.map((group) => ({
    name: group.key || "Unassigned",
    completed: group.metrics.completed,
    acceptedOnly: group.metrics.acceptedOnly,
    outstanding: group.metrics.outstanding,
  }));

  const allLoadsRows = groups.map((group) => ({
    group: group.key || "Unassigned",
    loads: group.metrics.issued,
  }));

  const allStackRows = groups.map((group) => ({
    group: group.key || "Unassigned",
    completed: group.metrics.completed,
    acceptedOnly: group.metrics.acceptedOnly,
    outstanding: group.metrics.outstanding,
  }));

  const loadsTitle =
    variant === "activity"
      ? `Top ${plural} by loads`
      : `Loads by ${single}`;
  const statusTitle =
    variant === "activity" ? "Status mix by group" : `Status mix by ${single}`;
  const loadsDescription =
    variant === "activity"
      ? `Top 10 ${plural} in the selected range.`
      : `Top 10 ${plural} by loads in the selected range.`;
  const statusDescription = `Completed, Accepted only and Outstanding for the same top ${plural}.`;

  const filePrefix =
    variant === "activity"
      ? `activity-by-${groupBy}`
      : `summary-by-${groupBy}`;

  return (
    <>
      <ReportChartCard
        className="col-span-2 md:col-span-6"
        title={loadsTitle}
        description={loadsDescription}
        empty={groups.length === 0}
        csv={{
          title: loadsTitle,
          filename: `${filePrefix}-loads-${from}_${to}`,
          columns: [
            { key: "group", label: "Group" },
            { key: "loads", label: "Loads" },
          ],
          rows: allLoadsRows,
        }}
      >
        <ReportHorizontalBarChart
          data={loadsData}
          nameKey="name"
          valueKey="loads"
          label="Loads"
          height={chartHeight}
        />
      </ReportChartCard>

      <ReportChartCard
        className="col-span-2 md:col-span-6"
        title={statusTitle}
        description={statusDescription}
        empty={groups.length === 0}
        csv={{
          title: statusTitle,
          filename: `${filePrefix}-status-${from}_${to}`,
          columns: [
            { key: "group", label: "Group" },
            { key: "completed", label: "Completed" },
            { key: "acceptedOnly", label: "Accepted only" },
            { key: "outstanding", label: "Outstanding" },
          ],
          rows: allStackRows,
        }}
      >
        <ReportStackedHorizontalBarChart
          data={stackData}
          nameKey="name"
          height={chartHeight}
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
    </>
  );
}
