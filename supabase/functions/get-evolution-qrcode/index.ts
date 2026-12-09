import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { EVOLUTION_INSTANCE_NAME, getEvolutionConfig, evolutionNotConfiguredError } from '../_shared/evolution.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

// Devolve o QR Code da instância única "fs-intimos" (ou o status conectado).
// Lê a URL de nina_settings.evolution_api_url e a chave do segredo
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

    // Verificar status de conexão primeiro
    const stateRes = await fetch(`${baseUrl}/instance/connectionState/${instanceName}`, {
      headers: { 'apikey': cfg.evolutionApiKey },
    });

    let currentState = 'disconnected';
    let ownerJid: string | null = null;
    if (stateRes.ok) {
      try {
        const stateData = await stateRes.json();
        currentState = stateData?.state || stateData?.instance?.state || 'disconnected';
        ownerJid = stateData?.instance?.ownerJid || stateData?.ownerJid || null;
      } catch {}
    }
    console.log(`[get-evolution-qrcode] Instance ${instanceName} state: ${currentState}`);

    if (currentState === 'open') {
      const phoneNumber = await resolvePhoneNumber(baseUrl, cfg.evolutionApiKey, instanceName, ownerJid);
      await supabase.from('nina_settings').update({
        whatsapp_connected: true,
        ...(phoneNumber ? { whatsapp_phone_number: phoneNumber } : {}),
      }).is('user_id', null);
      return new Response(JSON.stringify({
        success: true, connected: true, status: 'connected', qr_code: null,
        phone_number: phoneNumber,
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // Buscar QR Code
    const qrRes = await fetch(`${baseUrl}/instance/connect/${instanceName}`, {
      headers: { 'apikey': cfg.evolutionApiKey },
    });
    const qrText = await qrRes.text();
    console.log(`[get-evolution-qrcode] QR response (${qrRes.status}): ${qrText.substring(0, 300)}`);

    let qrCode: string | null = null;
    let connected = false;
    try {
      const qrData = JSON.parse(qrText);
      qrCode = qrData?.base64 || qrData?.qrcode?.base64 || null;
      connected = qrData?.state === 'open' || qrData?.instance?.state === 'open';
    } catch {}

    if (connected) {
      const phoneNumber = await resolvePhoneNumber(baseUrl, cfg.evolutionApiKey, instanceName, ownerJid);
      await supabase.from('nina_settings').update({
        whatsapp_connected: true,
        ...(phoneNumber ? { whatsapp_phone_number: phoneNumber } : {}),
      }).is('user_id', null);
    }

    return new Response(JSON.stringify({
      success: true, connected,
      status: connected ? 'connected' : (qrCode ? 'qr_required' : 'disconnected'),
      qr_code: qrCode,
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (error: unknown) {
    console.error('[get-evolution-qrcode] Error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ success: false, error: message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

// Tenta descobrir o número conectado (JID do dono da instância).
async function resolvePhoneNumber(
  baseUrl: string, apiKey: string, instanceName: string, ownerJid: string | null,
): Promise<string | null> {
  if (ownerJid) return ownerJid.replace('@s.whatsapp.net', '').replace('@lid', '');
  try {
    const res = await fetch(`${baseUrl}/instance/fetchInstances`, { headers: { 'apikey': apiKey } });
    if (res.ok) {
      const list = await res.json().catch(() => []);
      const found = Array.isArray(list)
        ? list.find((i: any) => i?.instanceName === instanceName || i?.name === instanceName)
        : null;
      const jid = found?.ownerJid || found?.owner || null;
      if (jid) return String(jid).replace('@s.whatsapp.net', '').replace('@lid', '');
    }
  } catch {}
  return null;
}
