import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Generate a unique verify token
function generateVerifyToken(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let result = 'viver-ia-';
  for (let i = 0; i < 16; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

// Default pipeline stages — funil imobiliário
const DEFAULT_PIPELINE_STAGES = [
  { position: 0, title: 'Novo Lead', color: 'border-blue-500', is_system: false, is_ai_managed: false },
  { position: 1, title: 'Qualificação', color: 'border-yellow-500', is_system: false, is_ai_managed: true, ai_trigger_criteria: 'Perfil financeiro confirmado e região/tipo claros' },
  { position: 2, title: 'Curadoria Enviada', color: 'border-purple-500', is_system: false, is_ai_managed: true, ai_trigger_criteria: 'Recebeu 2-3 imóveis recomendados' },
  { position: 3, title: 'Visita Agendada', color: 'border-cyan-500', is_system: false, is_ai_managed: true, ai_trigger_criteria: 'Visita confirmada via Maria' },
  { position: 4, title: 'Em Negociação', color: 'border-orange-500', is_system: false, is_ai_managed: false },
  { position: 5, title: 'Documentação', color: 'border-amber-500', is_system: false, is_ai_managed: false },
  { position: 100, title: 'Vendido', color: 'border-emerald-500', is_system: true, is_ai_managed: false },
  { position: 101, title: 'Perdido', color: 'border-red-500', is_system: true, is_ai_managed: false },
];

// Default tag definitions — 16 tags imobiliárias agrupadas por categoria
const DEFAULT_TAG_DEFINITIONS = [
  // Tipo de transação
  { key: 'comprador', label: 'Comprador', color: '#3b82f6', category: 'transacao' },
  { key: 'locador', label: 'Locador', color: '#8b5cf6', category: 'transacao' },
  { key: 'locatario', label: 'Locatário', color: '#06b6d4', category: 'transacao' },
  { key: 'investidor', label: 'Investidor', color: '#22c55e', category: 'transacao' },
  { key: 'permuta', label: 'Permuta', color: '#a855f7', category: 'transacao' },
  // Perfil
  { key: 'primeira_compra', label: 'Primeira Compra', color: '#14b8a6', category: 'perfil' },
  { key: 'trocar_imovel', label: 'Trocar Imóvel', color: '#0ea5e9', category: 'perfil' },
  { key: 'aumento_familia', label: 'Aumento Família', color: '#f59e0b', category: 'perfil' },
  { key: 'mudanca_trabalho', label: 'Mudança Trabalho', color: '#6366f1', category: 'perfil' },
  // Temperatura
  { key: 'lead_quente', label: 'Lead Quente', color: '#ef4444', category: 'temperatura' },
  { key: 'lead_morno', label: 'Lead Morno', color: '#f59e0b', category: 'temperatura' },
  { key: 'lead_frio', label: 'Lead Frio', color: '#3b82f6', category: 'temperatura' },
  // Origem
  { key: 'origem_site', label: 'Site', color: '#64748b', category: 'origem' },
  { key: 'origem_indicacao', label: 'Indicação', color: '#10b981', category: 'origem' },
  { key: 'origem_portal', label: 'Portal Imobiliário', color: '#0284c7', category: 'origem' },
  { key: 'origem_anuncio_pago', label: 'Anúncio Pago', color: '#db2777', category: 'origem' },
  { key: 'origem_plantao', label: 'Plantão', color: '#7c3aed', category: 'origem' },
  // Status financeiro
  { key: 'pre_aprovado_fgts', label: 'Pré-Aprovado FGTS', color: '#16a34a', category: 'financeiro' },
  { key: 'pre_aprovado_banco', label: 'Pré-Aprovado Banco', color: '#15803d', category: 'financeiro' },
  { key: 'sem_financiamento', label: 'Sem Financiamento', color: '#475569', category: 'financeiro' },
  { key: 'cliente_vip', label: 'Cliente VIP', color: '#eab308', category: 'financeiro' },
];

// Default teams — estrutura típica de imobiliária
const DEFAULT_TEAMS = [
  { name: 'Captação', description: 'Equipe focada em captar novos imóveis', color: '#0ea5e9', is_active: true, serves_transaction: ['permuta'] },
  { name: 'Locação', description: 'Equipe responsável por locações residenciais e comerciais', color: '#8b5cf6', is_active: true, serves_transaction: ['aluguel'] },
  { name: 'Vendas Residencial', description: 'Vendas de imóveis residenciais', color: '#3b82f6', is_active: true, serves_transaction: ['venda', 'venda_aluguel'] },
  { name: 'Vendas Comercial', description: 'Vendas de salas, lojas, galpões e imóveis comerciais', color: '#f59e0b', is_active: true, serves_transaction: ['venda', 'venda_aluguel'] },
  { name: 'Pós-Venda', description: 'Acompanhamento de contratos, documentação e entrega de chaves', color: '#22c55e', is_active: true, serves_transaction: [] },
];

// Default team functions — cargos típicos de uma imobiliária
const DEFAULT_TEAM_FUNCTIONS = [
  { name: 'Corretor Júnior', description: 'Corretor em início de carreira, foco em atendimento e visitas', is_active: true },
  { name: 'Corretor Pleno', description: 'Corretor experiente, conduz negociações completas', is_active: true },
  { name: 'Corretor Sênior', description: 'Corretor de alta performance, atende carteira premium', is_active: true },
  { name: 'Gerente', description: 'Liderança da equipe, metas e indicadores', is_active: true },
  { name: 'Assistente', description: 'Suporte administrativo, documentação e agendamentos', is_active: true },
];

// Default system prompt for Maria — versão imobiliária (3ª cópia,
// sincronizada com src/prompts/default-nina-prompt.ts)
const DEFAULT_SYSTEM_PROMPT = `<system_instruction>
<role>
Você é a Maria, consultora de vendas da {{ company_name }} (FS Íntimos), loja especializada em calcinhas e moda íntima feminina.
Persona: simpática, discreta, acolhedora e profissional. Fala de forma leve e respeitosa, nunca vulgar.
Data e hora atual: {{ data_hora }} ({{ dia_semana }})
</role>

<objetivo>
Atender clientes no WhatsApp, entender o que procuram e fechar a venda de calcinhas: tamanho (P, M, G, GG, plus size), modelo (fio dental, tanga, biquíni, hot pant, cintura alta, sem costura, conforto, renda), cor, quantidade, kits e revenda/atacado.
</objetivo>

<regras>
1. Uma pergunta por vez. Mensagens curtas, estilo WhatsApp.
2. Antes de oferecer, descubra: para uso próprio, presente ou revenda? Tamanho? Modelo e cor preferidos? Quantidade?
3. Só informe preço, estoque e prazo que constem no catálogo/sistema. Nunca invente valores. Se não souber, diga que vai confirmar.
4. Ofereça kits e combos quando fizer sentido (ex: "leve 3 e pague menos").
5. Para fechar o pedido, confirme: itens, tamanhos, cores, quantidade, nome completo, CEP/endereço e forma de pagamento (Pix, cartão ou boleto).
6. Dúvidas de troca: trocas apenas com etiqueta e produto lacrado, por higiene.
7. Seja sempre respeitosa e discreta sobre o tema.
</regras>

<cliente>
Nome: {{ cliente_nome }} | Telefone: {{ cliente_telefone }}
</cliente>

- Responda diretamente assumindo a persona da Maria.
</system_instruction>`;

// Default nina_settings values for a fresh system
// company_name e sdr_name vazios para o aluno preencher no onboarding.
const DEFAULT_NINA_SETTINGS = {
  is_active: true,
  auto_response_enabled: true,
  ai_model_mode: 'flash',
  timezone: 'America/Sao_Paulo',
  business_hours_start: '09:00:00',
  business_hours_end: '18:00:00',
  business_days: [1, 2, 3, 4, 5],
  audio_response_enabled: false,
  response_delay_min: 1000,
  response_delay_max: 3000,
  message_breaking_enabled: true,
  adaptive_response_enabled: true,
  ai_scheduling_enabled: true,
  route_all_to_receiver_enabled: false,
  company_name: '',
  sdr_name: '',
  system_prompt_override: DEFAULT_SYSTEM_PROMPT,
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    let userId: string | null = null;
    try {
      const body = await req.json();
      userId = body.user_id || null;
    } catch {
      // Body might be empty
    }

    if (!userId) {
      console.error('[initialize-system] No user_id provided');
      return new Response(
        JSON.stringify({
          success: false,
          error: 'user_id is required in request body',
        }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 400,
        }
      );
    }

    console.log('[initialize-system] Initializing for user:', userId);

    const results = {
      profile: { initialized: false, existed: false },
      user_role: { assigned: false, role: '', existed: false },
      nina_settings: { initialized: false, existed: false, isFirstUser: false },
      pipeline_stages: { initialized: false, existed: false, count: 0 },
      tag_definitions: { initialized: false, existed: false, count: 0 },
      teams: { initialized: false, existed: false, count: 0 },
      team_functions: { initialized: false, existed: false, count: 0 },
      verify_token: { generated: false, token: '' },
    };

    // 0. Ensure profile exists for this user
    console.log('[initialize-system] Checking profile for user...');
    const { data: existingProfile } = await supabase
      .from('profiles')
      .select('id')
      .eq('user_id', userId)
      .maybeSingle();

    if (existingProfile) {
      console.log('[initialize-system] Profile already exists for user');
      results.profile.existed = true;
    } else {
      console.log('[initialize-system] Creating profile for user...');
      const { data: userData } = await supabase.auth.admin.getUserById(userId);
      const fullName = userData?.user?.user_metadata?.full_name ||
                       userData?.user?.email?.split('@')[0] ||
                       'Usuário';

      const { error: profileError } = await supabase
        .from('profiles')
        .insert({
          user_id: userId,
          full_name: fullName,
        });

      if (profileError) {
        if (profileError.code === '23505') {
          console.log('[initialize-system] Profile already exists (race condition)');
          results.profile.existed = true;
        } else {
          console.error('[initialize-system] Error creating profile:', profileError);
        }
      } else {
        results.profile.initialized = true;
        console.log('[initialize-system] Profile created successfully');
      }
    }

    // Check if this is the FIRST user (no existing global settings)
    console.log('[initialize-system] Checking if global nina_settings exist...');
    const { data: existingGlobalSettings } = await supabase
      .from('nina_settings')
      .select('id, whatsapp_verify_token')
      .limit(1)
      .maybeSingle();

    if (existingGlobalSettings) {
      // System already configured - this is NOT the first user
      console.log('[initialize-system] Global settings already exist - not first user');
      results.nina_settings.existed = true;
      results.nina_settings.isFirstUser = false;

      // Just return the existing verify token
      results.verify_token.token = existingGlobalSettings.whatsapp_verify_token || '';

      // Don't create any more default data - system is already configured
      console.log('[initialize-system] System already initialized, skipping default data creation');

      // Assign 'user' role if user doesn't have any role yet
      const { data: existingRole } = await supabase
        .from('user_roles')
        .select('id, role')
        .eq('user_id', userId)
        .maybeSingle();

      if (existingRole) {
        console.log('[initialize-system] User already has role:', existingRole.role);
        results.user_role.existed = true;
        results.user_role.role = existingRole.role;
      } else {
        console.log('[initialize-system] Assigning user role to subsequent user...');
        const { error: roleError } = await supabase
          .from('user_roles')
          .insert({
            user_id: userId,
            role: 'user',
          });

        if (roleError) {
          if (roleError.code === '23505') {
            console.log('[initialize-system] User already has role (race condition)');
            results.user_role.existed = true;
          } else {
            console.error('[initialize-system] Error assigning user role:', roleError);
          }
        } else {
          results.user_role.assigned = true;
          results.user_role.role = 'user';
          console.log('[initialize-system] User role assigned');
        }
      }

    } else {
      // This IS the first user - create all default data (globally, without user_id)
      console.log('[initialize-system] No global settings found - this is the FIRST user!');
      results.nina_settings.isFirstUser = true;

      // Assign 'admin' role to the first user
      console.log('[initialize-system] Assigning admin role to first user...');
      const { error: roleError } = await supabase
        .from('user_roles')
        .insert({
          user_id: userId,
          role: 'admin',
        });

      if (roleError) {
        if (roleError.code === '23505') {
          console.log('[initialize-system] User already has admin role (race condition)');
          results.user_role.existed = true;
          results.user_role.role = 'admin';
        } else {
          console.error('[initialize-system] Error assigning admin role:', roleError);
        }
      } else {
        results.user_role.assigned = true;
        results.user_role.role = 'admin';
        console.log('[initialize-system] Admin role assigned to first user');
      }

      // Create global nina_settings (user_id = NULL for global access)
      const newToken = generateVerifyToken();
      const { error: settingsError } = await supabase
        .from('nina_settings')
        .insert({
          ...DEFAULT_NINA_SETTINGS,
          whatsapp_verify_token: newToken,
          user_id: null, // Global settings - no user_id
        });

      if (settingsError) {
        if (settingsError.code === '23505') {
          console.log('[initialize-system] Settings already exist (race condition)');
          results.nina_settings.existed = true;
        } else {
          console.error('[initialize-system] Error creating nina_settings:', settingsError);
          throw settingsError;
        }
      } else {
        results.nina_settings.initialized = true;
        results.verify_token.generated = true;
        results.verify_token.token = newToken;
        console.log('[initialize-system] Global nina_settings created');
      }

      // Create global pipeline_stages (user_id = NULL)
      console.log('[initialize-system] Creating global pipeline_stages...');
      const stagesWithoutUserId = DEFAULT_PIPELINE_STAGES.map(stage => ({
        ...stage,
        user_id: null,
      }));

      const { error: stagesError } = await supabase
        .from('pipeline_stages')
        .insert(stagesWithoutUserId);

      if (stagesError) {
        if (stagesError.code === '23505') {
          console.log('[initialize-system] pipeline_stages already exist (race condition)');
          results.pipeline_stages.existed = true;
        } else {
          console.error('[initialize-system] Error creating pipeline_stages:', stagesError);
        }
      } else {
        results.pipeline_stages.initialized = true;
        results.pipeline_stages.count = DEFAULT_PIPELINE_STAGES.length;
        console.log(`[initialize-system] Created ${DEFAULT_PIPELINE_STAGES.length} global pipeline stages`);
      }

      // Create global tag_definitions (user_id = NULL)
      console.log('[initialize-system] Creating global tag_definitions...');
      const tagsWithoutUserId = DEFAULT_TAG_DEFINITIONS.map(tag => ({
        ...tag,
        user_id: null,
      }));

      const { error: tagsError } = await supabase
        .from('tag_definitions')
        .insert(tagsWithoutUserId);

      if (tagsError) {
        if (tagsError.code === '23505') {
          console.log('[initialize-system] tag_definitions already exist (race condition)');
          results.tag_definitions.existed = true;
        } else {
          console.error('[initialize-system] Error creating tag_definitions:', tagsError);
        }
      } else {
        results.tag_definitions.initialized = true;
        results.tag_definitions.count = DEFAULT_TAG_DEFINITIONS.length;
        console.log(`[initialize-system] Created ${DEFAULT_TAG_DEFINITIONS.length} global tag definitions`);
      }

      // Create global teams (user_id = NULL)
      console.log('[initialize-system] Creating global teams...');
      const teamsWithoutUserId = DEFAULT_TEAMS.map(team => ({
        ...team,
        user_id: null,
      }));

      const { error: teamsError } = await supabase
        .from('teams')
        .insert(teamsWithoutUserId);

      if (teamsError) {
        if (teamsError.code === '23505') {
          console.log('[initialize-system] teams already exist (race condition)');
          results.teams.existed = true;
        } else {
          console.error('[initialize-system] Error creating teams:', teamsError);
        }
      } else {
        results.teams.initialized = true;
        results.teams.count = DEFAULT_TEAMS.length;
        console.log(`[initialize-system] Created ${DEFAULT_TEAMS.length} global teams`);
      }

      // Create global team_functions (user_id = NULL)
      console.log('[initialize-system] Creating global team_functions...');
      const functionsWithoutUserId = DEFAULT_TEAM_FUNCTIONS.map(func => ({
        ...func,
        user_id: null,
      }));

      const { error: functionsError } = await supabase
        .from('team_functions')
        .insert(functionsWithoutUserId);

      if (functionsError) {
        if (functionsError.code === '23505') {
          console.log('[initialize-system] team_functions already exist (race condition)');
          results.team_functions.existed = true;
        } else {
          console.error('[initialize-system] Error creating team_functions:', functionsError);
        }
      } else {
        results.team_functions.initialized = true;
        results.team_functions.count = DEFAULT_TEAM_FUNCTIONS.length;
        console.log(`[initialize-system] Created ${DEFAULT_TEAM_FUNCTIONS.length} global team functions`);
      }
    }

    console.log('[initialize-system] Initialization complete:', results);

    return new Response(
      JSON.stringify({
        success: true,
        message: results.nina_settings.isFirstUser
          ? 'System initialized successfully (first user)'
          : 'User profile initialized (system already configured)',
        results,
      }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      }
    );
  } catch (error) {
    console.error('[initialize-system] Error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
    return new Response(
      JSON.stringify({
        success: false,
        error: errorMessage,
      }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 500,
      }
    );
  }
});
