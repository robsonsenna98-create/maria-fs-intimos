import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { EVOLUTION_INSTANCE_NAME, evolutionNotConfiguredError } from '../_shared/evolution.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

// Testa a conexão com o servidor Evolution API.
// Aceita { api_url, api_key } no corpo; quando ausentes, usa
// nina_settings.evolution_api_url + o segredo EVOLUTION_API_KEY.
// Sem URL/chave, responde com mensagem clara em pt-BR (não erro genérico).
serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    let apiUrl: string | null = body?.api_url || null;
    let apiKey: string | null = body?.api_key || null;

    if (!apiUrl || !apiKey) {
      const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
      const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
      const supabase = createClient(supabaseUrl, supabaseServiceKey);
      const { data } = await supabase
        .from('nina_settings')
        .select('evolution_api_url')
        .is('user_id', null)
        .maybeSingle();
      if (!apiUrl) apiUrl = (data as any)?.evolution_api_url ?? null;
      if (!apiKey) apiKey = Deno.env.get('EVOLUTION_API_KEY') ?? null;
    }

    if (!apiUrl || !apiKey) {
      return new Response(JSON.stringify({
        success: false,
        error: evolutionNotConfiguredError(),
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const baseUrl = apiUrl.replace(/\/$/, '');
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'apikey': apiKey,
    };

    // GET /instance/fetchInstances — array vazio = credenciais válidas, API no ar
    const fetchUrl = `${baseUrl}/instance/fetchInstances`;
    const response = await fetch(fetchUrl, { method: 'GET', headers });
    const responseText = await response.text();

    if (response.status === 401 || response.status === 403) {
      return new Response(JSON.stringify({
        success: false,
        error: 'Chave da Evolution API inválida ou sem permissão. Verifique a chave.',
        status: response.status,
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    if (response.ok) {
      let instances = [];
      try { instances = JSON.parse(responseText); } catch { /* ignore */ }
      return new Response(JSON.stringify({
        success: true,
        connected: true,
        instances_count: Array.isArray(instances) ? instances.length : 0,
        message: 'Evolution API acessível e credenciais válidas!',
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    return new Response(JSON.stringify({
      success: false,
      error: `Servidor retornou status ${response.status}. Verifique a URL da Evolution API.`,
      status: response.status,
      details: responseText.substring(0, 300),
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (error: unknown) {
    console.error('[test-evolution-connection] Error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({
      success: false,
      error: `Não foi possível alcançar o servidor: ${message}`,
    }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }
});
