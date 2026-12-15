import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function ReportKpiCard({
  label,
  value,
  unit,
  hint,
  accent,
  className,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  hint?: string;
  accent?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-[92px] flex-col justify-between rounded-[4px] border border-border bg-card px-4 py-3 shadow-sm",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </span>
        {accent && (
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: accent }}
          />
        )}
      </div>
      <div className="mt-1.5 flex items-baseline gap-1">
        <span className="text-[22px] font-semibold leading-none tabular-nums text-foreground">
          {value}
        </span>
        {unit && (
          <span className="text-xs font-medium text-muted-foreground">
            {unit}
          </span>
        )}
      </div>
      {hint && (
        <div className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">
          {hint}
        </div>
      )}
    </div>
  );
}
