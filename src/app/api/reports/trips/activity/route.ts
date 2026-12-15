import { NextRequest, NextResponse } from "next/server";
import { createReportServiceClient, requireReportUser } from "@/lib/reports/auth";
import { parseGroupBy, parseRange } from "@/lib/reports/params";
import { enrichBaseRowsActualKm } from "@/lib/reports/actual-km";
import {
  getBaseRows,
  getReportDashboardRows,
  groupBaseRows,
} from "@/lib/reports/queries";
import {
  aggregateByKey,
  aggregateMetrics,
  metricsFromBaseRows,
} from "@/lib/reports/types";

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
    const [grouped, baseRows] = await Promise.all([
      getReportDashboardRows(supabase, range.from, range.to, [
        "total",
        groupBy,
      ]),
      getBaseRows(supabase, range.from, range.to).then((rows) =>
        enrichBaseRowsActualKm(rows, range.from, range.to, {
          deadlineMs: 12000,
        })
      ),
    ]);
    const totalRows = grouped.total;
    const rows = grouped[groupBy];

    const totals = aggregateMetrics(totalRows);
    totals.actualKm = metricsFromBaseRows(baseRows).actualKm;

    const groups = aggregateByKey(rows);
    const actualGroups = new Map(
      groupBaseRows(baseRows, groupBy).map((group) => [
        group.key,
        group.metrics.actualKm,
      ])
    );
    for (const group of groups) {
      const actual = actualGroups.get(group.key);
      if (actual !== undefined) group.metrics.actualKm = actual;
    }

    return NextResponse.json({
      from: range.from,
      to: range.to,
      groupBy,
      totals,
      groups,
    });
  } catch (error) {
    console.error("reports activity error:", error);
    return NextResponse.json(
      { error: "Failed to load activity report" },
      { status: 500 }
    );
  }
}
