import {
  AlertCircle,
  Inbox,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export function ReportLoadingState() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-12">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton
            key={index}
            className="h-[92px] rounded-[4px] md:col-span-3"
          />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
        <Skeleton className="h-[360px] rounded-[4px] md:col-span-12" />
        <Skeleton className="h-[280px] rounded-[4px] md:col-span-6" />
        <Skeleton className="h-[280px] rounded-[4px] md:col-span-6" />
      </div>
    </div>
  );
}

export function ReportErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-[4px] border border-border bg-card px-4 py-10 text-center shadow-sm">
      <AlertCircle className="h-5 w-5 text-destructive" />
      <div className="text-sm font-medium text-foreground">
        Could not load this report
      </div>
      <div className="max-w-md text-xs text-muted-foreground">{message}</div>
      {onRetry && (
        <Button variant="outline" size="sm" className="mt-1" onClick={onRetry}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          Try again
        </Button>
      )}
    </div>
  );
}

export function ChartEmptyState({
  message = "No data for the selected filters.",
}: {
  message?: string;
}) {
  return (
    <div className="flex h-full min-h-[160px] flex-col items-center justify-center gap-2 text-center">
      <Inbox className="h-5 w-5 text-muted-foreground" />
      <div className="text-xs text-muted-foreground">{message}</div>
    </div>
  );
}
