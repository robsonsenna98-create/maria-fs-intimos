import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { EVOLUTION_INSTANCE_NAME } from '../_shared/evolution.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

// Cria (ou reaproveita) a instância única "fs-intimos" no servidor Evolution
// API e devolve o QR Code para conectar o WhatsApp da loja (28) 99252-9679.
// A URL e a chave vêm do corpo da requisição (preenchidas na tela
// Conectar WhatsApp); a chave NÃO é salva no banco — o envio e o polling
// usam o segredo de edge function EVOLUTION_API_KEY.
serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    const { api_url, api_key } = await req.json();
    const instanceName = EVOLUTION_INSTANCE_NAME;

    if (!api_url || !api_key) {
      return new Response(JSON.stringify({
        success: false,
        error: 'Preencha a URL da Evolution API e a chave antes de criar a instância.',
      }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const baseUrl = String(api_url).replace(/\/$/, '');

    // Token do webhook (mesmo usado pelo webhook da Meta)
    const { data: settings } = await supabase
      .from('nina_settings')
      .select('id, whatsapp_verify_token')
      .is('user_id', null)
      .maybeSingle();
    const verifyToken = (settings as any)?.whatsapp_verify_token || 'viver-de-ia-nina-webhook';

    // 1. A instância já existe na Evolution? Reaproveitar e gerar novo QR.
    let reuseQr: string | null = null;
    let reuseOk = false;
    let notFound = false;
    try {
      const r = await fetch(`${baseUrl}/instance/connect/${instanceName}`, { headers: { apikey: api_key } });
      notFound = r.status === 404;
      if (r.ok) {
        reuseOk = true;
        const d = await r.json().catch(() => ({}));
        reuseQr = d?.base64 || d?.qrcode?.base64 || null;
      }
    } catch {}
    if (reuseOk) {
      await updateSettings(supabase, { evolution_api_url: baseUrl, whatsapp_connection_type: 'qr' });
      await setEvolutionWebhook(supabaseUrl, baseUrl, api_key, instanceName, verifyToken);
      return new Response(JSON.stringify({
        success: true, qr_code: reuseQr,
        status: reuseQr ? 'qr_required' : 'connected', reused: true,
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }
    if (!notFound) {
      return new Response(JSON.stringify({
        success: false,
        error: 'Não foi possível gerar o QR Code. Verifique a URL e a chave da Evolution.',
      }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // 2. Criar a instância na Evolution API
    const createRes = await fetch(`${baseUrl}/instance/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': api_key },
      body: JSON.stringify({
        instanceName,
        qrcode: true,
        integration: 'WHATSAPP-BAILEYS',
        groupsIgnore: true,
      }),
    });

    const createText = await createRes.text();
    let createData: any = {};
    try { createData = JSON.parse(createText); } catch {}

    if (!createRes.ok && createRes.status !== 200 && createRes.status !== 201) {
      let friendlyError: string;
      if (createRes.status === 401 || createRes.status === 403) {
        friendlyError = 'Chave da Evolution API inválida. Verifique a chave global (AUTHENTICATION_API_KEY) no servidor da Evolution.';
      } else if (createRes.status === 404) {
        friendlyError = 'Endereço da Evolution API não encontrado. Verifique se a URL está correta.';
      } else if (createRes.status === 409 || (createText.includes('already') && createText.includes('use'))) {
        friendlyError = `Já existe uma instância com o nome "${instanceName}" na Evolution. Remova a instância antiga no servidor.`;
      } else {
        friendlyError = `A Evolution API recusou a criação (erro ${createRes.status}). Verifique a URL e a chave.`;
      }
      return new Response(JSON.stringify({
        success: false, error: friendlyError,
        details: createText.substring(0, 500), evolution_status: createRes.status,
      }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // 3. Buscar QR Code
    let qrCode: string | null = createData?.qrcode?.base64 || createData?.hash?.qrcode || null;
    if (!qrCode) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      try {
        const qrRes = await fetch(`${baseUrl}/instance/connect/${instanceName}`, {
          headers: { 'apikey': api_key },
        });
        if (qrRes.ok) {
          const qrData = await qrRes.json().catch(() => ({}));
          qrCode = qrData?.base64 || qrData?.qrcode?.base64 || null;
        }
      } catch {}
    }

    // 4. Salvar configuração (URL + tipo qr). A chave NÃO é salva no banco.
    const saved = await updateSettings(supabase, {
      evolution_api_url: baseUrl,
      whatsapp_connection_type: 'qr',
      whatsapp_connected: false,
    });
    if (!saved) {
      return new Response(JSON.stringify({
        success: false,
        error: 'Instância criada na Evolution, mas não foi possível salvar a configuração: execute a migration 0004 (colunas do QR em nina_settings) no banco antes de conectar.',
      }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // 5. Configurar webhook automaticamente
    await setEvolutionWebhook(supabaseUrl, baseUrl, api_key, instanceName, verifyToken);

    return new Response(JSON.stringify({
      success: true, qr_code: qrCode,
      status: qrCode ? 'qr_required' : 'disconnected',
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (error: unknown) {
    console.error('[create-evolution-instance] Error:', error);
    const raw = error instanceof Error ? error.message : 'Unknown error';
    const isNetwork = raw.includes('fetch') || raw.includes('ConnectError') || raw.includes('dns') || raw.includes('timed out') || raw.includes('refused');
    const message = isNetwork
      ? 'Não foi possível alcançar a Evolution API. Verifique se a URL está correta e se o servidor está no ar.'
      : raw;
    return new Response(JSON.stringify({ success: false, error: message }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

async function updateSettings(supabase: any, patch: Record<string, unknown>): Promise<boolean> {
  const { error } = await supabase
    .from('nina_settings')
    .update(patch)
    .is('user_id', null);
  if (error) {
    console.error('[create-evolution-instance] DB update error:', error);
    return false;
  }
  return true;
}

async function setEvolutionWebhook(
  supabaseUrl: string, baseUrl: string, apiKey: string, instanceName: string, verifyToken: string,
) {
  const webhookUrl = `${supabaseUrl}/functions/v1/evolution-webhook?token=${verifyToken}`;
  try {
    const webhookRes = await fetch(`${baseUrl}/webhook/set/${instanceName}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': apiKey },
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
    console.log(`[create-evolution-instance] Webhook response (${webhookRes.status}): ${webhookText.substring(0, 300)}`);
  } catch (webhookErr) {
    console.warn('[create-evolution-instance] Failed to set webhook (non-fatal):', webhookErr);
  }
}
