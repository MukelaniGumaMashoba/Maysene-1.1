import { NextRequest, NextResponse } from "next/server";
import { createReportServiceClient, requireReportUser } from "@/lib/reports/auth";
import { parseGroupBy, parseRange } from "@/lib/reports/params";
import { getReportDashboardRows } from "@/lib/reports/queries";
import { aggregateByKey, aggregateMetrics } from "@/lib/reports/types";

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

  const groupBy = parseGroupBy(params.get("groupBy"));

  try {
    const supabase = createReportServiceClient();
    const grouped = await getReportDashboardRows(
      supabase,
      range.from,
      range.to,
      ["total", groupBy]
    );
    const totalRows = grouped.total;
    const rows = grouped[groupBy];

    return NextResponse.json({
      from: range.from,
      to: range.to,
      groupBy,
      totals: aggregateMetrics(totalRows),
      groups: aggregateByKey(rows),
    });
  } catch (error) {
    console.error("reports activity error:", error);
    return NextResponse.json(
      { error: "Failed to load activity report" },
      { status: 500 }
    );
  }
}
