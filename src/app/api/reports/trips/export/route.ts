import { NextRequest, NextResponse } from "next/server";
import type { Sheet } from "write-excel-file/node";
import { createReportServiceClient, requireReportUser } from "@/lib/reports/auth";
import { workbookToBuffer, xlsxResponse } from "@/lib/reports/excel";
import {
  buildActivitySheets,
  buildAllGroupSheets,
  buildExactTripSummarySheet,
  buildOverviewSheets,
  buildTurnaroundSheets,
} from "@/lib/reports/export-builders";
import { enrichBaseRowsActualKm } from "@/lib/reports/actual-km";
import { buildLoadChangeSheets } from "@/lib/reports/load-change-export";
import type {
  LoadChangeCategory,
  LoadChangeResponse,
} from "@/lib/reports/trip-changes";
import {
  parseGroupBy,
  parseRange,
  parseReportKind,
} from "@/lib/reports/params";
import {
  buildExactSummaryRows,
  getAllTripsForExport,
  getBaseRows,
} from "@/lib/reports/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireReportUser();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const params = request.nextUrl.searchParams;
  const range = parseRange(params);
  if (!range.ok) {
    return NextResponse.json({ error: range.error }, { status: 400 });
  }

  const report = parseReportKind(params.get("report"));
  if (!report) {
    return NextResponse.json({ error: "Invalid report" }, { status: 400 });
  }

  const groupBy = parseGroupBy(params.get("groupBy"));

  try {
    const supabase = createReportServiceClient();
    let sheets: Sheet<any>[] = [];

    if (
      report === "changes" ||
      report === "cancellations" ||
      report === "reassignments" ||
      report === "amendments"
    ) {
      const rawCategory = params.get("category");
      let category: LoadChangeCategory | null = null;

      if (report === "changes") {
        if (rawCategory && rawCategory !== "all") {
          if (
            rawCategory !== "cancellations" &&
            rawCategory !== "reassignments" &&
            rawCategory !== "amendments"
          ) {
            return NextResponse.json(
              { error: "Invalid category" },
              { status: 400 }
            );
          }
          category = rawCategory;
        }
      } else {
        category = report;
      }

      const actor = params.get("actor")?.trim() || null;
      const field = params.get("field")?.trim() || null;
      const search = params.get("search")?.trim() || null;

      const { data, error } = await supabase.rpc("report_trip_changes", {
        p_from: range.from,
        p_to: range.to,
        p_category: category,
        p_actor_search: actor,
        p_field: field,
        p_search: search,
        p_limit: 500,
        p_offset: 0,
        p_all: true,
      });

      if (error) throw new Error(error.message);
      const payload = Array.isArray(data) ? data[0] : data;
      sheets = buildLoadChangeSheets(payload as LoadChangeResponse, {
        actor,
        field,
        search,
      });
    } else if (report === "overview") {
      const rows = await getBaseRows(supabase, range.from, range.to);
      const enriched = await enrichBaseRowsActualKm(
        rows,
        range.from,
        range.to,
        { deadlineMs: 30000 }
      );
      sheets = buildOverviewSheets(enriched);
    } else if (report === "turnaround") {
      const rows = await getBaseRows(supabase, range.from, range.to);
      sheets = buildTurnaroundSheets(rows);
    } else {
      const [rows, trips] = await Promise.all([
        getBaseRows(supabase, range.from, range.to).then((baseRows) =>
          enrichBaseRowsActualKm(baseRows, range.from, range.to, {
            deadlineMs: 30000,
          })
        ),
        getAllTripsForExport(supabase, range.from, range.to),
      ]);
      const baseSheets =
        report === "activity"
          ? buildActivitySheets(rows, groupBy)
          : buildAllGroupSheets(rows);
      const exactRows = await buildExactSummaryRows(trips);
      sheets = [...baseSheets, buildExactTripSummarySheet(exactRows)];
    }

    const buffer = await workbookToBuffer(sheets);
    const filename = `loads-${report}-${range.from}_${range.to}.xlsx`;
    return xlsxResponse(buffer, filename);
  } catch (error) {
    console.error("reports export error:", error);
    return NextResponse.json(
      { error: "Failed to export report" },
      { status: 500 }
    );
  }
}
