import { NextResponse } from "next/server";
import { requireReportUser } from "@/lib/reports/auth";
import { todaySAST } from "@/lib/reports/dates";
import {
  getUserActivityRoles,
  summarizeUserActivity,
  type UserActivityResponse,
} from "@/lib/users/user-activity";
import { getUserActivityRows } from "@/lib/users/user-activity-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireReportUser();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const users = await getUserActivityRows();
    const today = todaySAST();
    const response: UserActivityResponse = {
      today,
      generatedAt: new Date().toISOString(),
      roles: getUserActivityRoles(users),
      summary: summarizeUserActivity(users, today),
      users,
    };
    return NextResponse.json(response);
  } catch (error) {
    console.error("reports user activity error:", error);
    return NextResponse.json(
      { error: "Failed to load user activity" },
      { status: 500 }
    );
  }
}
