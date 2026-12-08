// Callback OAuth Google: troca code por tokens, grava refresh no Vault,
// atualiza team_members com email/calendar/timezone e redireciona pro app.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  exchangeCodeForTokens,
  getGoogleAppCredentials,
  getPrimaryCalendar,
  getUserInfo,
  vault,
  verifyOAuthState,
} from "../_shared/google.ts";

const APP_BASE_URL =
  Deno.env.get("PUBLIC_APP_URL") ??
  "https://id-preview--cc702e17-fc43-491c-93e7-7cbd02775462.lovable.app";

function redirect(status: "success" | "error", extra: Record<string, string> = {}): Response {
  const params = new URLSearchParams({ status, ...extra });
  return new Response(null, {
    status: 302,
    headers: {
      Location: `${APP_BASE_URL}/oauth/google/callback?${params.toString()}`,
    },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok");
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const errorParam = url.searchParams.get("error");

  if (errorParam) {
    return redirect("error", { message: errorParam });
  }
  if (!code || !state) {
    return redirect("error", { message: "missing_code_or_state" });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const payload = await verifyOAuthState(state);
    if (!payload) return redirect("error", { message: "invalid_state" });
    const teamMemberId = payload.tmId;

    const creds = await getGoogleAppCredentials(admin);
    if (!creds) return redirect("error", { message: "google_not_configured" });

    const tokens = await exchangeCodeForTokens(code, creds);
    if (!tokens.refresh_token) {
      return redirect("error", { message: "no_refresh_token" });
    }

    const [userInfo, primaryCal] = await Promise.all([
      getUserInfo(tokens.access_token),
      getPrimaryCalendar(tokens.access_token),
    ]);

    const vaultKey = `google_oauth_member_${teamMemberId}`;
    await vault.write(
      admin,
      vaultKey,
      tokens.refresh_token,
      `Google OAuth refresh token for team_member ${teamMemberId}`,
    );

    const { error: updErr } = await admin
      .from("team_members")
      .update({
        google_email: userInfo.email ?? null,
        google_calendar_id: primaryCal.id,
        google_timezone: primaryCal.timeZone || "America/Sao_Paulo",
        google_connected_at: new Date().toISOString(),
        google_refresh_token_vault_key: vaultKey,
        is_available_for_visits: true,
      })
      .eq("id", teamMemberId);

    if (updErr) {
      console.error("[google-oauth-callback] team_members update failed:", updErr.message);
      return redirect("error", { message: "db_update_failed" });
    }

    return redirect("success", { email: userInfo.email ?? "" });
  } catch (e) {
    console.error("[google-oauth-callback] error:", (e as Error).message);
    return redirect("error", { message: (e as Error).message.slice(0, 120) });
  }
});
