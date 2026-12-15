"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  Download,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { ActivityReport } from "@/components/reports/ActivityReport";
import { LoadChangeReport } from "@/components/reports/LoadChangeReport";
import { LoadOverviewReport } from "@/components/reports/LoadOverviewReport";
import { LoadPlanSummaryReport } from "@/components/reports/LoadPlanSummaryReport";
import { TurnaroundReport } from "@/components/reports/TurnaroundReport";
import { UserActivityReport } from "@/components/reports/UserActivityReport";
import {
  clearReportCache,
  fetchReportJson,
} from "@/components/reports/useReportFetch";
import { ReportLoadingState } from "@/components/reporting/ReportStates";
import { ReportingShell } from "@/components/reporting/ReportingShell";
import { ReportTopRail } from "@/components/reporting/ReportTopRail";
import { SecondaryFilterRail } from "@/components/reporting/SecondaryFilterRail";
import {
  getPresetRange,
  type RangePreset,
} from "@/lib/reports/dates";
import {
  LOAD_CHANGE_CATEGORIES,
  TRIP_CHANGE_FIELDS,
  type LoadChangeCategory,
} from "@/lib/reports/trip-changes";
import type { ReportGroupBy } from "@/lib/reports/types";
import {
  USER_ACTIVITY_STATUS_OPTIONS,
  type UserActivityResponse,
  type UserActivityStatusFilter,
} from "@/lib/users/user-activity";
import type { ReportInterval } from "@/lib/reporting/series";

type ReportTab =
  | "overview"
  | "turnaround"
  | "activity"
  | "summary"
  | "changes"
  | "user-activity";
type PresetOrCustom = RangePreset | "custom";

const FILTER_LABEL_CLASS =
  "text-[10px] font-medium uppercase tracking-wide text-muted-foreground";

export default function ReportsSectionPage() {
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [preset, setPreset] = useState<PresetOrCustom>("30d");
  const [tab, setTab] = useState<ReportTab>("overview");
  const [groupBy, setGroupBy] = useState<ReportGroupBy>("driver");
  const [interval, setInterval] = useState<ReportInterval>("auto");
  const [refreshKey, setRefreshKey] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const [changeSearchInput, setChangeSearchInput] = useState("");
  const [changeSearch, setChangeSearch] = useState("");
  const [changeActorInput, setChangeActorInput] = useState("");
  const [changeActor, setChangeActor] = useState("");
  const [changeField, setChangeField] = useState("all");
  const [changeCategory, setChangeCategory] = useState<
    "all" | LoadChangeCategory
  >("all");

  const [activitySearchInput, setActivitySearchInput] = useState("");
  const [activitySearch, setActivitySearch] = useState("");
  const [activityRole, setActivityRole] = useState("all");
  const [activityStatus, setActivityStatus] =
    useState<UserActivityStatusFilter>("all");
  const [userRoleOptions, setUserRoleOptions] = useState<
    { value: string; label: string }[]
  >([]);

  useEffect(() => {
    setRange(getPresetRange("30d"));
  }, []);

  useEffect(() => {
    const timer = setTimeout(
      () => setChangeSearch(changeSearchInput.trim()),
      350
    );
    return () => clearTimeout(timer);
  }, [changeSearchInput]);

  useEffect(() => {
    const timer = setTimeout(
      () => setChangeActor(changeActorInput.trim()),
      350
    );
    return () => clearTimeout(timer);
  }, [changeActorInput]);

  useEffect(() => {
    const timer = setTimeout(
      () => setActivitySearch(activitySearchInput.trim()),
      350
    );
    return () => clearTimeout(timer);
  }, [activitySearchInput]);

  useEffect(() => {
    if (tab !== "user-activity") return;
    let cancelled = false;
    fetchReportJson<Partial<UserActivityResponse>>(
      "/api/reports/users/activity"
    )
      .then((json) => {
        if (cancelled || !Array.isArray(json.roles)) return;
        setUserRoleOptions(json.roles);
      })
      .catch(() => {
        // Role options fall back to "All roles" if metadata fails.
      });
    return () => {
      cancelled = true;
    };
  }, [tab]);

  function handlePresetChange(nextPreset: RangePreset) {
    setRange(getPresetRange(nextPreset));
    setPreset(nextPreset);
  }

  function handleRangeChange(nextRange: { from: string; to: string }) {
    setRange(nextRange);
    setPreset("custom");
  }

  function resetFilters() {
    setRange(getPresetRange("30d"));
    setPreset("30d");
    setGroupBy("driver");
    setInterval("auto");
    setChangeSearchInput("");
    setChangeSearch("");
    setChangeActorInput("");
    setChangeActor("");
    setChangeField("all");
    setChangeCategory("all");
    setActivitySearchInput("");
    setActivitySearch("");
    setActivityRole("all");
    setActivityStatus("all");
  }

  async function handleExport() {
    if (!range || exporting) return;
    setExporting(true);
    setExportError(null);

    try {
      let exportUrl: string;

      if (tab === "user-activity") {
        const params = new URLSearchParams();
        if (activitySearch) params.set("search", activitySearch);
        if (activityRole !== "all") params.set("role", activityRole);
        if (activityStatus !== "all") params.set("status", activityStatus);
        const query = params.toString();
        exportUrl = `/api/users/export${query ? `?${query}` : ""}`;
      } else {
        const params = new URLSearchParams({
          report: tab,
          from: range.from,
          to: range.to,
        });
        if (tab === "activity" || tab === "summary") {
          params.set("groupBy", groupBy);
        }
        if (tab === "changes") {
          params.set("category", changeCategory);
          if (changeActor) params.set("actor", changeActor);
          if (changeField !== "all") params.set("field", changeField);
          if (changeSearch) params.set("search", changeSearch);
        }
        exportUrl = `/api/reports/trips/export?${params.toString()}`;
      }

      const response = await fetch(exportUrl, { cache: "no-store" });

      if (!response.ok) {
        const json = await response.json().catch(() => ({}));
        throw new Error(
          (json as { error?: string })?.error ||
            `Export failed (${response.status})`
        );
      }

      const blob = await response.blob();
      const disposition = response.headers.get("content-disposition") || "";
      const match = disposition.match(/filename="?([^"]+)"?/i);
      const filename =
        match?.[1] ||
        (tab === "user-activity"
          ? `maysene-users-${range.to}.xlsx`
          : `loads-${tab}-${range.from}_${range.to}.xlsx`);

      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (error) {
      setExportError(
        error instanceof Error ? error.message : "Failed to export report"
      );
    } finally {
      setExporting(false);
    }
  }

  const isChangeTab = tab === "changes";
  const isUserActivityTab = tab === "user-activity";

  let activeFilterCount = 0;
  if (isUserActivityTab) {
    if (activitySearch) activeFilterCount += 1;
    if (activityRole !== "all") activeFilterCount += 1;
    if (activityStatus !== "all") activeFilterCount += 1;
  } else {
    if (preset !== "30d") activeFilterCount += 1;
    if ((tab === "activity" || tab === "summary") && groupBy !== "driver") {
      activeFilterCount += 1;
    }
    if (
      (tab === "overview" || tab === "turnaround" || isChangeTab) &&
      interval !== "auto"
    ) {
      activeFilterCount += 1;
    }
    if (isChangeTab) {
      if (changeCategory !== "all") activeFilterCount += 1;
      if (changeSearch) activeFilterCount += 1;
      if (changeActor) activeFilterCount += 1;
      if (changeField !== "all") activeFilterCount += 1;
    }
  }

  const showGroupBy = tab === "activity" || tab === "summary";
  const showInterval =
    tab === "overview" || tab === "turnaround" || isChangeTab;
  const fieldFilter = changeField === "all" ? "" : changeField;

  return (
    <ReportingShell>
      {!range ? (
        <>
          <div className="space-y-2">
            <Skeleton className="h-7 w-36 rounded-[4px]" />
            <Skeleton className="h-4 w-72 rounded-[4px]" />
            <Skeleton className="h-9 w-[420px] rounded-[4px]" />
          </div>
          <Skeleton className="h-[78px] w-full rounded-[4px]" />
          <ReportLoadingState />
        </>
      ) : (
        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as ReportTab)}
          className="flex flex-col gap-4"
        >
          <ReportTopRail
            title="Reports"
            description="Load volumes, turnaround performance, driver/fleet/customer activity, load plan summary, audit changes and user activity."
            actions={
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 px-2.5 text-xs"
                  onClick={() => {
                    clearReportCache();
                    setRefreshKey((value) => value + 1);
                  }}
                  title="Refresh"
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  Refresh
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-8 px-3 text-xs"
                  onClick={handleExport}
                  disabled={exporting}
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  {exporting ? "Exporting…" : "Export Excel"}
                </Button>
              </>
            }
          >
            <TabsList className="h-9 w-fit bg-muted p-1">
              <TabsTrigger value="overview" className="text-xs">
                Load Overview
              </TabsTrigger>
              <TabsTrigger value="turnaround" className="text-xs">
                Turnaround &amp; Delays
              </TabsTrigger>
              <TabsTrigger value="activity" className="text-xs">
                Activity by Driver, Fleet &amp; Customer
              </TabsTrigger>
              <TabsTrigger value="summary" className="text-xs">
                Load Plan Summary
              </TabsTrigger>
              <TabsTrigger value="changes" className="text-xs">
                Load Changes
              </TabsTrigger>
              <TabsTrigger value="user-activity" className="text-xs">
                User Activity
              </TabsTrigger>
            </TabsList>
          </ReportTopRail>

          <SecondaryFilterRail
            from={range.from}
            to={range.to}
            preset={preset}
            onPresetChange={handlePresetChange}
            onRangeChange={handleRangeChange}
            activeFilterCount={activeFilterCount}
            onReset={resetFilters}
            hideDateRange={isUserActivityTab}
            groupBy={showGroupBy ? groupBy : undefined}
            onGroupByChange={showGroupBy ? setGroupBy : undefined}
            interval={showInterval ? interval : undefined}
            onIntervalChange={showInterval ? setInterval : undefined}
            note={
              isChangeTab
                ? "Applies to all KPIs, charts and tables · Africa/Johannesburg · filtered on the change date from the audit trail"
                : isUserActivityTab
                  ? "Applies to all KPIs, charts and tables · Last login times are shown in Africa/Johannesburg · Active = signed in 1–7 days ago"
                  : undefined
            }
            extraFilters={
              isUserActivityTab ? (
                <>
                  <div className="flex flex-col gap-1">
                    <span className={FILTER_LABEL_CLASS}>Search</span>
                    <Input
                      value={activitySearchInput}
                      onChange={(event) =>
                        setActivitySearchInput(event.target.value)
                      }
                      placeholder="Email, role or company"
                      className="h-8 w-[190px] text-xs"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className={FILTER_LABEL_CLASS}>Role</span>
                    <Select
                      value={activityRole}
                      onValueChange={setActivityRole}
                    >
                      <SelectTrigger className="h-8 w-[150px] text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All roles</SelectItem>
                        {userRoleOptions.map((role) => (
                          <SelectItem key={role.value} value={role.value}>
                            {role.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className={FILTER_LABEL_CLASS}>Last login</span>
                    <Select
                      value={activityStatus}
                      onValueChange={(value) =>
                        setActivityStatus(value as UserActivityStatusFilter)
                      }
                    >
                      <SelectTrigger className="h-8 w-[164px] text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {USER_ACTIVITY_STATUS_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </>
              ) : isChangeTab ? (
                <>
                  <div className="flex flex-col gap-1">
                    <span className={FILTER_LABEL_CLASS}>Change type</span>
                    <Select
                      value={changeCategory}
                      onValueChange={(value) =>
                        setChangeCategory(value as "all" | LoadChangeCategory)
                      }
                    >
                      <SelectTrigger className="h-8 w-[140px] text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All changes</SelectItem>
                        {LOAD_CHANGE_CATEGORIES.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className={FILTER_LABEL_CLASS}>Load</span>
                    <Input
                      value={changeSearchInput}
                      onChange={(event) =>
                        setChangeSearchInput(event.target.value)
                      }
                      placeholder="Load nr / origin / destination"
                      className="h-8 w-[190px] text-xs"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className={FILTER_LABEL_CLASS}>Changed by</span>
                    <Input
                      value={changeActorInput}
                      onChange={(event) =>
                        setChangeActorInput(event.target.value)
                      }
                      placeholder="Name or email"
                      className="h-8 w-[150px] text-xs"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className={FILTER_LABEL_CLASS}>Field</span>
                    <Select
                      value={changeField}
                      onValueChange={setChangeField}
                    >
                      <SelectTrigger className="h-8 w-[168px] text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All fields</SelectItem>
                        {TRIP_CHANGE_FIELDS.map((field) => (
                          <SelectItem key={field.key} value={field.key}>
                            {field.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </>
              ) : undefined
            }
          />

          {exportError && (
            <div className="flex items-start gap-2 rounded-[4px] border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{exportError}</span>
            </div>
          )}

          <TabsContent value="overview" className="mt-0">
            <LoadOverviewReport
              from={range.from}
              to={range.to}
              refreshKey={refreshKey}
              interval={interval}
            />
          </TabsContent>

          <TabsContent value="turnaround" className="mt-0">
            <TurnaroundReport
              from={range.from}
              to={range.to}
              refreshKey={refreshKey}
              interval={interval}
            />
          </TabsContent>

          <TabsContent value="activity" className="mt-0">
            <ActivityReport
              from={range.from}
              to={range.to}
              refreshKey={refreshKey}
              groupBy={groupBy}
            />
          </TabsContent>

          <TabsContent value="summary" className="mt-0">
            <LoadPlanSummaryReport
              from={range.from}
              to={range.to}
              refreshKey={refreshKey}
              groupBy={groupBy}
            />
          </TabsContent>

          <TabsContent value="changes" className="mt-0">
            <LoadChangeReport
              category={changeCategory === "all" ? null : changeCategory}
              from={range.from}
              to={range.to}
              refreshKey={refreshKey}
              interval={interval}
              actorSearch={changeActor}
              field={fieldFilter}
              search={changeSearch}
            />
          </TabsContent>

          <TabsContent value="user-activity" className="mt-0">
            <UserActivityReport
              refreshKey={refreshKey}
              search={activitySearch}
              role={activityRole}
              status={activityStatus}
            />
          </TabsContent>
        </Tabs>
      )}
    </ReportingShell>
  );
}
