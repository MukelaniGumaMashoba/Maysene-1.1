"use client";

import { useId, type ComponentProps } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  Pie,
  PieChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { formatNumber } from "@/lib/reports/dates";
import { CHART_ANIMATION_MS, REPORT_COLORS } from "@/lib/reporting/theme";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";

export type ChartRow = Record<string, string | number | null | undefined>;

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
}

export interface TrendSeries extends ChartSeries {
  type?: "area" | "line";
}

export interface DonutDatum {
  name: string;
  value: number;
  fill: string;
}

const AXIS_TICK = { fontSize: 11, fill: REPORT_COLORS.axis };
const GRID_STROKE = REPORT_COLORS.grid;

function ReportLegendContent(
  props: Partial<ComponentProps<typeof ChartLegendContent>>
) {
  return (
    <ChartLegendContent
      payload={props.payload ?? []}
      verticalAlign={props.verticalAlign ?? "bottom"}
      {...props}
    />
  );
}

function buildConfig(series: ChartSeries[]) {
  return Object.fromEntries(
    series.map((item) => [
      item.key,
      { label: item.label, color: item.color },
    ])
  );
}

function truncateLabel(value: unknown, max = 22): string {
  const text = String(value ?? "");
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function ReportTrendChart({
  data,
  xKey,
  series,
  height = 360,
  yTickFormatter,
  showLegend = true,
}: {
  data: ChartRow[];
  xKey: string;
  series: TrendSeries[];
  height?: number;
  yTickFormatter?: (value: number) => string;
  showLegend?: boolean;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const gradientId = useId().replace(/:/g, "");
  const config = buildConfig(series);

  return (
    <ChartContainer
      config={config}
      className="aspect-auto w-full"
      style={{ height }}
    >
      <ComposedChart
        data={data}
        margin={{ top: 8, right: 8, left: -10, bottom: 0 }}
      >
        <defs>
          {series
            .filter((item) => (item.type ?? "line") === "area")
            .map((item) => (
              <linearGradient
                key={item.key}
                id={`${gradientId}-${item.key}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop
                  offset="0%"
                  stopColor={item.color}
                  stopOpacity={0.26}
                />
                <stop
                  offset="100%"
                  stopColor={item.color}
                  stopOpacity={0.02}
                />
              </linearGradient>
            ))}
        </defs>

        <CartesianGrid
          vertical={false}
          stroke={GRID_STROKE}
          strokeDasharray="3 3"
        />
        <XAxis
          dataKey={xKey}
          tickLine={false}
          axisLine={false}
          tick={AXIS_TICK}
          minTickGap={24}
        />
        <YAxis
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          tick={AXIS_TICK}
          tickFormatter={yTickFormatter}
          width={42}
        />
        <Tooltip content={<ChartTooltipContent />} />
        {showLegend && <ChartLegend content={<ReportLegendContent />} />}

        {series.map((item) =>
          (item.type ?? "line") === "area" ? (
            <Area
              key={item.key}
              type="monotone"
              dataKey={item.key}
              name={item.key}
              stroke={item.color}
              strokeWidth={2}
              fill={`url(#${gradientId}-${item.key})`}
              isAnimationActive={!reducedMotion}
              animationDuration={CHART_ANIMATION_MS}
            />
          ) : (
            <Line
              key={item.key}
              type="monotone"
              dataKey={item.key}
              name={item.key}
              stroke={item.color}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
              isAnimationActive={!reducedMotion}
              animationDuration={CHART_ANIMATION_MS}
            />
          )
        )}
      </ComposedChart>
    </ChartContainer>
  );
}

export function ReportLineChart({
  data,
  xKey,
  series,
  height = 320,
  yTickFormatter,
}: {
  data: ChartRow[];
  xKey: string;
  series: ChartSeries[];
  height?: number;
  yTickFormatter?: (value: number) => string;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const config = buildConfig(series);

  return (
    <ChartContainer
      config={config}
      className="aspect-auto w-full"
      style={{ height }}
    >
      <LineChart
        data={data}
        margin={{ top: 8, right: 8, left: -10, bottom: 0 }}
      >
        <CartesianGrid
          vertical={false}
          stroke={GRID_STROKE}
          strokeDasharray="3 3"
        />
        <XAxis
          dataKey={xKey}
          tickLine={false}
          axisLine={false}
          tick={AXIS_TICK}
          minTickGap={24}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={AXIS_TICK}
          tickFormatter={yTickFormatter}
          width={42}
        />
        <Tooltip content={<ChartTooltipContent />} />
        <ChartLegend content={<ReportLegendContent />} />

        {series.map((item) => (
          <Line
            key={item.key}
            type="monotone"
            dataKey={item.key}
            name={item.key}
            stroke={item.color}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4 }}
            connectNulls={false}
            isAnimationActive={!reducedMotion}
            animationDuration={CHART_ANIMATION_MS}
          />
        ))}
      </LineChart>
    </ChartContainer>
  );
}

export function ReportHorizontalBarChart({
  data,
  nameKey,
  valueKey,
  label,
  color = REPORT_COLORS.blue,
  height = 280,
  yWidth = 148,
}: {
  data: ChartRow[];
  nameKey: string;
  valueKey: string;
  label: string;
  color?: string;
  height?: number;
  yWidth?: number;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const config = {
    [valueKey]: { label, color },
  };

  return (
    <ChartContainer
      config={config}
      className="aspect-auto w-full"
      style={{ height }}
    >
      <BarChart
        data={data}
        layout="vertical"
        margin={{ top: 4, right: 16, left: 4, bottom: 0 }}
        barCategoryGap={6}
      >
        <CartesianGrid
          horizontal={false}
          stroke={GRID_STROKE}
          strokeDasharray="3 3"
        />
        <XAxis
          type="number"
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          tick={AXIS_TICK}
        />
        <YAxis
          type="category"
          dataKey={nameKey}
          width={yWidth}
          tickLine={false}
          axisLine={false}
          tick={AXIS_TICK}
          tickFormatter={(value) => truncateLabel(value)}
        />
        <Tooltip
          content={<ChartTooltipContent hideLabel />}
          cursor={{ fill: "rgba(148, 163, 184, 0.08)" }}
        />
        <Bar
          dataKey={valueKey}
          name={label}
          fill={color}
          radius={[0, 4, 4, 0]}
          isAnimationActive={!reducedMotion}
          animationDuration={CHART_ANIMATION_MS}
        />
      </BarChart>
    </ChartContainer>
  );
}

export function ReportStackedBarChart({
  data,
  xKey,
  series,
  height = 280,
}: {
  data: ChartRow[];
  xKey: string;
  series: ChartSeries[];
  height?: number;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const config = buildConfig(series);

  return (
    <ChartContainer
      config={config}
      className="aspect-auto w-full"
      style={{ height }}
    >
      <BarChart
        data={data}
        margin={{ top: 8, right: 8, left: -10, bottom: 0 }}
        barCategoryGap={6}
      >
        <CartesianGrid
          vertical={false}
          stroke={GRID_STROKE}
          strokeDasharray="3 3"
        />
        <XAxis
          dataKey={xKey}
          tickLine={false}
          axisLine={false}
          tick={AXIS_TICK}
          minTickGap={24}
        />
        <YAxis
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          tick={AXIS_TICK}
          width={42}
        />
        <Tooltip content={<ChartTooltipContent />} />
        <ChartLegend content={<ReportLegendContent />} />

        {series.map((item, index) => (
          <Bar
            key={item.key}
            dataKey={item.key}
            name={item.key}
            stackId="a"
            fill={item.color}
            radius={
              index === series.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]
            }
            isAnimationActive={!reducedMotion}
            animationDuration={CHART_ANIMATION_MS}
          />
        ))}
      </BarChart>
    </ChartContainer>
  );
}

export function ReportStackedHorizontalBarChart({
  data,
  nameKey,
  series,
  height = 280,
  yWidth = 148,
}: {
  data: ChartRow[];
  nameKey: string;
  series: ChartSeries[];
  height?: number;
  yWidth?: number;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const config = buildConfig(series);

  return (
    <ChartContainer
      config={config}
      className="aspect-auto w-full"
      style={{ height }}
    >
      <BarChart
        data={data}
        layout="vertical"
        margin={{ top: 4, right: 16, left: 4, bottom: 0 }}
        barCategoryGap={6}
      >
        <CartesianGrid
          horizontal={false}
          stroke={GRID_STROKE}
          strokeDasharray="3 3"
        />
        <XAxis
          type="number"
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          tick={AXIS_TICK}
        />
        <YAxis
          type="category"
          dataKey={nameKey}
          width={yWidth}
          tickLine={false}
          axisLine={false}
          tick={AXIS_TICK}
          tickFormatter={(value) => truncateLabel(value)}
        />
        <Tooltip
          content={<ChartTooltipContent />}
          cursor={{ fill: "rgba(148, 163, 184, 0.08)" }}
        />
        <ChartLegend content={<ReportLegendContent />} />

        {series.map((item, index) => (
          <Bar
            key={item.key}
            dataKey={item.key}
            name={item.key}
            stackId="a"
            fill={item.color}
            radius={
              index === series.length - 1 ? [0, 4, 4, 0] : [0, 0, 0, 0]
            }
            isAnimationActive={!reducedMotion}
            animationDuration={CHART_ANIMATION_MS}
          />
        ))}
      </BarChart>
    </ChartContainer>
  );
}

function DonutTooltip({
  active,
  payload,
  total,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; payload?: DonutDatum }>;
  total: number;
}) {
  if (!active || !payload?.length) return null;
  const item = payload[0];
  const value = Number(item.value ?? 0);
  const share = total > 0 ? (value / total) * 100 : 0;
  const fill = item.payload?.fill ?? REPORT_COLORS.blue;

  return (
    <div className="rounded-[4px] border border-border bg-card px-2.5 py-1.5 text-xs shadow-sm">
      <div className="font-medium text-foreground">{item.name}</div>
      <div className="mt-0.5 flex items-center gap-1.5 text-muted-foreground">
        <span
          className="h-2 w-2 rounded-[2px]"
          style={{ backgroundColor: fill }}
        />
        <span className="tabular-nums">
          {formatNumber(value)}
          {total > 0 ? ` · ${share.toFixed(1)}%` : ""}
        </span>
      </div>
    </div>
  );
}

export function ReportDonutChart({
  data,
  height = 260,
  centerLabel = "Total",
  centerValue,
}: {
  data: DonutDatum[];
  height?: number;
  centerLabel?: string;
  centerValue?: string;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const total = data.reduce((sum, item) => sum + item.value, 0);
  const config = Object.fromEntries(
    data.map((item) => [
      item.name,
      { label: item.name, color: item.fill },
    ])
  );

  return (
    <div className="flex w-full flex-col" style={{ height }}>
      <div className="relative min-h-0 flex-1">
        <ChartContainer
          config={config}
          className="aspect-auto h-full w-full"
        >
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius="58%"
              outerRadius="84%"
              paddingAngle={2}
              stroke="#ffffff"
              strokeWidth={2}
              isAnimationActive={!reducedMotion}
              animationDuration={CHART_ANIMATION_MS}
            >
              {data.map((item) => (
                <Cell key={item.name} fill={item.fill} />
              ))}
            </Pie>
            <Tooltip content={<DonutTooltip total={total} />} />
          </PieChart>
        </ChartContainer>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xl font-semibold tabular-nums text-foreground">
            {centerValue ?? formatNumber(total)}
          </span>
          <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
            {centerLabel}
          </span>
        </div>
      </div>

      <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
        {data.map((item) => (
          <div key={item.name} className="flex min-w-0 items-center gap-1.5">
            <span
              className="h-2 w-2 shrink-0 rounded-[2px]"
              style={{ backgroundColor: item.fill }}
            />
            <span className="truncate text-muted-foreground">
              {item.name}
            </span>
            <span className="ml-auto shrink-0 font-medium tabular-nums text-foreground">
              {formatNumber(item.value)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
