import { createReportServiceClient } from "@/lib/reports/auth";
import {
  sortUserActivityRows,
  type UserActivityRow,
} from "./user-activity";

interface RawUserRow {
  id: string | number;
  email: string | null;
  role: string | null;
  company: string | null;
  created_at: string | null;
}

/**
 * Maysene users plus their Supabase Auth last_sign_in_at, sorted by latest
 * sign-in first with Never last.
 */
async function getAuthLastSignInMap(
  supabase: ReturnType<typeof createReportServiceClient>
): Promise<Map<string, string | null>> {
  const map = new Map<string, string | null>();
  const perPage = 1000;

  for (let page = 1; page <= 1000; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error) throw new Error(error.message);

    const authUsers = data?.users ?? [];
    for (const authUser of authUsers) {
      map.set(authUser.id, authUser.last_sign_in_at ?? null);
    }
    if (authUsers.length < perPage) break;
  }

  return map;
}

export async function getUserActivityRows(): Promise<UserActivityRow[]> {
  const supabase = createReportServiceClient();

  const [usersResult, lastSignInByUserId] = await Promise.all([
    supabase
      .from("users")
      .select("id, email, role, company, created_at")
      .eq("company", "Maysene")
      .order("created_at", { ascending: false }),
    getAuthLastSignInMap(supabase),
  ]);

  if (usersResult.error) throw new Error(usersResult.error.message);

  const users = (usersResult.data ?? []) as RawUserRow[];

  const rows: UserActivityRow[] = users.map((user) => ({
    id: String(user.id),
    email: String(user.email ?? ""),
    role: String(user.role ?? ""),
    company: String(user.company ?? ""),
    created_at: user.created_at ?? null,
    last_sign_in_at: lastSignInByUserId.get(String(user.id)) ?? null,
  }));

  return sortUserActivityRows(rows);
}
