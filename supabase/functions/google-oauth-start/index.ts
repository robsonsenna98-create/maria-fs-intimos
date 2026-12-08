// Inicia o fluxo OAuth Google para um team_member específico.
// Retorna a authorize_url que o frontend abre numa nova aba.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  getGoogleAppCredentials,
  signOAuthState,
} from "../_shared/google.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.readonly",
  "openid",
  "email",
];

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

  const creds = await getGoogleAppCredentials(admin);
  if (!creds) {
    return jsonResponse(
      { error: "google_not_configured", message: "Configure Google Client ID e Secret em /configuracoes antes de conectar uma agenda." },
      412,
    );
  }

  const state = await signOAuthState({
    tmId: teamMemberId,
    csrf: crypto.randomUUID(),
    exp: Date.now() + 15 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: creds.clientId,
    redirect_uri: creds.redirectUri,
    response_type: "code",
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    scope: SCOPES.join(" "),
    state,
  });

  const authorizeUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  return jsonResponse({ authorize_url: authorizeUrl });
});
