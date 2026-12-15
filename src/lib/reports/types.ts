import { monthKey } from "./dates";

export type ReportGroupBy = "driver" | "fleet" | "customer";

export type SummaryMetrics = {
  issued: number;
  accepted: number;
  acceptedOnly: number;
  completed: number;
  outstanding: number;
  delayed: number;
  onTime: number;
  noPlan: number;
  inProgress: number;
  estimatedKm: number;
  actualKm: number;
  actualHours: number;
  delayHours: number;
  turnaroundHours: number;
};

export const EMPTY_METRICS: SummaryMetrics = {
  issued: 0,
  accepted: 0,
  acceptedOnly: 0,
  completed: 0,
  outstanding: 0,
  delayed: 0,
  onTime: 0,
  noPlan: 0,
  inProgress: 0,
  estimatedKm: 0,
  actualKm: 0,
  actualHours: 0,
  delayHours: 0,
  turnaroundHours: 0,
};

export type SummaryDailyRow = {
  date: string;
  key: string;
  metrics: SummaryMetrics;
};

export type SummaryGroup = {
  key: string;
  metrics: SummaryMetrics;
};

export type MonthlySummary = {
  month: string;
  metrics: SummaryMetrics;
};

export type SummaryResponse = {
  from: string;
  to: string;
  totals: SummaryMetrics;
  monthly: MonthlySummary[];
  daily: { date: string; metrics: SummaryMetrics }[];
};

export type TurnaroundResponse = SummaryResponse & {
  statusBreakdown: { key: string; count: number }[];
};

export type ActivityResponse = {
  from: string;
  to: string;
  groupBy: ReportGroupBy;
  totals: SummaryMetrics;
  groups: SummaryGroup[];
};

export type LoadPlanSummaryResponse = {
  from: string;
  to: string;
  groupBy: ReportGroupBy;
  totals: SummaryMetrics;
  groups: SummaryGroup[];
};

export type LoadPlanDetailPageResponse = {
  from: string;
  to: string;
  detail: {
    rows: Record<string, string | number>[];
    page: number;
    pageSize: number;
    total: number;
  };
};

function numberOrZero(value: unknown): number {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
}

export function mapSummaryRow(row: Record<string, unknown>): SummaryDailyRow {
  return {
    date: String(row.summary_date ?? ""),
    key: String(row.dimension_key ?? ""),
    metrics: {
      issued: numberOrZero(row.issued_count),
      accepted: numberOrZero(row.accepted_count),
      acceptedOnly: numberOrZero(row.accepted_only_count),
      completed: numberOrZero(row.completed_count),
      outstanding: numberOrZero(row.outstanding_count),
      delayed: numberOrZero(row.delayed_count),
      onTime: numberOrZero(row.on_time_count),
      noPlan: numberOrZero(row.no_plan_count),
      inProgress: numberOrZero(row.in_progress_count),
      estimatedKm: numberOrZero(row.estimated_km),
      actualKm: numberOrZero(row.actual_km),
      actualHours: numberOrZero(row.actual_hours),
      delayHours: numberOrZero(row.delay_hours),
      turnaroundHours: numberOrZero(row.turnaround_hours),
    },
  };
}

export function addMetrics(
  a: SummaryMetrics,
  b: SummaryMetrics
): SummaryMetrics {
  return {
    issued: a.issued + b.issued,
    accepted: a.accepted + b.accepted,
    acceptedOnly: a.acceptedOnly + b.acceptedOnly,
    completed: a.completed + b.completed,
    outstanding: a.outstanding + b.outstanding,
    delayed: a.delayed + b.delayed,
    onTime: a.onTime + b.onTime,
    noPlan: a.noPlan + b.noPlan,
    inProgress: a.inProgress + b.inProgress,
    estimatedKm: a.estimatedKm + b.estimatedKm,
    actualKm: a.actualKm + b.actualKm,
    actualHours: a.actualHours + b.actualHours,
    delayHours: a.delayHours + b.delayHours,
    turnaroundHours: a.turnaroundHours + b.turnaroundHours,
  };
}

export function aggregateMetrics(rows: SummaryDailyRow[]): SummaryMetrics {
  return rows.reduce(
    (total, row) => addMetrics(total, row.metrics),
    { ...EMPTY_METRICS }
  );
}

export function aggregateByKey(rows: SummaryDailyRow[]): SummaryGroup[] {
  const map = new Map<string, SummaryMetrics>();
  for (const row of rows) {
    const current = map.get(row.key) ?? { ...EMPTY_METRICS };
    map.set(row.key, addMetrics(current, row.metrics));
  }
  return Array.from(map.entries())
    .map(([key, metrics]) => ({ key, metrics }))
    .sort((a, b) => {
      if (b.metrics.issued !== a.metrics.issued) {
        return b.metrics.issued - a.metrics.issued;
      }
      return a.key.localeCompare(b.key);
    });
}

export function aggregateMonthly(rows: SummaryDailyRow[]): MonthlySummary[] {
  const map = new Map<string, SummaryMetrics>();
  for (const row of rows) {
    if (!row.date) continue;
    const month = monthKey(row.date);
    const current = map.get(month) ?? { ...EMPTY_METRICS };
    map.set(month, addMetrics(current, row.metrics));
  }
  return Array.from(map.entries())
    .map(([month, metrics]) => ({ month, metrics }))
    .sort((a, b) => a.month.localeCompare(b.month));
}

export type BaseMetricInput = {
  hasAccepted: boolean;
  hasCompleted: boolean;
  delayStatus: string;
  delayHours: number | null;
  actualHours: number | null;
  turnaroundHours: number | null;
  estimatedDistance: number;
  actualDistance: number;
};

export function metricsFromBaseRows(rows: BaseMetricInput[]): SummaryMetrics {
  const metrics: SummaryMetrics = { ...EMPTY_METRICS };
  for (const row of rows) {
    metrics.issued += 1;
    if (row.hasAccepted) metrics.accepted += 1;
    if (row.hasAccepted && !row.hasCompleted) metrics.acceptedOnly += 1;
    if (row.hasCompleted) metrics.completed += 1;
    if (!row.hasAccepted && !row.hasCompleted) metrics.outstanding += 1;

    if (row.delayStatus === "delayed") metrics.delayed += 1;
    else if (row.delayStatus === "on_time") metrics.onTime += 1;
    else if (row.delayStatus === "no_plan") metrics.noPlan += 1;
    else if (row.delayStatus === "in_progress") metrics.inProgress += 1;

    metrics.estimatedKm += Number(row.estimatedDistance ?? 0) || 0;
    metrics.actualKm += Number(row.actualDistance ?? 0) || 0;
    metrics.actualHours += Number(row.actualHours ?? 0) || 0;
    metrics.delayHours += Math.max(0, Number(row.delayHours ?? 0) || 0);
    metrics.turnaroundHours += Number(row.turnaroundHours ?? 0) || 0;
  }
  return metrics;
}
