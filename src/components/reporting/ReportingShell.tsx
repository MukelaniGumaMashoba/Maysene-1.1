import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function ReportingShell({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-[1680px] flex-col gap-4",
        className
      )}
    >
      {children}
    </div>
  );
}
