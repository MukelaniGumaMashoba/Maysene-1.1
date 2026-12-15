"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { downloadCsv, type ChartCsvConfig } from "@/lib/reporting/csv";

export function ChartDownloadButton({ config }: { config: ChartCsvConfig }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7 shrink-0"
        onClick={() => setOpen(true)}
        title="Download chart data"
        aria-label={`Download ${config.title ?? "chart"} data as CSV`}
      >
        <Download className="h-3.5 w-3.5" />
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="rounded-[4px] sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">Download chart data</DialogTitle>
            <DialogDescription className="text-xs">
              Export{" "}
              <span className="font-medium text-foreground">
                {config.title ?? "this chart"}
              </span>{" "}
              as CSV. Includes every series, zero-value periods and the current
              filter scope.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" size="sm">
                Cancel
              </Button>
            </DialogClose>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                downloadCsv(config);
                setOpen(false);
              }}
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              Download CSV
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
