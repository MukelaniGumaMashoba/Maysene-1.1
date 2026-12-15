"use server"

import { after } from "next/server"
import { cookies, headers } from "next/headers"
import { createClient } from "@/lib/supabase/server"
import { logAccessEvent, readRequestContext } from "@/lib/audit/log-access"

export async function logout() {
    const supabase = await createClient()

    // Capture identity before the session is destroyed.
    const { data: { user } } = await supabase.auth.getUser()
    const requestHeaders = await headers()
    const { ip, userAgent } = readRequestContext(requestHeaders)

    const { error } = await supabase.auth.signOut({ scope: 'local' })
    if (error) {
        console.error(error)
    }

    if (user?.id || user?.email) {
        after(() =>
            logAccessEvent({
                action: "logout",
                userId: user?.id ?? null,
                email: user?.email ?? null,
                ip,
                userAgent,
                summary: "Signed out",
            })
        )
    }

    const cookieStore = await cookies()
    cookieStore.delete('access_token')
    cookieStore.delete('refresh_token')
    cookieStore.delete('role')
}
