import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function ReportTableCard({
  title,
  description,
  footer,
  children,
  className,
  bodyClassName,
}: {
  title: string;
  description?: string;
  footer?: ReactNode;
  children: ReactNode;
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
      <header className="border-b border-border/70 px-4 py-2.5">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {description && (
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {description}
          </p>
        )}
      </header>
      <div className={cn("min-h-0 flex-1 overflow-x-auto", bodyClassName)}>
        {children}
      </div>
      {footer && (
        <div className="border-t border-border/70 px-4 py-2 text-[11px] text-muted-foreground">
          {footer}
        </div>
      )}
    </section>
  );
}
