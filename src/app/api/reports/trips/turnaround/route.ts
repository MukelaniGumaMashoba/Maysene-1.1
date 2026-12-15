import { NextRequest, NextResponse } from "next/server";
import { createReportServiceClient, requireReportUser } from "@/lib/reports/auth";
import { parseRange } from "@/lib/reports/params";
import { getReportDashboardRows } from "@/lib/reports/queries";
import {
  aggregateByKey,
  aggregateMetrics,
  aggregateMonthly,
} from "@/lib/reports/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireReportUser();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const range = parseRange(request.nextUrl.searchParams);
  if (!range.ok) {
    return NextResponse.json({ error: range.error }, { status: 400 });
  }

  try {
    const supabase = createReportServiceClient();
    const grouped = await getReportDashboardRows(
      supabase,
      range.from,
      range.to,
      ["total", "status"]
    );
    const rows = grouped.total;
    const statusRows = grouped.status;

    const totals = aggregateMetrics(rows);
    const monthly = aggregateMonthly(rows);
    const daily = rows
      .map((row) => ({ date: row.date, metrics: row.metrics }))
      .sort((a, b) => a.date.localeCompare(b.date));

    const statusBreakdown = aggregateByKey(statusRows).map((group) => ({
      key: group.key,
      count: group.metrics.issued,
    }));

    return NextResponse.json({
      from: range.from,
      to: range.to,
      totals,
      monthly,
      daily,
      statusBreakdown,
    });
  } catch (error) {
    console.error("reports turnaround error:", error);
    return NextResponse.json(
      { error: "Failed to load turnaround report" },
      { status: 500 }
    );
  }
}
