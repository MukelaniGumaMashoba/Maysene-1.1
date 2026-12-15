import { NextRequest, NextResponse } from "next/server";
import { createReportServiceClient, requireReportUser } from "@/lib/reports/auth";
import { parseNumber, parseRange } from "@/lib/reports/params";
import { getExactSummaryPage } from "@/lib/reports/queries";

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

  const page = parseNumber(params.get("page"), 0, 0, 100000);
  const pageSize = parseNumber(params.get("pageSize"), 25, 1, 100);

  try {
    const supabase = createReportServiceClient();
    const detail = await getExactSummaryPage(
      supabase,
      range.from,
      range.to,
      page,
      pageSize
    );

    return NextResponse.json({
      from: range.from,
      to: range.to,
      detail: {
        rows: detail.rows,
        page,
        pageSize,
        total: detail.total,
      },
    });
  } catch (error) {
    console.error("reports load plan detail error:", error);
    return NextResponse.json(
      { error: "Failed to load load plan detail" },
      { status: 500 }
    );
  }
}
