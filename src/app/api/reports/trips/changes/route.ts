import { NextRequest, NextResponse } from "next/server";
import { createReportServiceClient, requireReportUser } from "@/lib/reports/auth";
import { parseNumber, parseRange } from "@/lib/reports/params";
import type { LoadChangeCategory, LoadChangeResponse } from "@/lib/reports/trip-changes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CATEGORIES = new Set<LoadChangeCategory>([
  "cancellations",
  "reassignments",
  "amendments",
]);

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

  const rawCategory = params.get("category");
  let category: LoadChangeCategory | null = null;
  if (rawCategory && rawCategory !== "all") {
    if (!CATEGORIES.has(rawCategory as LoadChangeCategory)) {
      return NextResponse.json({ error: "Invalid category" }, { status: 400 });
    }
    category = rawCategory as LoadChangeCategory;
  }

  const page = parseNumber(params.get("page"), 0, 0, 100000);
  const pageSize = parseNumber(params.get("pageSize"), 25, 1, 100);
  const actor = (params.get("actor") ?? "").trim() || null;
  const field = (params.get("field") ?? "").trim() || null;
  const search = (params.get("search") ?? "").trim() || null;

  try {
    const supabase = createReportServiceClient();
    const { data, error } = await supabase.rpc("report_trip_changes", {
      p_from: range.from,
      p_to: range.to,
      p_category: category,
      p_actor_search: actor,
      p_field: field,
      p_search: search,
      p_limit: pageSize,
      p_offset: page * pageSize,
      p_all: false,
    });

    if (error) throw new Error(error.message);

    const response = (Array.isArray(data) ? data[0] : data) as LoadChangeResponse;
    return NextResponse.json({
      ...response,
      events: (response.events ?? []).map((event) => ({
        ...event,
        changes: Array.isArray(event.changes) ? event.changes : [],
        fields_changed: Array.isArray(event.fields_changed)
          ? event.fields_changed
          : [],
      })),
      filters: {
        fields: Array.isArray(response.filters?.fields)
          ? response.filters.fields
          : [],
      },
    });
  } catch (error) {
    console.error("reports trip changes error:", error);
    return NextResponse.json(
      { error: "Failed to load load changes" },
      { status: 500 }
    );
  }
}
