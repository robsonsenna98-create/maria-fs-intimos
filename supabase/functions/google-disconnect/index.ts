// Desconecta a agenda Google de um team_member:
// 1) lê refresh token do Vault e tenta revogar (best-effort)
// 2) deleta segredo do Vault
// 3) limpa colunas google_* em team_members
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { revokeRefreshToken, vault } from "../_shared/google.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return jsonResponse({ error: "missing authorization" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) return jsonResponse({ error: "invalid jwt" }, 401);

  let teamMemberId = "";
  try {
    const body = await req.json();
    teamMemberId = String(body?.team_member_id ?? "").trim();
  } catch {
    return jsonResponse({ error: "invalid body" }, 400);
  }
  if (!teamMemberId) return jsonResponse({ error: "team_member_id required" }, 400);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const { data: member, error: selErr } = await admin
      .from("team_members")
      .select("id, google_refresh_token_vault_key")
      .eq("id", teamMemberId)
      .maybeSingle();
    if (selErr) return jsonResponse({ error: `select failed: ${selErr.message}` }, 500);
    if (!member) return jsonResponse({ error: "team_member not found" }, 404);

    const vaultKey = member.google_refresh_token_vault_key;
    if (vaultKey) {
      const refreshToken = await vault.read(admin, vaultKey);
      if (refreshToken) {
        try {
          await revokeRefreshToken(refreshToken);
        } catch (e) {
          console.warn("[google-disconnect] revoke best-effort failed:", (e as Error).message);
        }
      }
      await vault.delete(admin, vaultKey);
    }

    const { error: updErr } = await admin
      .from("team_members")
      .update({
        google_refresh_token_vault_key: null,
        google_email: null,
        google_calendar_id: null,
        google_connected_at: null,
      })
      .eq("id", teamMemberId);
    if (updErr) return jsonResponse({ error: `update failed: ${updErr.message}` }, 500);

    return jsonResponse({ success: true });
  } catch (e) {
    return jsonResponse({ error: (e as Error).message }, 500);
  }
});
