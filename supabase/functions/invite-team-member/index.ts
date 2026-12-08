// Convida um team_member por email via Supabase Auth.
// 1) Valida JWT do usuário chamando.
// 2) Resolve o team_member (404 se não existe; 409 se já está vinculado a um auth.users).
// 3) supabase.auth.admin.inviteUserByEmail com redirectTo apontando pro /accept-invite da app.
// 4) Garante status='invited' em team_members.
// Após o convite ser aceito, o trigger link_team_member_on_signup faz o link
// auth_user_id + status='active' automaticamente.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

  // PUBLIC_APP_URL é opcional: se vazio, tentamos o Origin header do caller;
  // se também vazio, omitimos redirectTo e o Supabase Auth usa o Site URL
  // configurado no projeto (Lovable Cloud preenche automaticamente).
  let appBaseUrl: string | null = Deno.env.get("PUBLIC_APP_URL") ?? null;
  if (!appBaseUrl) {
    const origin = req.headers.get("origin");
    if (origin) appBaseUrl = origin;
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return jsonResponse({ error: "missing authorization" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

  // Valida JWT do usuário que está convidando.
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

  // Apenas admins podem convidar membros da equipe.
  const { data: roleRow, error: roleErr } = await admin
    .from("user_roles")
    .select("role")
    .eq("user_id", userData.user.id)
    .limit(1)
    .maybeSingle();
  if (roleErr) {
    console.error("[invite-team-member] role check error:", roleErr.message);
    return jsonResponse({ error: "role_check_failed" }, 500);
  }
  if (!roleRow || roleRow.role !== "admin") {
    return jsonResponse({ error: "forbidden", message: "Apenas administradores podem convidar membros da equipe." }, 403);
  }

  const { data: member, error: selErr } = await admin
    .from("team_members")
    .select("id, name, email, role, status, auth_user_id, team_id, function_id")
    .eq("id", teamMemberId)
    .maybeSingle();

  if (selErr) return jsonResponse({ error: `select failed: ${selErr.message}` }, 500);
  if (!member) return jsonResponse({ error: "team_member not found" }, 404);
  if (member.auth_user_id) {
    return jsonResponse(
      { error: "already_active", message: "Esse membro da equipe já completou o cadastro." },
      409,
    );
  }
  if (!member.email) return jsonResponse({ error: "team_member sem email" }, 400);

  const redirectTo = appBaseUrl
    ? `${appBaseUrl.replace(/\/+$/, "")}/accept-invite`
    : null;

  const inviteOpts: { data: Record<string, unknown>; redirectTo?: string } = {
    data: {
      team_member_id: member.id,
      full_name: member.name,
      role: member.role,
      team_id: member.team_id,
      function_id: member.function_id,
    },
  };
  if (redirectTo) inviteOpts.redirectTo = redirectTo;

  const { data: inviteData, error: inviteErr } = await admin.auth.admin.inviteUserByEmail(
    member.email,
    inviteOpts,
  );

  if (inviteErr) {
    const status = (inviteErr as any)?.status ?? 0;
    if (status === 422) {
      return jsonResponse(
        { error: "invalid_email", message: "Email inválido para o convite.", detail: inviteErr.message },
        422,
      );
    }
    if (status === 429) {
      return jsonResponse(
        { error: "rate_limited", message: "Muitas tentativas — aguarde alguns minutos para reenviar.", detail: inviteErr.message },
        429,
      );
    }
    // Supabase pode retornar "User already registered" — nesse caso ainda
    // queremos garantir status=invited (link manual ou re-aceite via reset).
    const msg = inviteErr.message || "invite_failed";
    if (/already.+registered/i.test(msg) || /already.+invited/i.test(msg)) {
      await admin
        .from("team_members")
        .update({ status: "invited", updated_at: new Date().toISOString() })
        .eq("id", member.id)
        .neq("status", "active");
      return jsonResponse({
        success: true,
        already_invited: true,
        message: "Convite reenviado (usuário já tinha conta pendente).",
      });
    }
    console.error("[invite-team-member] inviteUserByEmail error:", msg);
    return jsonResponse({ error: "invite_failed", detail: msg }, 500);
  }

  // Marca status='invited' (se ainda não estiver).
  if (member.status !== "invited") {
    await admin
      .from("team_members")
      .update({ status: "invited", updated_at: new Date().toISOString() })
      .eq("id", member.id);
  }

  return jsonResponse({
    success: true,
    email: member.email,
    invited_user_id: inviteData?.user?.id ?? null,
    redirect_to: redirectTo,
  });
});
