// Salva credenciais do Google Cloud OAuth (client_id + client_secret) usadas
// por todos os membros da equipe. client_id vai em nina_settings.google_client_id em
// texto puro (não é segredo). client_secret vai pro Supabase Vault usando o
// helper compartilhado `vault.write` (mesmo padrão de _shared/google.ts).
//
// Requer JWT válido (admin/dono do tenant). RLS de nina_settings já bloqueia
// escrita por usuários sem permissão.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { vault } from '../_shared/google.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return json({ error: 'Método não permitido' }, 405);
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'JWT obrigatório' }, 401);

    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;

    // Valida JWT via cliente do usuário
    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: userErr,
    } = await userClient.auth.getUser();
    if (userErr || !user) {
      return json({ error: 'JWT inválido' }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const client_id = typeof body?.client_id === 'string' ? body.client_id.trim() : '';
    const client_secret =
      typeof body?.client_secret === 'string' ? body.client_secret.trim() : '';

    if (!client_id) return json({ error: 'client_id obrigatório' }, 400);
    if (!client_id.endsWith('.apps.googleusercontent.com')) {
      return json(
        { error: 'client_id inválido (deve terminar em .apps.googleusercontent.com)' },
        400,
      );
    }
    if (!client_secret) return json({ error: 'client_secret obrigatório' }, 400);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Lê settings existentes (single-tenant: pega o primeiro)
    const { data: existing, error: readErr } = await admin
      .from('nina_settings')
      .select('id, google_client_secret_vault_key')
      .limit(1)
      .maybeSingle();
    if (readErr) {
      console.error('[save-google-credentials] read error', readErr);
      return json({ error: 'Falha ao consultar nina_settings' }, 500);
    }
    if (!existing?.id) {
      return json(
        { error: 'nina_settings não inicializado — rode o onboarding primeiro' },
        409,
      );
    }

    // Grava/atualiza secret no Vault usando helper compartilhado.
    // `vault.write` faz select em vault.secrets e roteia para
    // create_secret/update_secret apropriadamente.
    const vaultKey =
      existing.google_client_secret_vault_key || 'google_app_client_secret';

    try {
      await vault.write(
        admin,
        vaultKey,
        client_secret,
        'Google OAuth Client Secret',
      );
    } catch (vaultErr) {
      console.error('[save-google-credentials] vault.write error', vaultErr);
      return json(
        {
          error: 'Falha ao gravar client_secret no Vault.',
          details: (vaultErr as Error).message,
        },
        500,
      );
    }

    // Atualiza nina_settings com client_id + vault key
    const { error: updateErr } = await admin
      .from('nina_settings')
      .update({
        google_client_id: client_id,
        google_client_secret_vault_key: vaultKey,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id);

    if (updateErr) {
      console.error('[save-google-credentials] update settings error', updateErr);
      return json({ error: 'Falha ao atualizar nina_settings' }, 500);
    }

    return json({ success: true, configured: true });
  } catch (err) {
    console.error('[save-google-credentials] unexpected', err);
    return json({ error: (err as Error).message ?? 'Erro inesperado' }, 500);
  }
});
