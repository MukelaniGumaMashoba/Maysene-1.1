import type { ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import type { ChartCsvConfig } from "@/lib/reporting/csv";
import { cn } from "@/lib/utils";
import { ChartDownloadButton } from "./ChartExportDialog";
import { ChartEmptyState } from "./ReportStates";

export function ReportChartCard({
  title,
  description,
  periodLabel,
  footer,
  children,
  csv,
  loading,
  error,
  empty,
  emptyMessage,
  className,
  bodyClassName,
}: {
  title: string;
  description?: string;
  periodLabel?: string;
  footer?: ReactNode;
  children: ReactNode;
  csv?: ChartCsvConfig;
  loading?: boolean;
  error?: string | null;
  empty?: boolean;
  emptyMessage?: string;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section
      className={cn(
        "flex h-full flex-col rounded-[4px] border border-border bg-card shadow-sm",
        className
      )}
    >
      <header className="flex items-start justify-between gap-2 border-b border-border/70 px-4 py-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-sm font-semibold text-foreground">
              {title}
            </h3>
            {periodLabel && (
              <span className="rounded-[3px] border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {periodLabel}
              </span>
            )}
          </div>
          {description && (
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {description}
            </p>
          )}
        </div>
        {csv && <ChartDownloadButton config={csv} />}
      </header>

      <div className={cn("min-h-0 flex-1 px-4 py-3", bodyClassName)}>
        {loading ? (
          <Skeleton className="h-[220px] w-full rounded-[4px]" />
        ) : error ? (
          <div className="flex h-full min-h-[160px] flex-col items-center justify-center gap-1.5 text-center">
            <AlertCircle className="h-5 w-5 text-destructive" />
            <div className="text-xs text-muted-foreground">{error}</div>
          </div>
        ) : empty ? (
          <ChartEmptyState message={emptyMessage} />
        ) : (
          children
        )}
      </div>

      {footer && (
        <div className="border-t border-border/70 px-4 py-2 text-[11px] text-muted-foreground">
          {footer}
        </div>
      )}
    </section>
  );
}
