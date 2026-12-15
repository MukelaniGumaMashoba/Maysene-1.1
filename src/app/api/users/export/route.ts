import { NextRequest, NextResponse } from "next/server";
import { requireReportUser } from "@/lib/reports/auth";
import { todaySAST } from "@/lib/reports/dates";
import { workbookToBuffer, xlsxResponse } from "@/lib/reports/excel";
import { parseUserActivityStatus } from "@/lib/users/user-activity";
import { buildUserActivitySheets } from "@/lib/users/user-activity-export";
import { getUserActivityRows } from "@/lib/users/user-activity-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireReportUser();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const params = request.nextUrl.searchParams;
  const search = params.get("search")?.trim() || null;
  const role = params.get("role")?.trim() || null;
  const status = parseUserActivityStatus(params.get("status"));
  if (!status) {
    return NextResponse.json(
      { error: "Invalid status filter" },
      { status: 400 }
    );
  }

  try {
    const rows = await getUserActivityRows();
    const today = todaySAST();
    const sheets = buildUserActivitySheets(rows, {
      search,
      role,
      status,
      today,
      generatedAt: new Date(),
    });

    const buffer = await workbookToBuffer(sheets);
    return xlsxResponse(buffer, `maysene-users-${today}.xlsx`);
  } catch (error) {
    console.error("users export error:", error);
    return NextResponse.json(
      { error: "Failed to export users" },
      { status: 500 }
    );
  }
}
