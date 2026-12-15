import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

export const REPORT_ROLES = [
  "admin",
  "fleet manager",
  "fleet_manager",
  "office",
  "fc",
];

export type ReportAuthResult =
  | { ok: true; userId: string; role: string }
  | { ok: false; status: number; message: string };

/** Verify the caller is signed in with a role allowed to view reports. */
export async function requireReportUser(): Promise<ReportAuthResult> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return { ok: false, status: 401, message: "Unauthorized" };
    }

    const { data: profile } = await supabase
      .from("users")
      .select("role")
      .eq("id", user.id)
      .single();

    const role = String((profile as { role?: string | null } | null)?.role ?? "")
      .trim()
      .toLowerCase();

    if (!REPORT_ROLES.includes(role)) {
      return { ok: false, status: 403, message: "Forbidden" };
    }

    return { ok: true, userId: user.id, role };
  } catch {
    return { ok: false, status: 401, message: "Unauthorized" };
  }
}

/** Untyped service-role client for report queries (new tables/RPCs are not in generated types). */
export function createReportServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error("Missing Supabase service credentials");
  }

  return createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
