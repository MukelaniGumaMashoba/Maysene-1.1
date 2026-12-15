import { createClient as createSupabaseClient } from "@supabase/supabase-js";

/**
 * Audit: record an access event (login / logout / failed login / account events).
 *
 * This is the only place the app writes to the audit trail directly. Business
 * data changes are captured by database triggers and never touch app code.
 *
 * Uses the service-role key so it can run after the response (Next `after()`)
 * and does not depend on a live user session. Never throws: a logging failure
 * must not block authentication.
 */

export type AuditAccessAction =
  | "login"
  | "logout"
  | "login_failed"
  | "signup"
  | "password_change"
  | "password_reset"
  | "user_created";

export interface AuditAccessInput {
  action: AuditAccessAction;
  userId?: string | null;
  email?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  summary?: string | null;
  pageUrl?: string | null;
}

export async function logAccessEvent(input: AuditAccessInput): Promise<void> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !serviceKey) {
      console.warn("[audit] access event skipped: missing Supabase env");
      return;
    }

    const admin = createSupabaseClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { error } = await admin.rpc("audit_log_access", {
      p_action: input.action,
      p_user_id: input.userId ?? null,
      p_email: input.email ?? null,
      p_ip: input.ip ?? null,
      p_user_agent: input.userAgent ?? null,
      p_summary: input.summary ?? null,
      p_page_url: input.pageUrl ?? null,
    });

    if (error) {
      console.error("[audit] access event failed:", error.message);
    }
  } catch (error) {
    console.error("[audit] access event failed:", error);
  }
}

/** Read the client IP / user-agent from Next request headers. */
export function readRequestContext(headers: Headers): {
  ip: string | null;
  userAgent: string | null;
} {
  const forwarded = headers.get("x-forwarded-for");
  return {
    ip: forwarded ? forwarded.split(",")[0]!.trim() : headers.get("x-real-ip"),
    userAgent: headers.get("user-agent"),
  };
}
