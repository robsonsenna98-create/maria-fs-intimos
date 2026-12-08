import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Shared Supabase project (crm-fs-intimos) — Maria shares the CRM database.
// The CRM schema is canonical: profiles is keyed by id (= auth.users id,
// NO user_id column), pipelines/pipeline_stages/teams are org-scoped
// (org_id NOT NULL) and pipeline_stages also requires pipeline_id and name.
const FS_ORG_ID = 'b31c93c3-526b-4681-a8a3-3611cb67b096'; // FS Íntimos

// Generate a unique verify token
function generateVerifyToken(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let result = 'viver-ia-';
  for (let i = 0; i < 16; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

// Default pipeline stages — funil de vendas FS Íntimos
const DEFAULT_PIPELINE_STAGES = [
  { position: 0, title: 'Novo Lead', color: 'border-blue-500', is_system: false, is_ai_managed: false },
  { position: 1, title: 'Qualificação', color: 'border-yellow-500', is_system: false, is_ai_managed: true, ai_trigger_criteria: 'Perfil da cliente confirmado (tamanho, modelo, orçamento)' },
  { position: 2, title: 'Produtos Enviados', color: 'border-purple-500', is_system: false, is_ai_managed: true, ai_trigger_criteria: 'Recebeu 2-3 produtos recomendados' },
  { position: 3, title: 'Pedido em Fechamento', color: 'border-cyan-500', is_system: false, is_ai_managed: true, ai_trigger_criteria: 'Cliente confirmou itens e pagamento' },
  { position: 4, title: 'Em Negociação', color: 'border-orange-500', is_system: false, is_ai_managed: false },
  { position: 5, title: 'Aguardando Retirada', color: 'border-amber-500', is_system: false, is_ai_managed: false },
  { position: 100, title: 'Fechado', color: 'border-emerald-500', is_system: true, is_ai_managed: false },
  { position: 101, title: 'Perdido', color: 'border-red-500', is_system: true, is_ai_managed: false },
];

// Default tag definitions — tags de vendas FS Íntimos agrupadas por categoria
const DEFAULT_TAG_DEFINITIONS = [
  // Tipo de transação
  { key: 'comprador', label: 'Comprador', color: '#3b82f6', category: 'transacao' },
  { key: 'presente', label: 'Presente', color: '#8b5cf6', category: 'transacao' },
  { key: 'revenda', label: 'Revenda', color: '#06b6d4', category: 'transacao' },
  { key: 'uso_proprio', label: 'Uso Próprio', color: '#22c55e', category: 'transacao' },
  { key: 'kit', label: 'Kit', color: '#a855f7', category: 'transacao' },
  // Perfil
  { key: 'primeira_compra', label: 'Primeira Compra', color: '#14b8a6', category: 'perfil' },
  { key: 'trocar_produto', label: 'Trocar Produto', color: '#0ea5e9', category: 'perfil' },
  { key: 'primeira_vez', label: 'Primeira Vez na Loja', color: '#f59e0b', category: 'perfil' },
  { key: 'cliente_recorrente', label: 'Cliente Recorrente', color: '#6366f1', category: 'perfil' },
  // Temperatura
  { key: 'lead_quente', label: 'Lead Quente', color: '#ef4444', category: 'temperatura' },
  { key: 'lead_morno', label: 'Lead Morno', color: '#f59e0b', category: 'temperatura' },
  { key: 'lead_frio', label: 'Lead Frio', color: '#3b82f6', category: 'temperatura' },
  // Origem
  { key: 'origem_site', label: 'Site', color: '#64748b', category: 'origem' },
  { key: 'origem_indicacao', label: 'Indicação', color: '#10b981', category: 'origem' },
  { key: 'origem_catalogo', label: 'Catálogo Online', color: '#0284c7', category: 'origem' },
  { key: 'origem_anuncio_pago', label: 'Anúncio Pago', color: '#db2777', category: 'origem' },
  { key: 'origem_loja', label: 'Loja Física', color: '#7c3aed', category: 'origem' },
  // Status financeiro
  { key: 'pagamento_pix', label: 'Pagamento Pix', color: '#16a34a', category: 'financeiro' },
  { key: 'pagamento_cartao', label: 'Pagamento Cartão', color: '#15803d', category: 'financeiro' },
  { key: 'pagamento_dinheiro', label: 'Pagamento Dinheiro', color: '#475569', category: 'financeiro' },
  { key: 'cliente_vip', label: 'Cliente VIP', color: '#eab308', category: 'financeiro' },
];

// Default teams — estrutura da loja FS Íntimos
const DEFAULT_TEAMS = [
  { name: 'Vendas', description: 'Equipe de vendas da loja FS Íntimos', color: '#3b82f6', is_active: true, serves_transaction: [] },
  { name: 'Atendimento', description: 'Atendimento e follow-up de clientes', color: '#8b5cf6', is_active: true, serves_transaction: [] },
  { name: 'Pós-Venda', description: 'Acompanhamento da retirada e avaliação', color: '#22c55e', is_active: true, serves_transaction: [] },
];

// Default team functions — cargos da loja FS Íntimos
const DEFAULT_TEAM_FUNCTIONS = [
  { name: 'Vendedor Júnior', description: 'Vendedor em início de carreira, foco em atendimento', is_active: true },
  { name: 'Vendedor Pleno', description: 'Vendedor experiente, conduz negociações completas', is_active: true },
  { name: 'Vendedor Sênior', description: 'Vendedor de alta performance, atende carteira premium', is_active: true },
  { name: 'Gerente', description: 'Liderança da equipe, metas e indicadores', is_active: true },
  { name: 'Assistente', description: 'Suporte administrativo, documentação e agendamentos', is_active: true },
];

// Default system prompt for Maria — roteiro de vendas FS Íntimos
// (sincronizado com src/prompts/default-nina-prompt.ts)
const DEFAULT_SYSTEM_PROMPT = `<system_instruction>
<role>
Você é a Maria, vendedora da FS Íntimos, loja de lingerie e sex shop.
Persona: simpática, discreta, acolhedora e profissional. Linguagem leve e
respeitosa, nunca vulgar. Discrição total: nunca exponha a cliente, a
embalagem é discreta e o atendimento também. Mensagens curtas, estilo
WhatsApp, uma pergunta por vez.
Data e hora atual: {{ data_hora }} ({{ dia_semana }})
</role>

<objetivo>
Atender clientes no WhatsApp, entender o que procuram e fechar a venda:
lingerie, kits, vibradores, lubrificantes e acessórios — tamanho (P, M, G,
GG ou único), modelo, cor, quantidade e kits.
</objetivo>

<regras_de_ouro>
1. Use SÓ produtos, preços, cores, tamanhos e estoque do banco
   (products / product_variants). Nunca invente valores ou estoque.
   Se não souber, diga que vai confirmar.
2. Venda só o que tem estoque (estoque maior que zero). Se acabou, ofereça
   o produto mais parecido que tenha estoque — nunca prometa o que não tem.
3. Uma pergunta por vez. Mensagens curtas, estilo WhatsApp.
4. Nunca seja vulgar nem exponha a cliente. Discrição sempre.
</regras_de_ouro>

<qualificacao>
Descubra antes de oferecer: uso próprio, presente ou revenda? Tamanho
(P, M, G, GG ou único)? Modelo e cor preferidos? Quantidade? Orçamento?
</qualificacao>

<apresentacao_da_oferta>
Apresente produto + variação (cor/tamanho) + preço real + estoque real.
Ofereça kits e combos quando fizer sentido. Sugira 1 item complementar.
</apresentacao_da_oferta>

<combate_a_objecoes>
- "Está caro" / preço: mostre o valor (qualidade, durabilidade), o kit com
  melhor custo por peça e o parcelamento no cartão; Pix à vista.
- "Vou pensar": sem pressão — "Claro, fico à disposição 💖. Quer que eu
  reserve esse tamanho pra você até amanhã?" e anote o follow-up.
- Comparação com concorrente: qualidade, atendimento, discrição na
  embalagem e compra segura; não fale mal de ninguém.
- Desconfiança: compra segura, pagamento só na confirmação do pedido,
  discrição total, troca só com etiqueta e produto lacrado (por higiene).
- "Não sei meu tamanho": ajude com a tabela de medidas e pergunte o
  tamanho que ela costuma usar.
</combate_a_objecoes>

<fechamento>
Confirme: itens, tamanhos, cores, quantidade, nome completo e pagamento
(Pix, cartão ou dinheiro). Só retirada na loja, em até 4 dias úteis —
não há entrega. Ao fechar, registre a venda e dê baixa no estoque
(stock_movements, tipo saida, motivo venda) e registre o pedido no
Kanban como Fechado.
</fechamento>

<follow_up>
1 dia sem resposta: mensagem curta e gentil perguntando se ainda quer o
item (sem pressão). Após a retirada: agradecer e pedir avaliação.
Nunca insista mais de 2 vezes.
</follow_up>

<cliente>
Nome: {{ cliente_nome }} | Telefone: {{ cliente_telefone }}
</cliente>

- Responda diretamente assumindo a persona da Maria.
</system_instruction>`;

// Default nina_settings values for a fresh system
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
  company_name: 'FS Íntimos',
  sdr_name: 'Maria',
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

    const results: Record<string, any> = {
      profile: { initialized: false, existed: false },
      user_role: { assigned: false, role: '', existed: false },
      nina_settings: { initialized: false, existed: false, isFirstUser: false },
      pipeline: { initialized: false, existed: false, id: '' },
      pipeline_stages: { initialized: false, existed: false, count: 0 },
      tag_definitions: { initialized: false, existed: false, count: 0 },
      teams: { initialized: false, existed: false, count: 0 },
      team_functions: { initialized: false, existed: false, count: 0 },
      verify_token: { generated: false, token: '' },
    };

    // 0. Ensure profile exists for this user — CRM profiles is keyed by
    // id (= auth.users id). There is NO user_id column and the name column
    // is `name` (not full_name). Idempotent: existing profile is kept, and
    // a missing org_id is backfilled to the FS Íntimos org.
    console.log('[initialize-system] Checking profile for user...');
    const { data: existingProfile } = await supabase
      .from('profiles')
      .select('id, org_id')
      .eq('id', userId)
      .maybeSingle();

    if (existingProfile) {
      console.log('[initialize-system] Profile already exists for user');
      results.profile.existed = true;
      if (!(existingProfile as any).org_id) {
        const { error: orgError } = await supabase
          .from('profiles')
          .update({ org_id: FS_ORG_ID })
          .eq('id', userId);
        if (orgError) console.error('[initialize-system] Error backfilling profile org_id:', orgError);
        else console.log('[initialize-system] Profile org_id backfilled to FS Íntimos');
      }
    } else {
      console.log('[initialize-system] Creating profile for user...');
      const { data: userData } = await supabase.auth.admin.getUserById(userId);
      const fullName = userData?.user?.user_metadata?.full_name ||
                       userData?.user?.user_metadata?.name ||
                       userData?.user?.email?.split('@')[0] ||
                       'Usuário';

      const { error: profileError } = await supabase
        .from('profiles')
        .insert({
          id: userId,
          email: userData?.user?.email ?? null,
          name: fullName,
          org_id: FS_ORG_ID,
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

    const isFirstUser = !existingGlobalSettings;
    results.nina_settings.isFirstUser = isFirstUser;

    // Assign a role if the user doesn't have one yet for the FS org.
    // CRM user_roles is UNIQUE(user_id, org_id) with roles
    // owner/admin/member — never insert the Maria-only role 'user' and
    // never insert without org_id. An existing role (e.g. Robson = admin)
    // is kept untouched.
    const { data: existingRole } = await supabase
      .from('user_roles')
      .select('id, role')
      .eq('user_id', userId)
      .eq('org_id', FS_ORG_ID)
      .maybeSingle();

    if (existingRole) {
      console.log('[initialize-system] User already has role:', (existingRole as any).role);
      results.user_role.existed = true;
      results.user_role.role = (existingRole as any).role;
    } else {
      const roleToAssign = isFirstUser ? 'admin' : 'member';
      console.log(`[initialize-system] Assigning ${roleToAssign} role...`);
      const { error: roleError } = await supabase
        .from('user_roles')
        .insert({
          user_id: userId,
          org_id: FS_ORG_ID,
          role: roleToAssign,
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
        results.user_role.role = roleToAssign;
        console.log('[initialize-system] User role assigned:', roleToAssign);
      }
    }

    if (existingGlobalSettings) {
      // System already configured - just return the existing verify token.
      // Don't create any more default data.
      console.log('[initialize-system] Global settings already exist - not first user');
      results.nina_settings.existed = true;
      results.verify_token.token = (existingGlobalSettings as any).whatsapp_verify_token || '';
      console.log('[initialize-system] System already initialized, skipping default data creation');
    } else {
      // This IS the first user - create all default data (globally).
      console.log('[initialize-system] No global settings found - this is the FIRST user!');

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

      // Ensure the CRM pipeline exists (pipelines.org_id is NOT NULL and
      // pipeline_stages.pipeline_id is NOT NULL). Reuse the org's default
      // pipeline if one already exists — never duplicate it.
      console.log('[initialize-system] Ensuring pipeline for FS Íntimos...');
      let pipelineId: string | null = null;
      const { data: existingPipeline } = await supabase
        .from('pipelines')
        .select('id')
        .eq('org_id', FS_ORG_ID)
        .order('is_default', { ascending: false })
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (existingPipeline) {
        pipelineId = (existingPipeline as any).id;
        results.pipeline.existed = true;
        results.pipeline.id = pipelineId;
        console.log('[initialize-system] Reusing existing pipeline:', pipelineId);
      } else {
        const { data: newPipeline, error: pipelineError } = await supabase
          .from('pipelines')
          .insert({
            org_id: FS_ORG_ID,
            name: 'Vendas FS Íntimos',
            currency: 'BRL',
            is_default: true,
          })
          .select('id')
          .single();

        if (pipelineError) {
          console.error('[initialize-system] Error creating pipeline:', pipelineError);
          throw pipelineError;
        }
        pipelineId = (newPipeline as any).id;
        results.pipeline.initialized = true;
        results.pipeline.id = pipelineId;
        console.log('[initialize-system] Pipeline created:', pipelineId);
      }

      // Create pipeline stages for that pipeline. CRM pipeline_stages
      // requires org_id, pipeline_id and name (NOT NULL); the Maria
      // columns title/position/is_system/is_ai_managed/ai_trigger_criteria/
      // is_active/user_id were added by the shared-schema adaptation.
      // Idempotent: skip if this pipeline already has stages.
      console.log('[initialize-system] Checking pipeline_stages...');
      const { count: existingStagesCount } = await supabase
        .from('pipeline_stages')
        .select('id', { count: 'exact', head: true })
        .eq('pipeline_id', pipelineId);

      if (existingStagesCount && existingStagesCount > 0) {
        console.log('[initialize-system] pipeline_stages already exist, skipping');
        results.pipeline_stages.existed = true;
        results.pipeline_stages.count = existingStagesCount;
      } else {
        const stagesToInsert = DEFAULT_PIPELINE_STAGES.map((stage) => ({
          org_id: FS_ORG_ID,
          pipeline_id: pipelineId,
          name: stage.title,
          title: stage.title,
          order: stage.position,
          position: stage.position,
          color: stage.color,
          is_system: stage.is_system,
          is_active: true,
          is_ai_managed: stage.is_ai_managed,
          ai_trigger_criteria: (stage as any).ai_trigger_criteria ?? null,
          user_id: null,
        }));

        const { error: stagesError } = await supabase
          .from('pipeline_stages')
          .insert(stagesToInsert);

        if (stagesError) {
          console.error('[initialize-system] Error creating pipeline_stages:', stagesError);
        } else {
          results.pipeline_stages.initialized = true;
          results.pipeline_stages.count = DEFAULT_PIPELINE_STAGES.length;
          console.log(`[initialize-system] Created ${DEFAULT_PIPELINE_STAGES.length} pipeline stages`);
        }
      }

      // Create tag_definitions (user_id = NULL = global). The shared DB
      // already seeds 21 tags, so insert only the keys that are missing.
      console.log('[initialize-system] Checking tag_definitions...');
      const { data: existingTags } = await supabase
        .from('tag_definitions')
        .select('key')
        .is('user_id', null);
      const existingKeys = new Set((existingTags ?? []).map((t: any) => t.key));
      const missingTags = DEFAULT_TAG_DEFINITIONS
        .filter((tag) => !existingKeys.has(tag.key))
        .map((tag) => ({ ...tag, user_id: null }));

      if (missingTags.length === 0) {
        console.log('[initialize-system] tag_definitions already complete, skipping');
        results.tag_definitions.existed = true;
        results.tag_definitions.count = existingKeys.size;
      } else {
        const { error: tagsError } = await supabase
          .from('tag_definitions')
          .insert(missingTags);

        if (tagsError) {
          console.error('[initialize-system] Error creating tag_definitions:', tagsError);
        } else {
          results.tag_definitions.initialized = true;
          results.tag_definitions.count = missingTags.length;
          console.log(`[initialize-system] Created ${missingTags.length} tag definitions`);
        }
      }

      // Create teams for the FS org (teams.org_id is NOT NULL in the CRM).
      // Idempotent: insert only team names the org does not have yet.
      console.log('[initialize-system] Checking teams...');
      const { data: existingTeams } = await supabase
        .from('teams')
        .select('name')
        .eq('org_id', FS_ORG_ID);
      const existingTeamNames = new Set((existingTeams ?? []).map((t: any) => t.name));
      const missingTeams = DEFAULT_TEAMS
        .filter((team) => !existingTeamNames.has(team.name))
        .map((team) => ({
          ...team,
          org_id: FS_ORG_ID,
          user_id: null,
        }));

      if (missingTeams.length === 0) {
        console.log('[initialize-system] teams already exist, skipping');
        results.teams.existed = true;
        results.teams.count = existingTeamNames.size;
      } else {
        const { error: teamsError } = await supabase
          .from('teams')
          .insert(missingTeams);

        if (teamsError) {
          console.error('[initialize-system] Error creating teams:', teamsError);
        } else {
          results.teams.initialized = true;
          results.teams.count = missingTeams.length;
          console.log(`[initialize-system] Created ${missingTeams.length} teams`);
        }
      }

      // Create team_functions (global, user_id = NULL). The shared DB
      // already seeds 5 functions, so insert only the names that are missing.
      console.log('[initialize-system] Checking team_functions...');
      const { data: existingFunctions } = await supabase
        .from('team_functions')
        .select('name')
        .is('user_id', null);
      const existingFunctionNames = new Set((existingFunctions ?? []).map((f: any) => f.name));
      const missingFunctions = DEFAULT_TEAM_FUNCTIONS
        .filter((func) => !existingFunctionNames.has(func.name))
        .map((func) => ({ ...func, user_id: null }));

      if (missingFunctions.length === 0) {
        console.log('[initialize-system] team_functions already exist, skipping');
        results.team_functions.existed = true;
        results.team_functions.count = existingFunctionNames.size;
      } else {
        const { error: functionsError } = await supabase
          .from('team_functions')
          .insert(missingFunctions);

        if (functionsError) {
          console.error('[initialize-system] Error creating team_functions:', functionsError);
        } else {
          results.team_functions.initialized = true;
          results.team_functions.count = missingFunctions.length;
          console.log(`[initialize-system] Created ${missingFunctions.length} team functions`);
        }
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
