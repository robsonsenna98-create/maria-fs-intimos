import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { EVOLUTION_INSTANCE_NAME, getEvolutionConfig, evolutionNotConfiguredError } from '../_shared/evolution.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

// (Re)aplica as configurações da instância "fs-intimos" na Evolution API
// (ignorar grupos, não rejeitar ligações) e garante o webhook apontado para
// evolution-webhook. Usa a URL salva em nina_settings + o segredo
// EVOLUTION_API_KEY. Sem URL/chave, responde com mensagem clara em pt-BR.
serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    const cfg = await getEvolutionConfig(supabase);
    if (!cfg.evolutionApiUrl || !cfg.evolutionApiKey) {
      return new Response(JSON.stringify({ success: false, error: evolutionNotConfiguredError() }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const baseUrl = cfg.evolutionApiUrl.replace(/\/$/, '');
    const instanceName = EVOLUTION_INSTANCE_NAME;

    const res = await fetch(`${baseUrl}/settings/set/${instanceName}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': cfg.evolutionApiKey },
      body: JSON.stringify({
        rejectCall: false,
        msgCall: '',
        groupsIgnore: true,
        alwaysOnline: false,
        readMessages: false,
        readStatus: false,
        syncFullHistory: false,
      }),
    });
    const resText = await res.text();
    console.log(`[update-evolution-settings] Response (${res.status}): ${resText.substring(0, 300)}`);
    if (!res.ok) {
      return new Response(JSON.stringify({
        success: false,
        error: `Evolution API respondeu ${res.status}: ${resText.substring(0, 200)}`,
      }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // Garantir webhook apontado para evolution-webhook
    const webhookUrl = `${supabaseUrl}/functions/v1/evolution-webhook?token=${cfg.verifyToken || 'viver-de-ia-nina-webhook'}`;
    try {
      const webhookRes = await fetch(`${baseUrl}/webhook/set/${instanceName}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'apikey': cfg.evolutionApiKey },
        body: JSON.stringify({
          webhook: {
            enabled: true,
            url: webhookUrl,
            webhook_by_events: false,
            webhook_base64: false,
            events: ['MESSAGES_UPSERT', 'MESSAGES_UPDATE', 'CONNECTION_UPDATE', 'QRCODE_UPDATED'],
          },
        }),
      });
      const webhookText = await webhookRes.text();
      console.log(`[update-evolution-settings] Webhook response (${webhookRes.status}): ${webhookText.substring(0, 300)}`);
    } catch (webhookErr) {
      console.warn('[update-evolution-settings] Webhook update failed (non-fatal):', webhookErr);
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error: unknown) {
    console.error('[update-evolution-settings] Error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ success: false, error: message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
