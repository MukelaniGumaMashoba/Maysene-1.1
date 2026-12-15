"use client";

import type { ReactNode } from "react";
import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  RANGE_PRESETS,
  type RangePreset,
} from "@/lib/reports/dates";
import type { ReportGroupBy } from "@/lib/reports/types";
import type { ReportInterval } from "@/lib/reporting/series";

const GROUP_OPTIONS: { value: ReportGroupBy; label: string }[] = [
  { value: "driver", label: "Driver" },
  { value: "fleet", label: "Fleet (Vehicle)" },
  { value: "customer", label: "Customer" },
];

const INTERVAL_OPTIONS: { value: ReportInterval; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
      {children}
    </span>
  );
}

export function SecondaryFilterRail({
  from,
  to,
  preset,
  onPresetChange,
  onRangeChange,
  groupBy,
  onGroupByChange,
  interval,
  onIntervalChange,
  activeFilterCount,
  onReset,
  extraFilters,
  note,
  hideDateRange,
}: {
  from: string;
  to: string;
  preset: RangePreset | "custom";
  onPresetChange: (preset: RangePreset) => void;
  onRangeChange: (range: { from: string; to: string }) => void;
  groupBy?: ReportGroupBy;
  onGroupByChange?: (value: ReportGroupBy) => void;
  interval?: ReportInterval;
  onIntervalChange?: (value: ReportInterval) => void;
  activeFilterCount: number;
  onReset: () => void;
  extraFilters?: ReactNode;
  note?: string;
  hideDateRange?: boolean;
}) {
  return (
    <div className="rounded-[4px] border border-border bg-card px-3 py-2.5 shadow-sm">
      <div className="flex flex-wrap items-end gap-2.5">
        <div className="mr-1 hidden items-center gap-1.5 self-center text-[11px] font-medium text-muted-foreground sm:flex">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Filters
        </div>

        {!hideDateRange && (
          <>
            <div className="flex flex-col gap-1">
              <FieldLabel>Date range</FieldLabel>
              <Select
                value={preset}
                onValueChange={(value) => {
                  if (value !== "custom") onPresetChange(value as RangePreset);
                }}
              >
                <SelectTrigger className="h-8 w-[138px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RANGE_PRESETS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                  <SelectItem value="custom">Custom</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <FieldLabel>From</FieldLabel>
              <Input
                type="date"
                value={from}
                max={to || undefined}
                onChange={(event) => {
                  const nextFrom = event.target.value;
                  if (!nextFrom) return;
                  onRangeChange({
                    from: nextFrom,
                    to: nextFrom > to ? nextFrom : to,
                  });
                }}
                className="h-8 w-[136px] text-xs"
              />
            </div>

            <div className="flex flex-col gap-1">
              <FieldLabel>To</FieldLabel>
              <Input
                type="date"
                value={to}
                min={from || undefined}
                onChange={(event) => {
                  const nextTo = event.target.value;
                  if (!nextTo) return;
                  onRangeChange({
                    from: nextTo < from ? nextTo : from,
                    to: nextTo,
                  });
                }}
                className="h-8 w-[136px] text-xs"
              />
            </div>
          </>
        )}

        {groupBy && onGroupByChange && (
          <div className="flex flex-col gap-1">
            <FieldLabel>Group by</FieldLabel>
            <Select
              value={groupBy}
              onValueChange={(value) =>
                onGroupByChange(value as ReportGroupBy)
              }
            >
              <SelectTrigger className="h-8 w-[138px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GROUP_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {interval && onIntervalChange && (
          <div className="flex flex-col gap-1">
            <FieldLabel>Grouping</FieldLabel>
            <Select
              value={interval}
              onValueChange={(value) =>
                onIntervalChange(value as ReportInterval)
              }
            >
              <SelectTrigger className="h-8 w-[96px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INTERVAL_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {extraFilters}

        <div className="ml-auto flex items-center gap-2 self-end">
          {activeFilterCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-[3px] border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              {activeFilterCount} active
            </span>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 px-2.5 text-xs"
            onClick={onReset}
            disabled={activeFilterCount === 0}
          >
            <RotateCcw className="mr-1.5 h-3 w-3" />
            Reset
          </Button>
        </div>
      </div>

      <p className="mt-2 text-[10px] text-muted-foreground">
        {note ??
          "Applies to all KPIs, charts and tables · Africa/Johannesburg · filtered on the load's created date"}
      </p>
    </div>
  );
}
