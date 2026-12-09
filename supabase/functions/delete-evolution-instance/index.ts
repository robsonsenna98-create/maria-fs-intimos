import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { EVOLUTION_INSTANCE_NAME, getEvolutionConfig, evolutionNotConfiguredError } from '../_shared/evolution.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

// Desconecta o WhatsApp por QR: remove a instância "fs-intimos" da Evolution
// API (best effort) e limpa os flags em nina_settings. O tipo de conexão
// continua 'qr' para permitir reconectar; a URL da Evolution é mantida.
serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    const cfg = await getEvolutionConfig(supabase);
    const instanceName = EVOLUTION_INSTANCE_NAME;

    let evolutionDeleted = false;
    let evolutionError: string | null = null;

    if (cfg.evolutionApiUrl && cfg.evolutionApiKey) {
      try {
        const baseUrl = cfg.evolutionApiUrl.replace(/\/$/, '');
        const deleteRes = await fetch(`${baseUrl}/instance/delete/${instanceName}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json', 'apikey': cfg.evolutionApiKey },
        });
        const deleteText = await deleteRes.text();
        console.log(`[delete-evolution-instance] Evolution DELETE response (${deleteRes.status}): ${deleteText.substring(0, 300)}`);
        if (deleteRes.ok) {
          evolutionDeleted = true;
        } else {
          evolutionError = `Evolution API retornou ${deleteRes.status}: ${deleteText.substring(0, 200)}`;
        }
      } catch (err) {
        evolutionError = err instanceof Error ? err.message : 'Erro desconhecido';
        console.warn('[delete-evolution-instance] Failed to delete from Evolution API (non-fatal):', evolutionError);
      }
    } else {
      evolutionError = evolutionNotConfiguredError();
    }

    const { error: dbError } = await supabase
      .from('nina_settings')
      .update({ whatsapp_connected: false, whatsapp_phone_number: null })
      .is('user_id', null);

    if (dbError) {
      return new Response(JSON.stringify({ success: false, error: dbError.message }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({
      success: true,
      evolution_deleted: evolutionDeleted,
      evolution_error: evolutionError,
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (error: unknown) {
    console.error('[delete-evolution-instance] Error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ success: false, error: message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
