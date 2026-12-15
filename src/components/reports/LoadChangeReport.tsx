"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AuditDiffTable,
  type AuditChangeRow,
} from "@/components/audit/AuditDiff";
import { formatDateTime, formatNumber } from "@/lib/reports/dates";
import {
  loadChangeCategoryDescription,
  loadChangeCategoryLabel,
  sourceLabel,
  summarizeLoadChangeEvent,
  type LoadChangeCategory,
  type LoadChangeResponse,
} from "@/lib/reports/trip-changes";
import {
  buildBucketList,
  bucketStart,
  resolveInterval,
  type ReportInterval,
} from "@/lib/reporting/series";
import { REPORT_COLORS } from "@/lib/reporting/theme";
import { ReportChartCard } from "@/components/reporting/ReportChartCard";
import {
  ReportHorizontalBarChart,
  ReportTrendChart,
} from "@/components/reporting/ReportCharts";
import { ReportKpiCard } from "@/components/reporting/ReportKpiCard";
import { ReportTableCard } from "@/components/reporting/ReportTableCard";
import {
  ReportErrorState,
  ReportLoadingState,
} from "@/components/reporting/ReportStates";
import { useReportFetch } from "./useReportFetch";

export function LoadChangeReport({
  category,
  from,
  to,
  refreshKey,
  interval,
  actorSearch,
  field,
  search,
}: {
  category: LoadChangeCategory | null;
  from: string;
  to: string;
  refreshKey: number;
  interval: ReportInterval;
  actorSearch: string;
  field: string;
  search: string;
}) {
  const [page, setPage] = useState(0);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const pageSize = 25;

  useEffect(() => {
    setPage(0);
  }, [category, from, to, actorSearch, field, search]);

  useEffect(() => {
    setExpandedId(null);
  }, [category, from, to, actorSearch, field, search, page]);

  const params = new URLSearchParams({
    from,
    to,
    page: String(page),
    pageSize: String(pageSize),
  });
  if (category) params.set("category", category);
  if (actorSearch) params.set("actor", actorSearch);
  if (field) params.set("field", field);
  if (search) params.set("search", search);

  const url = `/api/reports/trips/changes?${params.toString()}`;
  const { data, loading, error, retry } = useReportFetch<LoadChangeResponse>(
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

  const trendRows = useMemo(() => {
    if (!data) return [];
    const buckets = buildBucketList(from, to, resolvedInterval);
    const counts = new Map<string, number>();

    for (const row of data.daily ?? []) {
      if (!row.day) continue;
      const key = bucketStart(row.day, resolvedInterval);
      counts.set(key, (counts.get(key) ?? 0) + Number(row.count ?? 0));
    }

    return buckets.map((bucket) => ({
      key: bucket.key,
      label: bucket.label,
      fullLabel: bucket.fullLabel,
      changes: counts.get(bucket.key) ?? 0,
    }));
  }, [data, from, to, resolvedInterval]);

  if (loading && !data) return <ReportLoadingState />;
  if (error && !data) {
    return <ReportErrorState message={error} onRetry={retry} />;
  }
  if (!data) return null;

  const { totals, pagination } = data;
  const categoryTitle = loadChangeCategoryLabel(category);
  const kpiLabel = category ? categoryTitle : "Changes";
  const categoryDescription = loadChangeCategoryDescription(category);
  const isEmpty = totals.events === 0;

  const actorRows = (data.byActor ?? []).map((actor) => ({
    name: actor.actor_name || actor.actor_email || "System",
    email: actor.actor_email ?? "",
    role: actor.actor_role ?? "",
    changes: actor.count,
  }));

  const fieldRows = (data.byField ?? []).map((item) => ({
    name: item.label,
    changes: item.count,
  }));

  const chartHeight = Math.max(
    220,
    Math.min(
      340,
      Math.max(actorRows.length, fieldRows.length) * 30 + 60
    )
  );

  const total = pagination?.total ?? 0;
  const currentPage = pagination?.page ?? page;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const fromRow = total === 0 ? 0 : currentPage * pageSize + 1;
  const toRow = Math.min(total, (currentPage + 1) * pageSize);

  const trendCsv = {
    title: `${categoryTitle} over time`,
    filename: `load-${category}-trend-${from}_${to}`,
    columns: [
      { key: "period", label: "Period" },
      { key: "start", label: "Period start" },
      { key: "changes", label: "Changes" },
    ],
    rows: trendRows.map((row) => ({
      period: row.fullLabel,
      start: row.key,
      changes: row.changes,
    })),
  };

  const actorCsv = {
    title: "Changes by user",
    filename: `load-${category}-by-user-${from}_${to}`,
    columns: [
      { key: "user", label: "User" },
      { key: "email", label: "Email" },
      { key: "role", label: "Role" },
      { key: "changes", label: "Changes" },
    ],
    rows: actorRows.map((actor) => ({
      user: actor.name,
      email: actor.email,
      role: actor.role,
      changes: actor.changes,
    })),
  };

  const fieldCsv = {
    title: "Fields changed",
    filename: `load-${category}-by-field-${from}_${to}`,
    columns: [
      { key: "field", label: "Field" },
      { key: "changes", label: "Changes" },
    ],
    rows: fieldRows.map((item) => ({
      field: item.name,
      changes: item.changes,
    })),
  };

  const showReason = category === "cancellations";
  const showType = category === null;
  const columnCount =
    7 + (showType ? 1 : 0) + (showReason ? 1 : 0);
  const eventsHint =
    category === "cancellations"
      ? `${formatNumber(totals.with_notes)} with reason notes`
      : `${formatNumber(totals.distinct_fields)} fields changed`;
  const avgPerDay = Number(totals.avg_per_day ?? 0);

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-12 md:gap-4">
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label={kpiLabel}
        value={formatNumber(totals.events)}
        hint={eventsHint}
        accent={REPORT_COLORS.blue}
      />
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label="Loads affected"
        value={formatNumber(totals.loads)}
        hint="Distinct loads changed"
        accent={REPORT_COLORS.blueDark}
      />
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label="Users"
        value={formatNumber(totals.users)}
        hint="Distinct users who made a change"
        accent={REPORT_COLORS.blueLight}
      />
      <ReportKpiCard
        className="col-span-1 md:col-span-3"
        label="Avg per day"
        value={formatNumber(avgPerDay, avgPerDay < 1 ? 2 : 1)}
        hint={`${formatNumber(totals.days)} day${totals.days === 1 ? "" : "s"} in range`}
        accent={REPORT_COLORS.blue}
      />

      <ReportChartCard
        className="col-span-2 md:col-span-12"
        title={`${categoryTitle} over time`}
        description="Change events per period from the audit trail."
        periodLabel={intervalLabel}
        footer={categoryDescription}
        empty={isEmpty}
        emptyMessage="No changes in this range."
        csv={trendCsv}
      >
        <ReportTrendChart
          data={trendRows}
          xKey="label"
          height={340}
          showLegend={false}
          series={[
            {
              key: "changes",
              label: categoryTitle,
              color: REPORT_COLORS.blue,
              type: "area",
            },
          ]}
        />
      </ReportChartCard>

      <ReportChartCard
        className="col-span-2 md:col-span-6"
        title="Changes by user"
        description="Top users by number of changes in the selected range."
        empty={isEmpty || actorRows.length === 0}
        emptyMessage="No changes in this range."
        csv={actorCsv}
      >
        <ReportHorizontalBarChart
          data={actorRows}
          nameKey="name"
          valueKey="changes"
          label="Changes"
          color={REPORT_COLORS.blue}
          height={chartHeight}
        />
      </ReportChartCard>

      <ReportChartCard
        className="col-span-2 md:col-span-6"
        title="Fields changed"
        description="Most frequently changed load fields in the selected range."
        empty={isEmpty || fieldRows.length === 0}
        emptyMessage="No changes in this range."
        csv={fieldCsv}
      >
        <ReportHorizontalBarChart
          data={fieldRows}
          nameKey="name"
          valueKey="changes"
          label="Changes"
          color={REPORT_COLORS.blueDark}
          height={chartHeight}
        />
      </ReportChartCard>

      <ReportTableCard
        className="col-span-2 md:col-span-12"
        title={`${categoryTitle} log`}
        description={categoryDescription}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {total === 0
                ? "No rows"
                : `Showing ${fromRow}–${toRow} of ${formatNumber(total)} changes`}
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
        <table className="w-full min-w-[1080px] text-xs">
          <thead>
            <tr className="border-b border-border bg-muted/50 text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2 text-left font-medium">When</th>
              <th className="px-4 py-2 text-left font-medium">Load nr</th>
              {showType && (
                <th className="px-4 py-2 text-left font-medium">Type</th>
              )}
              <th className="px-4 py-2 text-left font-medium">Changed by</th>
              <th className="px-4 py-2 text-left font-medium">Changed fields</th>
              <th className="px-4 py-2 text-left font-medium">Summary</th>
              {showReason && (
                <th className="px-4 py-2 text-left font-medium">Reason</th>
              )}
              <th className="px-4 py-2 text-left font-medium">Source</th>
              <th className="px-4 py-2 text-right font-medium" />
            </tr>
          </thead>
          <tbody>
            {(data.events ?? []).length === 0 ? (
              <tr>
                <td
                  colSpan={columnCount}
                  className="px-4 py-8 text-center text-muted-foreground"
                >
                  No changes found for the selected filters.
                </td>
              </tr>
            ) : (
              (data.events ?? []).map((event) => {
                const isExpanded = expandedId === event.id;
                const summary = summarizeLoadChangeEvent(event);
                return (
                  <Fragment key={event.id}>
                    <tr
                      className="cursor-pointer border-b border-border/60 last:border-b-0 hover:bg-muted/30"
                      onClick={() =>
                        setExpandedId(isExpanded ? null : event.id)
                      }
                    >
                      <td className="whitespace-nowrap px-4 py-2 text-muted-foreground">
                        {formatDateTime(event.occurred_at)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 font-medium text-foreground">
                        {event.trip_id || event.load_ref || event.entity_pk || "—"}
                      </td>
                      {showType && (
                        <td className="whitespace-nowrap px-4 py-2 text-muted-foreground">
                          {loadChangeCategoryLabel(event.category)}
                        </td>
                      )}
                      <td className="px-4 py-2">
                        <div className="font-medium text-foreground">
                          {event.actor_name || event.actor_email || "System"}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {event.actor_email || event.actor_role || ""}
                        </div>
                      </td>
                      <td className="px-4 py-2 text-foreground">
                        {(event.fields_changed ?? []).join(", ") || "—"}
                      </td>
                      <td className="max-w-[340px] px-4 py-2 text-muted-foreground">
                        <span className="line-clamp-3" title={summary}>
                          {summary}
                        </span>
                      </td>
                      {showReason && (
                        <td className="max-w-[260px] px-4 py-2 text-muted-foreground">
                          {event.reason || "—"}
                        </td>
                      )}
                      <td className="whitespace-nowrap px-4 py-2 text-muted-foreground">
                        {sourceLabel(event.source)}
                      </td>
                      <td className="px-4 py-2 text-right">
                        {isExpanded ? (
                          <ChevronDown className="ml-auto h-3.5 w-3.5 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="ml-auto h-3.5 w-3.5 text-muted-foreground" />
                        )}
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="border-b border-border/60 last:border-b-0 bg-muted/20">
                        <td colSpan={columnCount} className="px-4 py-3">
                          <div className="rounded-[4px] border border-border bg-card p-3">
                            <AuditDiffTable
                              changes={(event.changes ?? []) as AuditChangeRow[]}
                            />
                            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-muted-foreground">
                              <span>Event #{event.id}</span>
                              <span>
                                Action:{" "}
                                {event.action === "delete" ? "Deleted" : "Updated"}
                              </span>
                              <span>Source: {sourceLabel(event.source)}</span>
                              <span>
                                Actor: {event.actor_email || "System"}
                              </span>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </ReportTableCard>
    </div>
  );
}
