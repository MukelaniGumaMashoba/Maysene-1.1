import type { Cell, Sheet } from "write-excel-file/node";
import { monthKey, monthLabel } from "./dates";
import {
  buildSheet,
  delayLabel,
  delayStyle,
  styledCell,
} from "./excel";
import { TRIP_SUMMARY_HEADERS } from "./load-plan-summary";
import {
  groupBaseRows,
  statusBreakdownFromBase,
  type BaseRow,
} from "./queries";
import {
  metricsFromBaseRows,
  type ReportGroupBy,
  type SummaryGroup,
  type SummaryMetrics,
} from "./types";

function round2(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function dateCell(value: string | null | undefined): Cell {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return { value: date, type: Date, format: "dd/mm/yyyy hh:mm" } as Cell;
}

function hoursBetween(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  const a = new Date(start).getTime();
  const b = new Date(end).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return (b - a) / 3600000;
}

function categoryLabel(category: string): string {
  if (category === "completed") return "Completed";
  if (category === "accepted") return "Accepted only";
  return "Outstanding";
}

function avgTurnaround(metrics: SummaryMetrics): number {
  return metrics.completed > 0
    ? round2(metrics.turnaroundHours / metrics.completed)
    : 0;
}

function avgDelay(metrics: SummaryMetrics): number {
  const planned = metrics.onTime + metrics.delayed;
  return planned > 0 ? round2(metrics.delayHours / planned) : 0;
}

function summaryGroupsByMonth(rows: BaseRow[]) {
  const map = new Map<string, BaseRow[]>();
  for (const row of rows) {
    const key = monthKey(row.createdDate);
    const list = map.get(key) ?? [];
    list.push(row);
    map.set(key, list);
  }
  return Array.from(map.entries())
    .map(([month, list]) => ({
      month,
      metrics: metricsFromBaseRows(list),
    }))
    .sort((a, b) => a.month.localeCompare(b.month));
}

export function buildOverviewSheets(rows: BaseRow[]): Sheet<any>[] {
  const totals = metricsFromBaseRows(rows);
  const monthly = summaryGroupsByMonth(rows);

  const summarySheet = buildSheet({
    name: "Summary",
    headers: ["Metric", "Value"],
    rows: [
      ["Issued", totals.issued],
      ["Accepted", totals.accepted],
      ["Completed", totals.completed],
      ["Outstanding", totals.outstanding],
      ["Accepted only", totals.acceptedOnly],
      ["Delayed", totals.delayed],
      ["On time", totals.onTime],
      ["No plan", totals.noPlan],
      ["In progress", totals.inProgress],
      [
        "Acceptance rate %",
        totals.issued > 0 ? round2((totals.accepted / totals.issued) * 100) : 0,
      ],
      [
        "Completion rate %",
        totals.issued > 0 ? round2((totals.completed / totals.issued) * 100) : 0,
      ],
    ],
    widths: [24, 16],
  });

  const monthlySheet = buildSheet({
    name: "Monthly",
    headers: [
      "Month",
      "Issued",
      "Accepted",
      "Completed",
      "Outstanding",
      "Accepted only",
      "Delayed",
      "On time",
      "No plan",
      "In progress",
      "Estimated KM",
      "Actual KM",
      "Completion %",
    ],
    rows: monthly.map(({ month, metrics }) => [
      monthLabel(month),
      metrics.issued,
      metrics.accepted,
      metrics.completed,
      metrics.outstanding,
      metrics.acceptedOnly,
      metrics.delayed,
      metrics.onTime,
      metrics.noPlan,
      metrics.inProgress,
      round2(metrics.estimatedKm),
      round2(metrics.actualKm),
      metrics.issued > 0
        ? round2((metrics.completed / metrics.issued) * 100)
        : 0,
    ]),
    widths: [14, 10, 10, 11, 12, 12, 10, 10, 10, 11, 13, 11, 13],
  });

  const pivotSheet = buildSheet({
    name: "Pivot",
    headers: ["Month", "Completed", "Accepted only", "Outstanding", "Total"],
    rows: monthly.map(({ month, metrics }) => [
      monthLabel(month),
      metrics.completed,
      metrics.acceptedOnly,
      metrics.outstanding,
      metrics.issued,
    ]),
    widths: [14, 12, 14, 12, 10],
  });

  const loadsSheet = buildSheet({
    name: "Loads",
    headers: [
      "Load nr",
      "Load date",
      "Status",
      "Accepted",
      "Completed",
      "Category",
      "Accepted at",
      "Completed at",
      "Customer",
      "Driver",
      "Vehicle",
      "Origin",
      "Destination",
      "Estimated KM",
      "Actual KM",
    ],
    rows: rows.map((row) => [
      row.tripId,
      row.createdDate,
      row.tripStatus,
      row.hasAccepted ? "Yes" : "No",
      row.hasCompleted ? "Yes" : "No",
      categoryLabel(row.category),
      dateCell(row.acceptedAt),
      dateCell(row.completedAt),
      row.customer,
      row.driverNames,
      row.fleet,
      row.origin,
      row.destination,
      round2(row.estimatedDistance),
      round2(row.actualDistance),
    ]),
    widths: [14, 12, 14, 10, 11, 14, 18, 18, 24, 24, 14, 22, 22, 12, 12],
  });

  return [summarySheet, monthlySheet, pivotSheet, loadsSheet];
}

export function buildTurnaroundSheets(rows: BaseRow[]): Sheet<any>[] {
  const totals = metricsFromBaseRows(rows);
  const monthly = summaryGroupsByMonth(rows);
  const statuses = statusBreakdownFromBase(rows);

  const summarySheet = buildSheet({
    name: "Summary",
    headers: ["Metric", "Value"],
    rows: [
      ["Total loads", totals.issued],
      ["On time", totals.onTime],
      ["Delayed", totals.delayed],
      ["No plan", totals.noPlan],
      ["In progress", totals.inProgress],
      ["Average turnaround (h)", avgTurnaround(totals)],
      ["Average delay (h)", avgDelay(totals)],
      [
        "On-time %",
        totals.onTime + totals.delayed > 0
          ? round2((totals.onTime / (totals.onTime + totals.delayed)) * 100)
          : 0,
      ],
    ],
    widths: [26, 16],
  });

  const monthlySheet = buildSheet({
    name: "By Month",
    headers: [
      "Month",
      "Loads",
      "On time",
      "Delayed",
      "No plan",
      "In progress",
      "Avg turnaround (h)",
      "Avg delay (h)",
    ],
    rows: monthly.map(({ month, metrics }) => [
      monthLabel(month),
      metrics.issued,
      metrics.onTime,
      metrics.delayed,
      metrics.noPlan,
      metrics.inProgress,
      avgTurnaround(metrics),
      avgDelay(metrics),
    ]),
    widths: [14, 10, 10, 10, 10, 11, 18, 14],
  });

  const statusSheet = buildSheet({
    name: "By Status",
    headers: ["Load status", "Loads"],
    rows: statuses.map((status) => [status.key, status.count]),
    widths: [22, 10],
  });

  const loadsSheet = buildSheet({
    name: "Loads",
    headers: [
      "Load nr",
      "Load date",
      "Load status",
      "Customer",
      "Driver",
      "Vehicle",
      "Planned Start",
      "Planned End",
      "Actual Start",
      "Actual End",
      "Planned Duration (h)",
      "Actual Duration (h)",
      "Turnaround (h)",
      "Delay (h)",
      "Delay Status",
    ],
    rows: rows.map((row) => {
      const style = delayStyle(row.delayStatus);
      const delayValue = row.delayHours == null ? "" : round2(row.delayHours);
      const statusLabel = delayLabel(row.delayStatus);

      return [
        row.tripId,
        row.createdDate,
        row.tripStatus,
        row.customer,
        row.driverNames,
        row.fleet,
        dateCell(row.plannedStartAt),
        dateCell(row.plannedEndAt),
        dateCell(row.actualStartAt),
        dateCell(row.actualEndAt),
        round2(
          hoursBetween(row.plannedStartAt, row.plannedEndAt) ?? 0
        ) || "",
        row.actualHours == null ? "" : round2(row.actualHours),
        row.turnaroundHours == null ? "" : round2(row.turnaroundHours),
        style ? styledCell(delayValue, style) : delayValue,
        styledCell(statusLabel, style),
      ];
    }),
    widths: [14, 12, 14, 22, 24, 14, 18, 18, 18, 18, 18, 16, 14, 12, 14],
  });

  return [summarySheet, monthlySheet, statusSheet, loadsSheet];
}

function groupsSheet(name: string, groups: SummaryGroup[]): Sheet<any> {
  return buildSheet({
    name,
    headers: [
      "Group",
      "Loads",
      "Completed",
      "Accepted",
      "Accepted only",
      "Outstanding",
      "Delayed",
      "On time",
      "No plan",
      "In progress",
      "Estimated KM",
      "Actual KM",
      "Avg turnaround (h)",
    ],
    rows: groups.map((group) => [
      group.key,
      group.metrics.issued,
      group.metrics.completed,
      group.metrics.accepted,
      group.metrics.acceptedOnly,
      group.metrics.outstanding,
      group.metrics.delayed,
      group.metrics.onTime,
      group.metrics.noPlan,
      group.metrics.inProgress,
      round2(group.metrics.estimatedKm),
      round2(group.metrics.actualKm),
      avgTurnaround(group.metrics),
    ]),
    widths: [28, 10, 11, 10, 12, 12, 10, 10, 10, 11, 13, 11, 16],
  });
}

export function buildActivitySheets(
  rows: BaseRow[],
  groupBy: ReportGroupBy
): Sheet<any>[] {
  const groups = groupBaseRows(rows, groupBy);
  const sheetName =
    groupBy === "driver"
      ? "By Driver"
      : groupBy === "fleet"
        ? "By Fleet"
        : "By Customer";

  const loadsSheet = buildSheet({
    name: "Loads",
    headers: [
      "Load nr",
      "Load date",
      "Status",
      "Driver",
      "Vehicle",
      "Customer",
      "Accepted",
      "Completed",
      "Category",
      "Estimated KM",
      "Actual KM",
      "Delay Status",
    ],
    rows: rows.map((row) => [
      row.tripId,
      row.createdDate,
      row.tripStatus,
      row.driverNames,
      row.fleet,
      row.customer,
      row.hasAccepted ? "Yes" : "No",
      row.hasCompleted ? "Yes" : "No",
      categoryLabel(row.category),
      round2(row.estimatedDistance),
      round2(row.actualDistance),
      styledCell(delayLabel(row.delayStatus), delayStyle(row.delayStatus)),
    ]),
    widths: [14, 12, 14, 24, 14, 24, 10, 11, 14, 12, 12, 14],
  });

  return [groupsSheet(sheetName, groups), loadsSheet];
}

export function buildAllGroupSheets(rows: BaseRow[]): Sheet<any>[] {
  return [
    groupsSheet("By Driver", groupBaseRows(rows, "driver")),
    groupsSheet("By Fleet", groupBaseRows(rows, "fleet")),
    groupsSheet("By Customer", groupBaseRows(rows, "customer")),
  ];
}

export function buildExactTripSummarySheet(
  exactRows: Record<string, string | number>[]
): Sheet<any> {
  const headers = [...TRIP_SUMMARY_HEADERS];
  const widths = [
    14, 12, 22, 16, 14, 24, 24, 24, 14, 14, 24, 12, 12, 12, 12,
    18, 18, 20, 18, 18, 18, 18, 22, 14,
  ];

  return buildSheet({
    name: "Trip Summary",
    headers,
    rows: exactRows.map((row) =>
      headers.map((header) => (row[header] ?? "") as Cell)
    ),
    widths,
  });
}
