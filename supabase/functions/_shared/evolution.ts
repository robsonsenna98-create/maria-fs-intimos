// Helpers compartilhados das funções Evolution / WhatsApp por QR Code.
// Maria (FS Íntimos) usa instância ÚNICA "fs-intimos" no servidor Evolution
// da Ana. A configuração vive na linha global de public.nina_settings
// (user_id IS NULL); a chave fica no segredo de edge function
// EVOLUTION_API_KEY e nunca em coluna de texto.

export const EVOLUTION_INSTANCE_NAME = 'fs-intimos';

export interface EvolutionConfig {
  evolutionApiUrl: string | null;
  evolutionApiKey: string | null;
  connectionType: string | null;
  connected: boolean;
  phoneNumber: string | null;
  verifyToken: string | null;
  settingsId: string | null;
}

export async function getEvolutionConfig(supabase: any): Promise<EvolutionConfig> {
  const { data } = await supabase
    .from('nina_settings')
    .select('id, evolution_api_url, whatsapp_connection_type, whatsapp_connected, whatsapp_phone_number, whatsapp_verify_token')
    .is('user_id', null)
    .maybeSingle();

  return {
    evolutionApiUrl: (data as any)?.evolution_api_url ?? null,
    evolutionApiKey: Deno.env.get('EVOLUTION_API_KEY') ?? null,
    connectionType: (data as any)?.whatsapp_connection_type ?? 'meta',
    connected: (data as any)?.whatsapp_connected ?? false,
    phoneNumber: (data as any)?.whatsapp_phone_number ?? null,
    verifyToken: (data as any)?.whatsapp_verify_token ?? null,
    settingsId: (data as any)?.id ?? null,
  };
}

/** Normaliza números brasileiros para E.164 sem "+" (ex.: "5511999998888"). */
export function normalizeBrazilianPhone(raw: string): string | null {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('55') && digits.length > 11) {
    digits = digits.slice(2);
  }
  if (digits.length < 10 || digits.length > 11) return null;
  if (digits.length === 10) {
    const firstDigit = parseInt(digits[2], 10);
    if (firstDigit >= 6) digits = digits.slice(0, 2) + '9' + digits.slice(2);
  }
  return '55' + digits;
}

/** Erro claro quando a URL/chave da Evolution ainda não foi configurada. */
export function evolutionNotConfiguredError(): string {
  return 'URL e chave da Evolution não configuradas. Preencha a URL da Evolution API na tela Conectar WhatsApp e salve a chave como segredo EVOLUTION_API_KEY no Supabase (Edge Functions → Secrets).';
}
