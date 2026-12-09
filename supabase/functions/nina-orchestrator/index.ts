import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  checkFreeBusy,
  createCalendarEvent,
  deleteCalendarEvent,
  getAccessTokenForMember,
  patchCalendarEvent,
} from "../_shared/google.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Provedor de IA: Google Gemini direto (endpoint compatível com OpenAI).
// A chave é o segredo de edge function GEMINI_API_KEY (nunca hardcode).
const GEMINI_AI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const ELEVENLABS_API_URL = "https://api.elevenlabs.io/v1/text-to-speech";

// Tool definition for appointment creation
const createAppointmentTool = {
  type: "function",
  function: {
    name: "create_appointment",
    description: "Criar um agendamento/reunião/demo para o cliente. Use quando o cliente solicitar agendar algo, confirmar uma data/horário para reunião, demo ou suporte.",
    parameters: {
      type: "object",
      properties: {
        title: { 
          type: "string", 
          description: "Título do agendamento (ex: 'Demo do Produto', 'Reunião de Kickoff', 'Suporte Técnico')" 
        },
        date: { 
          type: "string", 
          description: "Data no formato YYYY-MM-DD. Use a data mencionada pelo cliente." 
        },
        time: { 
          type: "string", 
          description: "Horário no formato HH:MM (24h). Ex: '14:00', '09:30'" 
        },
        duration: { 
          type: "number", 
          description: "Duração em minutos. Padrão: 60. Opções comuns: 15, 30, 45, 60, 90, 120" 
        },
        type: { 
          type: "string", 
          enum: ["demo", "meeting", "support", "followup"],
          description: "Tipo do agendamento: demo (demonstração), meeting (reunião geral), support (suporte técnico), followup (acompanhamento)" 
        },
        description: { 
          type: "string", 
          description: "Descrição ou pauta da reunião. Resuma o que será discutido." 
        }
      },
      required: ["title", "date", "time", "type"]
    }
  }
};

// Tool definition for rescheduling appointments
const rescheduleAppointmentTool = {
  type: "function",
  function: {
    name: "reschedule_appointment",
    description: "Reagendar um agendamento existente do cliente. Use quando o cliente pedir para mudar a data ou horário de um agendamento já existente.",
    parameters: {
      type: "object",
      properties: {
        new_date: { 
          type: "string", 
          description: "Nova data no formato YYYY-MM-DD" 
        },
        new_time: { 
          type: "string", 
          description: "Novo horário no formato HH:MM (24h). Ex: '14:00', '09:30'" 
        },
        reason: { 
          type: "string", 
          description: "Motivo do reagendamento (opcional)" 
        }
      },
      required: ["new_date", "new_time"]
    }
  }
};

// Tool definition for canceling appointments
const cancelAppointmentTool = {
  type: "function",
  function: {
    name: "cancel_appointment",
    description: "Cancelar um agendamento existente do cliente. Use quando o cliente pedir para cancelar ou desmarcar um agendamento.",
    parameters: {
      type: "object",
      properties: {
        reason: {
          type: "string",
          description: "Motivo do cancelamento"
        }
      },
      required: []
    }
  }
};

// ---------------------------------------------------------------------------
// Tools de produtos FS Íntimos: recomendação do catálogo do CRM e baixa de
// estoque na venda. O banco é o Supabase compartilhado do CRM (crm-fs-intimos):
// public.products + public.product_variants + public.stock_movements, com
// org_id da FS Íntimos. NÃO existe mais ferramenta de imóveis/visita.
// ---------------------------------------------------------------------------

const FS_ORG_ID = 'b31c93c3-526b-4681-a8a3-3611cb67b096'; // FS Íntimos (CRM)

const recommendProductsTool = {
  type: "function",
  function: {
    name: "recommend_products",
    description: "Buscar produtos da FS Íntimos no catálogo do CRM que casam com o perfil da cliente e enviá-los como recomendação. Use APÓS ter perfil mínimo (categoria, tamanho/cor OU faixa de preço). Só retorna variações COM estoque (estoque > 0). Nunca invente preço ou estoque.",
    parameters: {
      type: "object",
      properties: {
        category: {
          type: "string",
          enum: ["lingerie", "kits", "vibradores", "lubrificantes", "acessorios"],
          description: "Categoria do produto buscado"
        },
        search: {
          type: "string",
          description: "Termo de busca no nome do produto (ex: 'calcinha renda', 'vibrador', 'kit')"
        },
        size: {
          type: "string",
          description: "Tamanho desejado (P, M, G, GG ou Único)"
        },
        color: {
          type: "string",
          description: "Cor desejada (ex: Vermelho, Rosa, Preto)"
        },
        budget_max: {
          type: "number",
          description: "Teto de orçamento em BRL (preço da variação)"
        },
        budget_min: {
          type: "number",
          description: "Piso de orçamento em BRL (opcional)"
        },
        limit: {
          type: "number",
          description: "Quantidade máxima de produtos recomendados (default 3, máx 5)"
        }
      },
      required: []
    }
  }
};

const registerSaleTool = {
  type: "function",
  function: {
    name: "register_sale",
    description: "Dar baixa no estoque de uma venda fechada. Use SÓ depois que a cliente confirmou o pedido (itens, tamanhos, cores, quantidade, nome e pagamento). Insere em stock_movements tipo 'saida' — a trigger do CRM atualiza o estoque da variação e REJEITA a venda se o saldo ficar negativo. Nunca chame sem confirmação da cliente.",
    parameters: {
      type: "object",
      properties: {
        variant_id: {
          type: "string",
          description: "UUID da variação vendida (cor + tamanho), vindo da recomendação"
        },
        quantity: {
          type: "number",
          description: "Quantidade vendida (inteiro, maior que zero)"
        }
      },
      required: ["variant_id", "quantity"]
    }
  }
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const geminiApiKey = Deno.env.get('GEMINI_API_KEY');
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    if (!geminiApiKey) {
      throw new Error('GEMINI_API_KEY não está configurada. A IA não funcionará.');
    }

    console.log('[Maria] Starting orchestration...');

    // Claim batch of messages to process
    const { data: queueItems, error: claimError } = await supabase
      .rpc('claim_nina_processing_batch', { p_limit: 10 });

    if (claimError) {
      console.error('[Maria] Error claiming batch:', claimError);
      throw claimError;
    }

    if (!queueItems || queueItems.length === 0) {
      console.log('[Maria] No messages to process');
      return new Response(JSON.stringify({ processed: 0 }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    console.log(`[Maria] Processing ${queueItems.length} messages`);

    let processed = 0;

    for (const item of queueItems) {
      try {
        // Get user_id from conversation to fetch correct settings
        const { data: conversation } = await supabase
          .from('conversations')
          .select('user_id')
          .eq('id', item.conversation_id)
          .single();

        if (!conversation) {
          console.log('[Maria] Conversation not found:', item.conversation_id);
          await supabase
            .from('nina_processing_queue')
            .update({ 
              status: 'failed', 
              processed_at: new Date().toISOString(),
              error_message: 'Conversation not found'
            })
            .eq('id', item.id);
          continue;
        }

        // Buscar settings com fallback triplo (user_id → global → any)
        let settings = null;
        
        // 1. Tentar buscar por user_id da conversa
        if (conversation.user_id) {
          const { data: userSettings } = await supabase
            .from('nina_settings')
            .select('*')
            .eq('user_id', conversation.user_id)
            .maybeSingle();
          settings = userSettings;
          if (settings) {
            console.log('[Maria] Found settings for user:', conversation.user_id);
          }
        }
        
        // 2. Se não encontrou, tentar buscar global (user_id is null)
        if (!settings) {
          console.log('[Maria] No user-specific settings, trying global...');
          const { data: globalSettings } = await supabase
            .from('nina_settings')
            .select('*')
            .is('user_id', null)
            .maybeSingle();
          settings = globalSettings;
          if (settings) {
            console.log('[Maria] Found global settings (user_id is null)');
          }
        }
        
        // 3. Último fallback: buscar qualquer settings existente
        if (!settings) {
          console.log('[Maria] No global settings, fetching any available...');
          const { data: anySettings } = await supabase
            .from('nina_settings')
            .select('*')
            .limit(1)
            .maybeSingle();
          settings = anySettings;
          if (settings) {
            console.log('[Maria] Using fallback settings from:', settings.id);
          }
        }

        // Use default settings if nothing found
        const effectiveSettings = settings || {
          is_active: true,
          auto_response_enabled: true,
          system_prompt_override: null,
          ai_model_mode: 'flash',
          response_delay_min: 1000,
          response_delay_max: 3000,
          message_breaking_enabled: false,
          audio_response_enabled: false,
          elevenlabs_api_key: null,
          ai_scheduling_enabled: true,
          user_id: conversation.user_id
        };
        
        if (!settings) {
          console.log('[Maria] No settings found in database, using hardcoded defaults');
        }

        // Check if Maria is active for this user
        if (!effectiveSettings.is_active) {
          console.log('[Maria] Maria is disabled for user:', conversation.user_id);
          await supabase
            .from('nina_processing_queue')
            .update({ 
              status: 'completed', 
              processed_at: new Date().toISOString(),
              error_message: 'Maria disabled for this user'
            })
            .eq('id', item.id);
          continue;
        }

        // Use default prompt if not configured
        const systemPrompt = effectiveSettings.system_prompt_override || getDefaultSystemPrompt();
        
        console.log('[Maria] Processing with settings:', {
          is_active: effectiveSettings.is_active,
          auto_response_enabled: effectiveSettings.auto_response_enabled,
          ai_model_mode: effectiveSettings.ai_model_mode,
          has_system_prompt: !!effectiveSettings.system_prompt_override,
          has_whatsapp_config: !!effectiveSettings.whatsapp_phone_number_id,
          has_elevenlabs: !!effectiveSettings.elevenlabs_api_key,
        });
        
        await processQueueItem(supabase, geminiApiKey, item, systemPrompt, effectiveSettings);
        
        // Mark as completed
        await supabase
          .from('nina_processing_queue')
          .update({ 
            status: 'completed', 
            processed_at: new Date().toISOString() 
          })
          .eq('id', item.id);
        
        processed++;
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        console.error(`[Maria] Error processing item ${item.id}:`, error);
        
        // Mark as failed with retry
        const newRetryCount = (item.retry_count || 0) + 1;
        const shouldRetry = newRetryCount < 3;
        
        await supabase
          .from('nina_processing_queue')
          .update({ 
            status: shouldRetry ? 'pending' : 'failed',
            retry_count: newRetryCount,
            error_message: errorMessage,
            scheduled_for: shouldRetry 
              ? new Date(Date.now() + newRetryCount * 30000).toISOString() 
              : null
          })
          .eq('id', item.id);
      }
    }

    console.log(`[Maria] Processed ${processed}/${queueItems.length} messages`);

    return new Response(JSON.stringify({ processed, total: queueItems.length }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });

  } catch (error) {
    console.error('[Maria] Orchestrator error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ error: errorMessage }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});

// Generate audio using ElevenLabs
async function generateAudioElevenLabs(settings: any, text: string): Promise<ArrayBuffer | null> {
  if (!settings.elevenlabs_api_key) {
    console.log('[Maria] ElevenLabs API key not configured');
    return null;
  }

  try {
    const voiceId = settings.elevenlabs_voice_id || '33B4UnXyTNbgLmdEDh5P'; // Keren - Young Brazilian Female
    const model = settings.elevenlabs_model || 'eleven_turbo_v2_5';

    console.log('[Maria] Generating audio with ElevenLabs, voice:', voiceId);

    const response = await fetch(`${ELEVENLABS_API_URL}/${voiceId}`, {
      method: 'POST',
      headers: {
        'xi-api-key': settings.elevenlabs_api_key,
        'Content-Type': 'application/json',
        'Accept': 'audio/mpeg'
      },
      body: JSON.stringify({
        text,
        model_id: model,
        voice_settings: {
          stability: settings.elevenlabs_stability || 0.75,
          similarity_boost: settings.elevenlabs_similarity_boost || 0.80,
          style: settings.elevenlabs_style || 0.30,
          use_speaker_boost: settings.elevenlabs_speaker_boost !== false
        }
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('[Maria] ElevenLabs error:', response.status, errorText);
      return null;
    }

    return await response.arrayBuffer();
  } catch (error) {
    console.error('[Maria] Error generating audio:', error);
    return null;
  }
}

// Upload audio to Supabase Storage
async function uploadAudioToStorage(
  supabase: any, 
  audioBuffer: ArrayBuffer, 
  conversationId: string
): Promise<string | null> {
  try {
    const fileName = `${conversationId}/${Date.now()}.mp3`;
    
    const { data, error } = await supabase.storage
      .from('audio-messages')
      .upload(fileName, audioBuffer, {
        contentType: 'audio/mpeg',
        cacheControl: '3600'
      });

    if (error) {
      console.error('[Maria] Error uploading audio:', error);
      return null;
    }

    // Get public URL
    const { data: urlData } = supabase.storage
      .from('audio-messages')
      .getPublicUrl(fileName);

    console.log('[Maria] Audio uploaded:', urlData.publicUrl);
    return urlData.publicUrl;
  } catch (error) {
    console.error('[Maria] Error uploading audio to storage:', error);
    return null;
  }
}

// Create appointment from AI tool call
// Helper function to parse time string to minutes
function parseTimeToMinutes(timeStr: string): number {
  const [hours, minutes] = timeStr.split(':').map(Number);
  return hours * 60 + minutes;
}

async function createAppointmentFromAI(
  supabase: any,
  contactId: string,
  conversationId: string,
  userId: string | null,
  args: {
    title: string;
    date: string;
    time: string;
    duration?: number;
    type: 'demo' | 'meeting' | 'support' | 'followup';
    description?: string;
  }
): Promise<any> {
  console.log('[Maria] Creating appointment from AI:', args, 'for user:', userId);
  
  // Validate date is not in the past
  const appointmentDate = new Date(`${args.date}T${args.time}:00`);
  const now = new Date();
  
  if (appointmentDate < now) {
    console.log('[Maria] Attempted to create appointment in the past, skipping');
    return { error: 'date_in_past' };
  }
  
  // Check for time conflicts (only for this user's appointments)
  const query = supabase
    .from('appointments')
    .select('id, time, duration, title')
    .eq('date', args.date)
    .eq('status', 'scheduled');
  
  if (userId) {
    query.eq('user_id', userId);
  }
  
  const { data: existingAppointments } = await query;
  
  const requestedStart = parseTimeToMinutes(args.time);
  const requestedDuration = args.duration || 60;
  const requestedEnd = requestedStart + requestedDuration;
  
  for (const existing of existingAppointments || []) {
    const existingStart = parseTimeToMinutes(existing.time);
    const existingEnd = existingStart + (existing.duration || 60);
    
    // Check for overlap: new appointment starts before existing ends AND new appointment ends after existing starts
    if (requestedStart < existingEnd && requestedEnd > existingStart) {
      console.log('[Maria] Time conflict detected with appointment:', existing.id);
      return { 
        error: 'time_conflict', 
        conflictWith: existing.time,
        conflictTitle: existing.title 
      };
    }
  }
  
  const insertData: any = {
    title: args.title,
    date: args.date,
    time: args.time,
    duration: args.duration || 60,
    type: args.type,
    description: args.description || null,
    contact_id: contactId,
    status: 'scheduled',
    metadata: {
      source: 'nina_ai',
      conversation_id: conversationId,
      created_at_conversation: new Date().toISOString()
    }
  };
  
  // Add user_id if available (for RLS compliance)
  if (userId) {
    insertData.user_id = userId;
  }
  
  const { data, error } = await supabase
    .from('appointments')
    .insert(insertData)
    .select()
    .single();

  if (error) {
    console.error('[Maria] Error creating appointment:', error);
    return { error: error.message };
  }

  console.log('[Maria] Appointment created successfully:', data.id);
  return data;
}

// Reschedule an existing appointment
async function rescheduleAppointmentFromAI(
  supabase: any,
  contactId: string,
  userId: string | null,
  args: {
    new_date: string;
    new_time: string;
    reason?: string;
  }
): Promise<any> {
  console.log('[Maria] Rescheduling appointment for contact:', contactId, 'user:', userId, args);
  
  // Find the most recent scheduled appointment for this contact
  const query = supabase
    .from('appointments')
    .select('*')
    .eq('contact_id', contactId)
    .eq('status', 'scheduled')
    .order('date', { ascending: true })
    .order('time', { ascending: true })
    .limit(1);
  
  if (userId) {
    query.eq('user_id', userId);
  }
  
  const { data: existingAppointments } = await query;
  
  if (!existingAppointments || existingAppointments.length === 0) {
    console.log('[Maria] No appointment found to reschedule');
    return { error: 'no_appointment_found' };
  }
  
  const appointment = existingAppointments[0];
  
  // Validate new date is not in the past
  const newAppointmentDate = new Date(`${args.new_date}T${args.new_time}:00`);
  const now = new Date();
  
  if (newAppointmentDate < now) {
    console.log('[Maria] Attempted to reschedule to a past date');
    return { error: 'date_in_past' };
  }
  
  // Check for conflicts at new time (only for this user's appointments)
  const conflictQuery = supabase
    .from('appointments')
    .select('id, time, duration, title')
    .eq('date', args.new_date)
    .eq('status', 'scheduled')
    .neq('id', appointment.id);
  
  if (userId) {
    conflictQuery.eq('user_id', userId);
  }
  
  const { data: conflictingAppointments } = await conflictQuery;
  
  const requestedStart = parseTimeToMinutes(args.new_time);
  const requestedEnd = requestedStart + (appointment.duration || 60);
  
  for (const existing of conflictingAppointments || []) {
    const existingStart = parseTimeToMinutes(existing.time);
    const existingEnd = existingStart + (existing.duration || 60);
    
    if (requestedStart < existingEnd && requestedEnd > existingStart) {
      console.log('[Maria] Time conflict detected at new time');
      return { 
        error: 'time_conflict', 
        conflictWith: existing.time,
        conflictTitle: existing.title 
      };
    }
  }
  
  // Sincroniza Google Calendar se appointment foi criado com um membro da equipe conectado.
  const googleEventId = appointment.metadata?.google_event_id as string | null;
  const assignedAgentId = appointment.metadata?.assigned_team_member_id as string | null;
  const newDuration = appointment.duration || 60;
  let googleSyncStatus: string | null = null;

  if (googleEventId && assignedAgentId) {
    try {
      const tokenInfo = await getAccessTokenForMember(supabase, assignedAgentId);
      if (tokenInfo?.token) {
        const tz = tokenInfo.member?.google_timezone || 'America/Sao_Paulo';
        const calId = appointment.metadata?.google_calendar_id ||
          tokenInfo.member?.google_calendar_id || 'primary';
        const endTime = addMinutesToTime(args.new_time, newDuration);

        // FreeBusy no novo slot (ignora o próprio evento — Google considera, mas para
        // simplicidade reusamos checkFreeBusy: o overlap consigo mesmo pode aparecer.
        // Aceitável: o reschedule pra mesmo horário não dispara essa função na prática.)
        const timeMinIso = new Date(`${args.new_date}T${args.new_time}:00`).toISOString();
        const timeMaxIso = new Date(`${args.new_date}T${endTime}:00`).toISOString();
        try {
          const busy = await checkFreeBusy(tokenInfo.token, calId, timeMinIso, timeMaxIso, tz);
          if (busy) {
            return { error: 'time_conflict', conflictWith: args.new_time };
          }
        } catch (e) {
          console.warn('[Maria] reschedule freeBusy warning:', (e as Error).message);
        }

        await patchCalendarEvent(tokenInfo.token, calId, googleEventId, {
          start: { dateTime: buildIsoWithOffset(args.new_date, args.new_time, tz), timeZone: tz },
          end: { dateTime: buildIsoWithOffset(args.new_date, endTime, tz), timeZone: tz },
        });
        googleSyncStatus = 'patched';
      } else {
        googleSyncStatus = 'token_unavailable';
      }
    } catch (e) {
      console.warn('[Maria] Google patchCalendarEvent falhou (prosseguindo com UPDATE local):', (e as Error).message);
      googleSyncStatus = `error:${(e as Error).message.slice(0, 80)}`;
    }
  }

  // Update the appointment
  const { data, error } = await supabase
    .from('appointments')
    .update({
      date: args.new_date,
      time: args.new_time,
      metadata: {
        ...appointment.metadata,
        rescheduled_at: new Date().toISOString(),
        rescheduled_reason: args.reason || null,
        previous_date: appointment.date,
        previous_time: appointment.time,
        google_sync_reschedule: googleSyncStatus,
      }
    })
    .eq('id', appointment.id)
    .select()
    .single();

  if (error) {
    console.error('[Maria] Error rescheduling appointment:', error);
    return { error: error.message };
  }

  console.log('[Maria] Appointment rescheduled successfully:', data.id);
  return { ...data, previous_date: appointment.date, previous_time: appointment.time };
}

// Cancel an existing appointment
async function cancelAppointmentFromAI(
  supabase: any,
  contactId: string,
  userId: string | null,
  args: {
    reason?: string;
  }
): Promise<any> {
  console.log('[Maria] Canceling appointment for contact:', contactId, 'user:', userId);
  
  // Find the most recent scheduled appointment for this contact
  const query = supabase
    .from('appointments')
    .select('*')
    .eq('contact_id', contactId)
    .eq('status', 'scheduled')
    .order('date', { ascending: true })
    .order('time', { ascending: true })
    .limit(1);
  
  if (userId) {
    query.eq('user_id', userId);
  }
  
  const { data: existingAppointments } = await query;
  
  if (!existingAppointments || existingAppointments.length === 0) {
    console.log('[Maria] No appointment found to cancel');
    return { error: 'no_appointment_found' };
  }
  
  const appointment = existingAppointments[0];

  // Sincroniza Google Calendar (best-effort, não bloqueia o cancelamento local).
  const googleEventId = appointment.metadata?.google_event_id as string | null;
  const assignedAgentId = appointment.metadata?.assigned_team_member_id as string | null;
  let googleSyncStatus: string | null = null;
  if (googleEventId && assignedAgentId) {
    try {
      const tokenInfo = await getAccessTokenForMember(supabase, assignedAgentId);
      if (tokenInfo?.token) {
        const calId = appointment.metadata?.google_calendar_id ||
          tokenInfo.member?.google_calendar_id || 'primary';
        await deleteCalendarEvent(tokenInfo.token, calId, googleEventId);
        googleSyncStatus = 'deleted';
      } else {
        googleSyncStatus = 'token_unavailable';
      }
    } catch (e) {
      console.warn('[Maria] Google deleteCalendarEvent falhou (cancel prossegue local):', (e as Error).message);
      googleSyncStatus = `error:${(e as Error).message.slice(0, 80)}`;
    }
  }

  // Update status to cancelled
  const { data, error } = await supabase
    .from('appointments')
    .update({
      status: 'cancelled',
      metadata: {
        ...appointment.metadata,
        cancelled_at: new Date().toISOString(),
        cancelled_reason: args.reason || null,
        cancelled_by: 'nina_ai',
        google_sync_cancel: googleSyncStatus,
      }
    })
    .eq('id', appointment.id)
    .select()
    .single();

  if (error) {
    console.error('[Maria] Error canceling appointment:', error);
    return { error: error.message };
  }

  console.log('[Maria] Appointment cancelled successfully:', data.id);
  return data;
}

// ---------------------------------------------------------------------------
// Handlers de produtos FS Íntimos (banco compartilhado do CRM)
// ---------------------------------------------------------------------------

function formatBRL(value: number | null | undefined): string {
  if (value === null || value === undefined) return '0';
  return Number(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function pluralOpcoes(n: number): string {
  return n === 1 ? '1 opção' : `${n} opções`;
}

function pluralCasam(n: number): string {
  return n === 1 ? 'que casa' : 'que casam';
}

// Uma variação do catálogo, com preço e estoque reais.
function formatVariantLine(v: any): string {
  return `• ${v.cor} · ${v.tamanho} — R$ ${formatBRL(v.preco)} (${v.estoque} em estoque)`;
}

// Bloco rico de UM produto — nome, categoria, preço, variações em estoque.
function formatProductBlock(p: any): string {
  const variants = (p.variants || []).filter((v: any) => Number(v.estoque) > 0);
  const lines = [`*${p.nome}* — R$ ${formatBRL(p.preco)}`];
  if (p.categoria_nome) lines.push(`📂 ${p.categoria_nome}`);
  if (variants.length > 0) lines.push(...variants.slice(0, 6).map(formatVariantLine));
  return lines.join('\n');
}

function buildProductCaption(p: any): string {
  return formatProductBlock(p);
}

// Query de produtos com estoque: junta products + variants, filtra por org da
// FS Íntimos e só traz variações com estoque > 0.
async function queryProductsWithStock(supabase: any, args: any, opts: { ignoreSize?: boolean; ignoreBudget?: boolean } = {}, limit: number) {
  let query = supabase
    .from('products')
    .select('id, nome, descricao, preco, foto_url, material, categoria_id, categoria:product_categories(nome, slug)')
    .eq('org_id', FS_ORG_ID)
    .eq('ativo', true)
    .order('nome')
    .limit(20);

  if (args.category) {
    const { data: cat } = await supabase.from('product_categories').select('id').eq('org_id', FS_ORG_ID).eq('slug', args.category).maybeSingle();
    if (cat) query = query.eq('categoria_id', cat.id);
  }
  if (args.search) query = query.ilike('nome', `%${args.search}%`);
  if (!opts.ignoreBudget) {
    if (typeof args.budget_max === 'number') query = query.lte('preco', args.budget_max);
    if (typeof args.budget_min === 'number') query = query.gte('preco', args.budget_min);
  }
  const { data: products, error } = await query;
  if (error || !products) return { products: [], error };
  const ids = products.map((p: any) => p.id);
  let vq = supabase
    .from('product_variants')
    .select('id, produto_id, cor, tamanho, sku, preco, estoque')
    .eq('org_id', FS_ORG_ID)
    .in('produto_id', ids)
    .gt('estoque', 0);
  if (!opts.ignoreSize && args.size) vq = vq.eq('tamanho', args.size);
  if (args.color) vq = vq.ilike('cor', `%${args.color}%`);
  const { data: variants } = await vq;
  const byProduct = new Map<string, any[]>();
  (variants || []).forEach((v: any) => {
    const arr = byProduct.get(v.produto_id) || [];
    arr.push(v);
    byProduct.set(v.produto_id, arr);
  });
  const withStock = products
    .map((p: any) => ({
      ...p,
      categoria_nome: (p.categoria as any)?.nome || null,
      variants: byProduct.get(p.id) || [],
    }))
    .filter((p: any) => p.variants.length > 0)
    .slice(0, limit);
  return { products: withStock, error: null };
}

async function handleRecommendProducts(
  supabase: any,
  contactId: string,
  conversationId: string,
  args: any
) {
  const limit = Math.min(Math.max(Number(args.limit) || 3, 1), 5);

  // Tentativa 1: estrita (todos os filtros, só com estoque).
  let { products, error } = await queryProductsWithStock(supabase, args, {}, limit);
  if (error) {
    console.error('[Maria] Error querying products:', error);
    return { error: error.message };
  }
  let isAlternative = false;
  let relaxedFilters: string[] = [];

  // Cascata de relaxamento: tamanho, depois orçamento, depois tudo.
  if (products.length === 0 && args.size) {
    const r = await queryProductsWithStock(supabase, args, { ignoreSize: true }, limit);
    if (r.products.length > 0) { products = r.products; isAlternative = true; relaxedFilters.push('tamanho'); }
  }
  if (products.length === 0 && (typeof args.budget_max === 'number' || typeof args.budget_min === 'number')) {
    const r = await queryProductsWithStock(supabase, args, { ignoreSize: true, ignoreBudget: true }, limit);
    if (r.products.length > 0) { products = r.products; isAlternative = true; relaxedFilters.push('orçamento'); }
  }
  if (products.length === 0) {
    const r = await queryProductsWithStock(supabase, {}, { ignoreSize: true, ignoreBudget: true }, limit);
    if (r.products.length > 0) { products = r.products; isAlternative = true; relaxedFilters.push('todos os critérios'); }
  }
  if (products.length === 0) return { error: 'no_match', products: [] };

  // Produtos com foto vão como image+caption; sem foto, bloco inline no texto.
  const baseTs = Date.now();
  const photoRows: any[] = [];
  const withoutPhoto: any[] = [];
  let staggerIndex = 0;
  for (const p of products.slice(0, 3)) {
    const photoUrl = p.foto_url || null;
    if (!photoUrl) { withoutPhoto.push(p); continue; }
    staggerIndex += 1;
    photoRows.push({
      conversation_id: conversationId,
      contact_id: contactId,
      content: buildProductCaption(p),
      from_type: 'nina',
      message_type: 'image',
      media_url: photoUrl,
      priority: 2,
      scheduled_at: new Date(baseTs + staggerIndex * 2000).toISOString(),
      metadata: { product_id: p.id, recommendation_batch: new Date().toISOString() },
    });
  }
  if (photoRows.length > 0) {
    const { error: queueErr } = await supabase.from('send_queue').insert(photoRows);
    if (queueErr) console.warn('[Maria] Failed to enqueue product image messages:', queueErr.message);
  }
  return { products, withoutPhoto, isAlternative, relaxedFilters };
}

// Baixa de estoque da venda: insert em stock_movements tipo 'saida'.
// A trigger do CRM (apply_stock_movement) atualiza product_variants.estoque,
// preenche saldo_apos e rejeita saldo negativo.
async function handleRegisterSale(supabase: any, args: any) {
  const quantity = Math.trunc(Number(args.quantity) || 0);
  if (!args.variant_id || quantity <= 0) return { error: 'invalid_sale_args' };
  const { data: variant, error: vErr } = await supabase
    .from('product_variants')
    .select('id, produto_id, cor, tamanho, preco, estoque')
    .eq('org_id', FS_ORG_ID)
    .eq('id', args.variant_id)
    .maybeSingle();
  if (vErr || !variant) return { error: 'variant_not_found' };
  const { data, error } = await supabase
    .from('stock_movements')
    .insert({
      org_id: FS_ORG_ID,
      produto_id: variant.produto_id,
      variante_id: variant.id,
      tipo: 'saida',
      quantidade: quantity,
      motivo: 'venda',
    })
    .select('saldo_apos')
    .single();
  if (error) {
    console.error('[Maria] Error registering sale:', error);
    return { error: error.message };
  }
  return { variant, saldo_apos: Number((data as any)?.saldo_apos) || 0 };
}

// Monta a mensagem texto que acompanha as fotos. Estratégia:
//  - Se >1 produto: header curto "Separei N opções...".
//  - Produtos SEM foto vão como bloco inline (cliente vê info no texto).
//  - Produtos COM foto NÃO entram aqui (já vão como image+caption rica).
//  - Sempre termina com CTA.
//  - Usa só `\n` simples (sem `\n\n`) pra não acionar breakMessageIntoChunks.
function formatRecommendationMessage(
  products: any[],
  inlineProducts: any[] = [],
  isAlternative: boolean = false,
  relaxedFilters: string[] = []
): string {
  if (!products || products.length === 0) return '';
  const separator = '━━━━━━━━━━━━━━━━━━━';
  const parts: string[] = [];

  if (isAlternative) {
    const reason = relaxedFilters.length > 0
      ? ` (não encontrei com os critérios exatos de ${relaxedFilters.join(', ')}, mas separei ${products.length === 1 ? 'esta opção' : 'estas opções'} que ${products.length === 1 ? 'pode' : 'podem'} te interessar)`
      : '';
    parts.push(`💖 *Olha o que tenho disponível${reason}:*`);
  } else if (products.length > 1) {
    parts.push(`💖 *Separei ${pluralOpcoes(products.length)} ${pluralCasam(products.length)} com o que você procura:*`);
  }

  inlineProducts.forEach((p, idx) => {
    parts.push(separator);
    parts.push(formatProductBlock(p));
    if (idx === inlineProducts.length - 1) parts.push(separator);
  });

  let footer: string;
  if (isAlternative) {
    footer = products.length === 1
      ? 'Esse te chama atenção? Se preferir, posso ajustar a busca com outros critérios. 💖'
      : 'Algum desses te interessa? Ou prefere que eu refine a busca com outros critérios? 💖';
  } else {
    footer = products.length === 1
      ? 'Gostou? Posso reservar esse pra você e fechar o pedido. 💖'
      : 'Qual chamou mais sua atenção? Posso fechar o pedido de algum deles pra você. 💖';
  }
  parts.push(footer);

  return `\n${parts.join('\n')}`;
}

// ---------------------------------------------------------------------------
// (Removido) Alocação de corretor e agendamento de visita a imóvel —
// legado imobiliária. Agendamentos restantes são follow-up/reunião via
// create_appointment (sem vínculo com imóvel).
// ---------------------------------------------------------------------------

async function processQueueItem(
  supabase: any,
  geminiApiKey: string,
  item: any,
  systemPrompt: string,
  settings: any
) {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  
  console.log(`[Maria] Processing queue item: ${item.id}`);

  // Get the message
  const { data: message } = await supabase
    .from('messages')
    .select('*')
    .eq('id', item.message_id)
    .maybeSingle();

  if (!message) {
    throw new Error('Message not found');
  }

  // Get conversation with contact info
  const { data: conversation } = await supabase
    .from('conversations')
    .select('*, contact:contacts(*)')
    .eq('id', item.conversation_id)
    .maybeSingle();

  if (!conversation) {
    throw new Error('Conversation not found');
  }

  // Check if conversation is still in Maria mode
  if (conversation.status !== 'nina') {
    console.log('[Maria] Conversation no longer in Maria mode, skipping');
    return;
  }

  // Check if auto-response is enabled
  if (!settings?.auto_response_enabled) {
    console.log('[Maria] Auto-response disabled, marking as processed without responding');
    await supabase
      .from('messages')
      .update({ processed_by_nina: true })
      .eq('id', message.id);
    return;
  }

  // Get recent messages for context (last 20)
  const { data: recentMessages } = await supabase
    .from('messages')
    .select('*')
    .eq('conversation_id', conversation.id)
    .order('sent_at', { ascending: false })
    .limit(20);

  // Build conversation history for AI
  const conversationHistory = (recentMessages || [])
    .reverse()
    .map((msg: any) => ({
      role: msg.from_type === 'user' ? 'user' : 'assistant',
      content: msg.content || '[media]'
    }));

  // Get client memory
  const clientMemory = conversation.contact?.client_memory || {};

  // Build enhanced system prompt with context
  const enhancedSystemPrompt = buildEnhancedPrompt(
    systemPrompt, 
    conversation.contact, 
    clientMemory
  );

  // Process template variables ({{ data_hora }}, {{ dia_semana }}, etc.)
  const processedPrompt = processPromptTemplate(enhancedSystemPrompt, conversation.contact);

  console.log('[Maria] Calling Gemini AI...');

  // Get AI model settings based on user configuration
  const aiSettings = getModelSettings(settings, conversationHistory, message, conversation.contact, clientMemory);

  console.log('[Maria] Using AI settings:', aiSettings);

  // Build tools array - only add appointment tools if enabled
  const tools: any[] = [];
  if (settings?.ai_scheduling_enabled !== false) {
    tools.push(createAppointmentTool);
    tools.push(rescheduleAppointmentTool);
    tools.push(cancelAppointmentTool);
    tools.push(recommendProductsTool);
    tools.push(registerSaleTool);
    console.log('[Maria] AI scheduling enabled, adding appointment + product tools');
  }

  // Build request body
  const requestBody: any = {
    model: aiSettings.model,
    messages: [
      { role: 'system', content: processedPrompt },
      ...conversationHistory
    ],
    temperature: aiSettings.temperature,
    max_tokens: 1000
  };

  // Only add tools if we have any
  if (tools.length > 0) {
    requestBody.tools = tools;
    requestBody.tool_choice = "auto";
  }

  // Call Google Gemini (OpenAI-compatible endpoint)
  const aiResponse = await fetch(GEMINI_AI_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${geminiApiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(requestBody)
  });

  if (!aiResponse.ok) {
    const errorText = await aiResponse.text();
    console.error('[Maria] AI response error:', aiResponse.status, errorText);
    
    if (aiResponse.status === 429) {
      throw new Error('Rate limit exceeded, will retry later');
    }
    if (aiResponse.status === 402) {
      throw new Error('Payment required - verifique os créditos da chave Gemini');
    }
    throw new Error(`AI error: ${aiResponse.status}`);
  }

  const aiData = await aiResponse.json();
  const aiMessage = aiData.choices?.[0]?.message;
  let aiContent = aiMessage?.content || '';
  const toolCalls = aiMessage?.tool_calls || [];

  console.log('[Maria] AI response received, content length:', aiContent?.length || 0, ', tool_calls:', toolCalls.length);

  // Process tool calls
  let appointmentCreated = null;
  let appointmentRescheduled = null;
  let appointmentCancelled = null;
  
  for (const toolCall of toolCalls) {
    if (toolCall.function?.name === 'create_appointment') {
      try {
        const args = JSON.parse(toolCall.function.arguments);
        console.log('[Maria] Processing create_appointment tool call:', args);
        
        appointmentCreated = await createAppointmentFromAI(
          supabase, 
          conversation.contact_id,
          conversation.id,
          settings?.user_id || null,
          args
        );
        
        // Add confirmation to response if appointment was created successfully
        if (appointmentCreated && !appointmentCreated.error) {
          const dateFormatted = args.date.split('-').reverse().join('/');
          const confirmationMsg = `\n\n✅ Agendamento confirmado para ${dateFormatted} às ${args.time}!`;
          aiContent = (aiContent || '') + confirmationMsg;
          console.log('[Maria] Appointment confirmation added to response');
        } else if (appointmentCreated?.error === 'date_in_past') {
          aiContent = (aiContent || '') + '\n\n⚠️ Não foi possível agendar para uma data passada. Por favor, escolha uma data futura.';
        } else if (appointmentCreated?.error === 'time_conflict') {
          aiContent = (aiContent || '') + `\n\n⚠️ Já existe um agendamento para esse horário (${appointmentCreated.conflictWith}). Podemos agendar em outro horário?`;
        }
      } catch (parseError) {
        console.error('[Maria] Error parsing create_appointment arguments:', parseError);
      }
    }
    
    if (toolCall.function?.name === 'reschedule_appointment') {
      try {
        const args = JSON.parse(toolCall.function.arguments);
        console.log('[Maria] Processing reschedule_appointment tool call:', args);
        
        appointmentRescheduled = await rescheduleAppointmentFromAI(
          supabase,
          conversation.contact_id,
          settings?.user_id || null,
          args
        );
        
        if (appointmentRescheduled && !appointmentRescheduled.error) {
          const newDateFormatted = args.new_date.split('-').reverse().join('/');
          const oldDateFormatted = appointmentRescheduled.previous_date.split('-').reverse().join('/');
          const confirmationMsg = `\n\n✅ Agendamento reagendado! De ${oldDateFormatted} às ${appointmentRescheduled.previous_time} para ${newDateFormatted} às ${args.new_time}.`;
          aiContent = (aiContent || '') + confirmationMsg;
          console.log('[Maria] Reschedule confirmation added to response');
        } else if (appointmentRescheduled?.error === 'no_appointment_found') {
          aiContent = (aiContent || '') + '\n\n⚠️ Não encontrei nenhum agendamento ativo para você. Deseja criar um novo?';
        } else if (appointmentRescheduled?.error === 'date_in_past') {
          aiContent = (aiContent || '') + '\n\n⚠️ Não foi possível reagendar para uma data passada. Por favor, escolha uma data futura.';
        } else if (appointmentRescheduled?.error === 'time_conflict') {
          aiContent = (aiContent || '') + `\n\n⚠️ Já existe um agendamento para esse horário (${appointmentRescheduled.conflictWith}). Podemos reagendar para outro horário?`;
        }
      } catch (parseError) {
        console.error('[Maria] Error parsing reschedule_appointment arguments:', parseError);
      }
    }
    
    if (toolCall.function?.name === 'cancel_appointment') {
      try {
        const args = JSON.parse(toolCall.function.arguments);
        console.log('[Maria] Processing cancel_appointment tool call:', args);

        appointmentCancelled = await cancelAppointmentFromAI(
          supabase,
          conversation.contact_id,
          settings?.user_id || null,
          args
        );

        if (appointmentCancelled && !appointmentCancelled.error) {
          const dateFormatted = appointmentCancelled.date.split('-').reverse().join('/');
          const confirmationMsg = `\n\n✅ Agendamento de ${dateFormatted} às ${appointmentCancelled.time} foi cancelado com sucesso.`;
          aiContent = (aiContent || '') + confirmationMsg;
          console.log('[Maria] Cancel confirmation added to response');
        } else if (appointmentCancelled?.error === 'no_appointment_found') {
          aiContent = (aiContent || '') + '\n\n⚠️ Não encontrei nenhum agendamento ativo para cancelar.';
        }
      } catch (parseError) {
        console.error('[Maria] Error parsing cancel_appointment arguments:', parseError);
      }
    }

    if (toolCall.function?.name === 'recommend_products') {
      try {
        const args = JSON.parse(toolCall.function.arguments);
        console.log('[Maria] Processing recommend_products tool call:', args);
        const result = await handleRecommendProducts(supabase, conversation.contact_id, conversation.id, args);
        if (result?.error === 'no_match') {
          aiContent = ((aiContent || '').trimEnd()) + '\n⚠️ Não encontrei produtos em estoque com esse perfil agora. Quer ajustar algum critério (orçamento, tamanho, categoria)?';
        } else if (result?.products && result.products.length > 0) {
          aiContent = ((aiContent || '').trimEnd())
            + formatRecommendationMessage(result.products, result.withoutPhoto || [], result.isAlternative || false, result.relaxedFilters || []);
          aiContent = aiContent.replace(/\n{2,}/g, '\n');
        } else if (result?.error) {
          console.error('[Maria] recommend_products error:', result.error);
        }
      } catch (parseError) {
        console.error('[Maria] Error parsing recommend_products arguments:', parseError);
      }
    }

    if (toolCall.function?.name === 'register_sale') {
      try {
        const args = JSON.parse(toolCall.function.arguments);
        console.log('[Maria] Processing register_sale tool call:', args);
        const result = await handleRegisterSale(supabase, args);
        if (result?.error === 'variant_not_found') {
          aiContent = (aiContent || '') + '\n\n⚠️ Não localizei essa variação no estoque. Pode confirmar o produto, cor e tamanho?';
        } else if (result?.error) {
          aiContent = (aiContent || '') + '\n\n⚠️ Não consegui dar baixa no estoque (' + String(result.error).slice(0, 80) + '). Vou conferir com a loja antes de confirmar o pedido.';
        } else if (result?.variant) {
          aiContent = (aiContent || '') + `\n\n✅ Pedido registrado! Estoque atualizado — restam ${result.saldo_apos} unidade(s) dessa variação. Retirada na loja em até 4 dias úteis.`;
        }
      } catch (parseError) {
        console.error('[Maria] Error parsing register_sale arguments:', parseError);
      }
    }

  }

  // If no content and we only got tool calls, generate a default response
  if (!aiContent && toolCalls.length > 0) {
    if (appointmentCreated && !appointmentCreated.error) {
      aiContent = `Perfeito! Já agendei para você. ✅ Agendamento confirmado para ${appointmentCreated.date.split('-').reverse().join('/')} às ${appointmentCreated.time}!`;
    } else if (appointmentRescheduled && !appointmentRescheduled.error) {
      aiContent = `Pronto! ✅ Seu agendamento foi reagendado para ${appointmentRescheduled.date.split('-').reverse().join('/')} às ${appointmentRescheduled.time}.`;
    } else if (appointmentCancelled && !appointmentCancelled.error) {
      aiContent = `Certo! ✅ Seu agendamento foi cancelado com sucesso. Se precisar de algo mais, estou à disposição!`;
    } else {
      aiContent = 'Entendi! Como posso ajudar?';
    }
  }

  // Fallback for empty AI response - use default greeting instead of throwing error
  if (!aiContent) {
    console.warn('[Maria] Empty AI response received, using fallback');
    aiContent = 'Olá! Como posso ajudar você hoje? 😊';
  }

  console.log('[Maria] Final response length:', aiContent.length);

  // Calculate response time
  const responseTime = Date.now() - new Date(message.sent_at).getTime();

  // Update original message as processed
  await supabase
    .from('messages')
    .update({ 
      processed_by_nina: true,
      nina_response_time: responseTime
    })
    .eq('id', message.id);

  // Add response delay if configured
  const delayMin = settings?.response_delay_min || 1000;
  const delayMax = settings?.response_delay_max || 3000;
  const delay = Math.random() * (delayMax - delayMin) + delayMin;

  // Check if audio response should be sent - pure mirroring: only respond with audio if incoming was audio
  const incomingWasAudio = message.type === 'audio';
  const shouldSendAudio = incomingWasAudio && settings?.elevenlabs_api_key;

  if (shouldSendAudio) {
    console.log(`[Maria] Audio response enabled (incoming was audio: ${incomingWasAudio})`);
    
    const audioBuffer = await generateAudioElevenLabs(settings, aiContent);
    
    if (audioBuffer) {
      const audioUrl = await uploadAudioToStorage(supabase, audioBuffer, conversation.id);
      
      if (audioUrl) {
        const { error: sendQueueError } = await supabase
          .from('send_queue')
          .insert({
            conversation_id: conversation.id,
            contact_id: conversation.contact_id,
            content: aiContent,
            from_type: 'nina',
            message_type: 'audio',
            media_url: audioUrl,
            priority: 1,
            scheduled_at: new Date(Date.now() + delay).toISOString(),
            metadata: {
              response_to_message_id: message.id,
              ai_model: aiSettings.model,
              audio_generated: true,
              text_content: aiContent,
              appointment_created: appointmentCreated?.id || null
            }
          });

        if (sendQueueError) {
          console.error('[Maria] Error queuing audio response:', sendQueueError);
          throw sendQueueError;
        }

        console.log('[Maria] Audio response queued for sending');
      } else {
        console.log('[Maria] Failed to upload audio, falling back to text');
        await queueTextResponse(supabase, conversation, message, aiContent, settings, aiSettings, delay, appointmentCreated);
      }
    } else {
      console.log('[Maria] Failed to generate audio, falling back to text');
      await queueTextResponse(supabase, conversation, message, aiContent, settings, aiSettings, delay, appointmentCreated);
    }
  } else {
    await queueTextResponse(supabase, conversation, message, aiContent, settings, aiSettings, delay, appointmentCreated);
  }

  // Trigger whatsapp-sender
  try {
    const senderUrl = `${supabaseUrl}/functions/v1/whatsapp-sender`;
    console.log('[Maria] Triggering whatsapp-sender at:', senderUrl);
    
    fetch(senderUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${supabaseServiceKey}`
      },
      body: JSON.stringify({ triggered_by: 'nina-orchestrator' })
    }).catch(err => console.error('[Maria] Error triggering whatsapp-sender:', err));
  } catch (err) {
    console.error('[Maria] Failed to trigger whatsapp-sender:', err);
  }

  // Trigger analyze-conversation
  fetch(`${supabaseUrl}/functions/v1/analyze-conversation`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${supabaseServiceKey}`
    },
    body: JSON.stringify({
      contact_id: conversation.contact_id,
      conversation_id: conversation.id,
      user_message: message.content,
      ai_response: aiContent,
      current_memory: clientMemory
    })
  }).catch(err => console.error('[Maria] Error triggering analyze-conversation:', err));
}

// Helper function to queue text response with chunking
async function queueTextResponse(
  supabase: any,
  conversation: any,
  message: any,
  aiContent: string,
  settings: any,
  aiSettings: any,
  delay: number,
  appointmentCreated?: any
) {
  // Break message into chunks if enabled
  const messageChunks = settings?.message_breaking_enabled 
    ? breakMessageIntoChunks(aiContent)
    : [aiContent];

  console.log(`[Maria] Sending ${messageChunks.length} text message chunk(s)`);

  // Queue each chunk for sending
  for (let i = 0; i < messageChunks.length; i++) {
    const chunkDelay = delay + (i * 1500);
    
    const { error: sendQueueError } = await supabase
      .from('send_queue')
      .insert({
        conversation_id: conversation.id,
        contact_id: conversation.contact_id,
        content: messageChunks[i],
        from_type: 'nina',
        message_type: 'text',
        priority: 1,
        scheduled_at: new Date(Date.now() + chunkDelay).toISOString(),
        metadata: {
          response_to_message_id: message.id,
          ai_model: aiSettings.model,
          chunk_index: i,
          total_chunks: messageChunks.length,
          appointment_created: appointmentCreated?.id || null
        }
      });

    if (sendQueueError) {
      console.error('[Maria] Error queuing response chunk:', sendQueueError);
      throw sendQueueError;
    }
  }

  console.log('[Maria] Text response(s) queued for sending');
}

function getDefaultSystemPrompt(): string {
  return `<system_instruction>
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
}

function processPromptTemplate(prompt: string, contact: any): string {
  const now = new Date();
  const brOptions: Intl.DateTimeFormatOptions = { timeZone: 'America/Sao_Paulo' };
  
  const dateFormatter = new Intl.DateTimeFormat('pt-BR', { 
    ...brOptions, 
    day: '2-digit', 
    month: '2-digit', 
    year: 'numeric' 
  });
  const timeFormatter = new Intl.DateTimeFormat('pt-BR', { 
    ...brOptions, 
    hour: '2-digit', 
    minute: '2-digit', 
    second: '2-digit',
    hour12: false
  });
  const weekdayFormatter = new Intl.DateTimeFormat('pt-BR', { 
    ...brOptions, 
    weekday: 'long' 
  });
  
  const variables: Record<string, string> = {
    'data_hora': `${dateFormatter.format(now)} ${timeFormatter.format(now)}`,
    'data': dateFormatter.format(now),
    'hora': timeFormatter.format(now),
    'dia_semana': weekdayFormatter.format(now),
    'cliente_nome': contact?.name || contact?.call_name || 'Cliente',
    'cliente_telefone': contact?.phone_number || '',
  };
  
  return prompt.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, varName) => {
    return variables[varName] || match;
  });
}

function buildEnhancedPrompt(basePrompt: string, contact: any, memory: any): string {
  let contextInfo = '';

  if (contact) {
    contextInfo += `\n\nCONTEXTO DO CLIENTE:`;
    if (contact.name) contextInfo += `\n- Nome: ${contact.name}`;
    if (contact.call_name) contextInfo += ` (trate por: ${contact.call_name})`;
    if (contact.tags?.length) contextInfo += `\n- Tags: ${contact.tags.join(', ')}`;
  }

  if (memory && Object.keys(memory).length > 0) {
    contextInfo += `\n\nMEMÓRIA DO CLIENTE:`;
    
    if (memory.lead_profile) {
      const lp = memory.lead_profile;
      if (lp.interests?.length) contextInfo += `\n- Interesses: ${lp.interests.join(', ')}`;
      if (lp.products_discussed?.length) contextInfo += `\n- Produtos discutidos: ${lp.products_discussed.join(', ')}`;
      if (lp.lead_stage) contextInfo += `\n- Estágio: ${lp.lead_stage}`;
    }
    
    if (memory.sales_intelligence) {
      const si = memory.sales_intelligence;
      if (si.pain_points?.length) contextInfo += `\n- Dores: ${si.pain_points.join(', ')}`;
      if (si.next_best_action) contextInfo += `\n- Próxima ação sugerida: ${si.next_best_action}`;
    }
  }

  return basePrompt + contextInfo;
}

function breakMessageIntoChunks(content: string): string[] {
  const chunks = content
    .split(/\n\n+/)
    .map(chunk => chunk.trim())
    .filter(chunk => chunk.length > 0);
  
  return chunks.length > 0 ? chunks : [content];
}

function getModelSettings(
  settings: any,
  conversationHistory: any[],
  message: any,
  contact: any,
  clientMemory: any
): { model: string; temperature: number } {
  const modelMode = settings?.ai_model_mode || 'flash';
  
  switch (modelMode) {
    case 'flash':
      return { model: 'gemini-3.5-flash-lite', temperature: 0.7 };
    case 'pro':
      return { model: 'gemini-3.8-flash', temperature: 0.7 };
    case 'pro3':
      return { model: 'gemini-3.8-flash', temperature: 0.7 };
    case 'adaptive':
      return getAdaptiveSettings(conversationHistory, message, contact, clientMemory);
    default:
      return { model: 'gemini-3.5-flash-lite', temperature: 0.7 };
  }
}

function getAdaptiveSettings(
  conversationHistory: any[], 
  message: any, 
  contact: any,
  clientMemory: any
): { model: string; temperature: number } {
  const defaultSettings = {
    model: 'gemini-3.5-flash-lite',
    temperature: 0.7
  };

  const messageCount = conversationHistory.length;
  const userContent = message.content?.toLowerCase() || '';
  
  const isComplaintKeywords = ['problema', 'erro', 'não funciona', 'reclamação', 'péssimo', 'horrível'];
  const isSalesKeywords = ['preço', 'valor', 'desconto', 'comprar', 'contratar', 'plano'];
  const isTechnicalKeywords = ['como funciona', 'integração', 'api', 'configurar', 'instalar'];
  const isUrgentKeywords = ['urgente', 'agora', 'rápido', 'emergência'];

  const isComplaint = isComplaintKeywords.some(k => userContent.includes(k));
  const isSales = isSalesKeywords.some(k => userContent.includes(k));
  const isTechnical = isTechnicalKeywords.some(k => userContent.includes(k));
  const isUrgent = isUrgentKeywords.some(k => userContent.includes(k));
  
  const leadStage = clientMemory?.lead_profile?.lead_stage;
  const qualificationScore = clientMemory?.lead_profile?.qualification_score || 0;

  if (isComplaint || isUrgent) {
    return {
      model: 'gemini-3.8-flash',
      temperature: 0.3
    };
  }

  if (isSales && qualificationScore > 50) {
    return {
      model: 'gemini-3.5-flash-lite',
      temperature: 0.5
    };
  }

  if (isTechnical) {
    return {
      model: 'gemini-3.8-flash',
      temperature: 0.4
    };
  }

  if (messageCount < 5) {
    return {
      model: 'gemini-3.5-flash-lite',
      temperature: 0.8
    };
  }

  if (messageCount > 15) {
    return {
      model: 'gemini-3.5-flash-lite',
      temperature: 0.5
    };
  }

  return defaultSettings;
}
