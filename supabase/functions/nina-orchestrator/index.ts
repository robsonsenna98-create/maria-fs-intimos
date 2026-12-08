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

const LOVABLE_AI_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";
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
// Tools imobiliárias (Fase 3): recomendação, visita e registro de interesse.
// ---------------------------------------------------------------------------

const recommendPropertiesTool = {
  type: "function",
  function: {
    name: "recommend_properties",
    description: "Buscar imóveis na carteira da imobiliária que casam com o perfil do cliente e enviá-los como recomendação. Use APÓS ter perfil mínimo (tipo, bairro/região OU faixa de preço). Cria registros em property_interests para acompanhamento.",
    parameters: {
      type: "object",
      properties: {
        type: {
          type: "string",
          enum: ["apartamento", "casa", "cobertura", "loft", "sobrado", "comercial", "lote", "galpao"],
          description: "Tipo do imóvel buscado"
        },
        transaction: {
          type: "string",
          enum: ["venda", "aluguel", "venda_aluguel", "permuta"],
          description: "Tipo de transação"
        },
        neighborhoods: {
          type: "array",
          items: { type: "string" },
          description: "Bairros de interesse (lista, máx 5)"
        },
        city: {
          type: "string",
          description: "Cidade (default São Paulo)"
        },
        bedrooms_min: {
          type: "number",
          description: "Mínimo de quartos"
        },
        bathrooms_min: {
          type: "number",
          description: "Mínimo de banheiros"
        },
        parking_spots_min: {
          type: "number",
          description: "Mínimo de vagas"
        },
        budget_max: {
          type: "number",
          description: "Teto de orçamento (preço de venda ou aluguel conforme transaction)"
        },
        budget_min: {
          type: "number",
          description: "Piso de orçamento (opcional)"
        },
        must_haves: {
          type: "array",
          items: { type: "string" },
          description: "Características obrigatórias (ex: 'piscina', 'pet-friendly', 'varanda gourmet')"
        },
        limit: {
          type: "number",
          description: "Quantidade máxima de imóveis recomendados (default 3, máx 5)"
        }
      },
      required: ["transaction"]
    }
  }
};

const schedulePropertyVisitTool = {
  type: "function",
  function: {
    name: "schedule_property_visit",
    description: "Agendar uma visita a um imóvel específico. Use quando o cliente confirmar interesse em visitar um imóvel concreto (referenciado por code, id ou recomendação prévia). Cria um appointment com type=visitacao e property_id vinculado.",
    parameters: {
      type: "object",
      properties: {
        property_code: {
          type: "string",
          description: "Código do imóvel (preferencial — usar quando o cliente mencionar o código)"
        },
        property_id: {
          type: "string",
          description: "UUID do imóvel (alternativa ao code, normalmente vindo de recomendação prévia)"
        },
        date: {
          type: "string",
          description: "Data da visita (YYYY-MM-DD)"
        },
        time: {
          type: "string",
          description: "Horário da visita (HH:MM 24h)"
        },
        duration: {
          type: "number",
          description: "Duração em minutos (default 60)"
        },
        notes: {
          type: "string",
          description: "Observações sobre a visita (acessos, contato do porteiro, etc.)"
        }
      },
      required: ["date", "time"]
    }
  }
};

const registerPropertyInterestTool = {
  type: "function",
  function: {
    name: "register_property_interest",
    description: "Registrar o nível de interesse do cliente em um imóvel específico. Use quando o cliente expressar reação (gostei, não me interessa, quero ver de perto) a um imóvel já apresentado.",
    parameters: {
      type: "object",
      properties: {
        property_code: {
          type: "string",
          description: "Código do imóvel"
        },
        property_id: {
          type: "string",
          description: "UUID do imóvel (alternativa ao code)"
        },
        interest_level: {
          type: "string",
          enum: ["low", "medium", "high"],
          description: "Nível de interesse demonstrado"
        },
        notes: {
          type: "string",
          description: "Comentário do cliente sobre o imóvel"
        }
      },
      required: ["interest_level"]
    }
  }
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const lovableApiKey = Deno.env.get('LOVABLE_API_KEY')!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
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
        
        await processQueueItem(supabase, lovableApiKey, item, systemPrompt, effectiveSettings);
        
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
  
  // Sincroniza Google Calendar se appointment foi criado com um corretor conectado.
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
// Handlers imobiliários (Fase 3)
// ---------------------------------------------------------------------------

async function resolvePropertyRef(
  supabase: any,
  args: { property_id?: string; property_code?: string }
) {
  if (args.property_id) {
    const { data } = await supabase
      .from('properties')
      .select('id, code, title, status, address, neighborhood, city, price_sale, price_rent, transaction')
      .eq('id', args.property_id)
      .maybeSingle();
    if (data) return data;
  }
  if (args.property_code) {
    const { data } = await supabase
      .from('properties')
      .select('id, code, title, status, address, neighborhood, city, price_sale, price_rent, transaction')
      .eq('code', args.property_code)
      .maybeSingle();
    if (data) return data;
  }
  return null;
}

function formatBRL(value: number | null | undefined): string {
  if (value === null || value === undefined) return '0';
  return value.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

const PUBLIC_APP_URL = Deno.env.get('PUBLIC_APP_URL')
  || 'https://id-preview--cc702e17-fc43-491c-93e7-7cbd02775462.lovable.app';
const PROPERTY_PHOTOS_BUCKET = 'property-photos';

function getPhotoPublicUrl(supabase: any, path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  try {
    const { data } = supabase.storage.from(PROPERTY_PHOTOS_BUCKET).getPublicUrl(path);
    return data?.publicUrl || null;
  } catch (e) {
    console.warn('[Maria] getPhotoPublicUrl error:', (e as Error).message);
    return null;
  }
}

// Dicionário pra humanizar features (snake_case → Title Case humano).
const FEATURE_LABELS: Record<string, string> = {
  piscina: 'Piscina',
  elevador: 'Elevador',
  varanda_gourmet: 'Varanda gourmet',
  churrasqueira: 'Churrasqueira',
  portaria_24h: 'Portaria 24h',
  academia: 'Academia',
  pet_friendly: 'Pet-friendly',
  mobiliado: 'Mobiliado',
  vista_mar: 'Vista para o mar',
  salao_festas: 'Salão de festas',
  playground: 'Playground',
  area_lazer: 'Área de lazer',
  ar_condicionado: 'Ar-condicionado',
  cozinha_planejada: 'Cozinha planejada',
  closet: 'Closet',
};

function humanizeFeature(f: string): string {
  return FEATURE_LABELS[f] || f.charAt(0).toUpperCase() + f.slice(1).replace(/_/g, ' ');
}

function pluralOpcoes(n: number): string {
  return n === 1 ? '1 opção' : `${n} opções`;
}

function pluralCasam(n: number): string {
  return n === 1 ? 'que casa' : 'que casam';
}

// Conteúdo rico de UMA propriedade — usado como caption de foto OU
// inline no texto (quando o imóvel não tem foto). Sem separadores ou
// header/footer (a função que monta a mensagem composta os adiciona).
function formatPropertyBlock(p: any): string {
  const titleText = p.title || (p.type ? p.type.charAt(0).toUpperCase() + p.type.slice(1) : 'Imóvel');
  const titleLine = `*${titleText}* — cód. *${p.code || '—'}*`;

  const loc = [p.neighborhood, p.city].filter(Boolean).join(', ');
  const locLine = loc ? `📍 ${loc}` : '';

  const bedroomsText = p.bedrooms
    ? `${p.bedrooms} ${p.bedrooms === 1 ? 'quarto' : 'quartos'}${p.suites && p.suites > 0 ? ` (${p.suites} ${p.suites === 1 ? 'suíte' : 'suítes'})` : ''}`
    : '';
  const bathroomsText = p.bathrooms
    ? `${p.bathrooms} ${p.bathrooms === 1 ? 'banheiro' : 'banheiros'}`
    : '';
  const parkingText = p.parking_spots
    ? `${p.parking_spots} ${p.parking_spots === 1 ? 'vaga' : 'vagas'}`
    : '';
  const roomsCore = [bedroomsText, bathroomsText, parkingText].filter(Boolean).join(' · ');
  const roomsLine = roomsCore ? `🛏 ${roomsCore}` : '';

  let areaLine = '';
  if (p.area_util && p.area_total && p.area_total !== p.area_util) {
    areaLine = `📐 ${p.area_util} m² úteis (${p.area_total} m² total)`;
  } else if (p.area_util) {
    areaLine = `📐 ${p.area_util} m² úteis`;
  } else if (p.area_total) {
    areaLine = `📐 ${p.area_total} m² total`;
  }

  let featuresLine = '';
  if (Array.isArray(p.features) && p.features.length > 0) {
    featuresLine = `✨ ${p.features.map(humanizeFeature).join(' · ')}`;
  }

  let priceBlock = '';
  const isRent = p.transaction === 'aluguel' || p.transaction === 'venda_aluguel';
  const isSale = p.transaction === 'venda' || p.transaction === 'venda_aluguel';
  if (isRent && p.price_rent) {
    priceBlock = `💰 Aluguel *R$ ${formatBRL(p.price_rent)}/mês*`;
    const condo = Number(p.condominium_fee) || 0;
    const iptuMonthly = p.iptu_annual ? Math.round(Number(p.iptu_annual) / 12) : 0;
    if (condo > 0 || iptuMonthly > 0) {
      const extras: string[] = [];
      if (condo > 0) extras.push(`cond. R$ ${formatBRL(condo)}`);
      if (iptuMonthly > 0) extras.push(`IPTU R$ ${formatBRL(iptuMonthly)}/mês`);
      priceBlock += `\n+ ${extras.join(' + ')}`;
      const total = Number(p.price_rent) + condo + iptuMonthly;
      priceBlock += `\n*Total ~R$ ${formatBRL(total)}/mês*`;
    }
  } else if (isSale && p.price_sale) {
    priceBlock = `💰 Venda *R$ ${formatBRL(p.price_sale)}*`;
    if (p.condominium_fee && Number(p.condominium_fee) > 0) {
      priceBlock += `\nCondomínio R$ ${formatBRL(p.condominium_fee)}/mês`;
    }
    if (p.iptu_annual && Number(p.iptu_annual) > 0) {
      priceBlock += `\nIPTU R$ ${formatBRL(p.iptu_annual)}/ano`;
    }
  }

  const fichaLine = p.code
    ? `🔗 Ficha + fotos: ${PUBLIC_APP_URL}/p/${encodeURIComponent(p.code)}`
    : '';

  return [titleLine, locLine, roomsLine, areaLine, featuresLine, priceBlock, fichaLine]
    .filter(Boolean)
    .join('\n');
}

// Caption de foto: usa o mesmo bloco rico (1 mensagem image+caption por imóvel).
function buildPropertyCaption(p: any): string {
  return formatPropertyBlock(p);
}

// Query parametrizável que aplica filtros conforme o argumento de quais campos
// devem ser considerados. Usada na busca estrita e nas tentativas relaxadas.
function buildPropertyQuery(supabase: any, args: any, opts: {
  ignoreRooms?: boolean;
  ignoreTransaction?: boolean;
  ignoreNeighborhood?: boolean;
  ignoreBudget?: boolean;
}, limit: number) {
  const transaction = opts.ignoreTransaction ? null : args.transaction;

  let query = supabase
    .from('properties')
    .select('id, code, title, type, transaction, status, price_sale, price_rent, address, neighborhood, city, bedrooms, bathrooms, parking_spots, area_util, area_total, suites, condominium_fee, iptu_annual, features, photos, description')
    .eq('status', 'disponivel')
    .limit(limit);

  if (transaction === 'venda' || transaction === 'venda_aluguel') {
    query = query.in('transaction', ['venda', 'venda_aluguel']);
  } else if (transaction === 'aluguel') {
    query = query.in('transaction', ['aluguel', 'venda_aluguel']);
  } else if (transaction === 'permuta') {
    query = query.eq('transaction', 'permuta');
  }

  if (args.type) query = query.eq('type', args.type);
  if (args.city) query = query.ilike('city', args.city);
  if (!opts.ignoreNeighborhood && Array.isArray(args.neighborhoods) && args.neighborhoods.length > 0) {
    query = query.in('neighborhood', args.neighborhoods.slice(0, 5));
  }
  if (!opts.ignoreRooms) {
    if (typeof args.bedrooms_min === 'number') query = query.gte('bedrooms', args.bedrooms_min);
    if (typeof args.bathrooms_min === 'number') query = query.gte('bathrooms', args.bathrooms_min);
    if (typeof args.parking_spots_min === 'number') query = query.gte('parking_spots', args.parking_spots_min);
  }
  if (!opts.ignoreBudget) {
    if (typeof args.budget_max === 'number') {
      if (transaction === 'aluguel') {
        query = query.lte('price_rent', args.budget_max);
      } else if (transaction === 'venda' || transaction === 'venda_aluguel') {
        query = query.lte('price_sale', args.budget_max);
      }
    }
    if (typeof args.budget_min === 'number') {
      if (transaction === 'aluguel') {
        query = query.gte('price_rent', args.budget_min);
      } else if (transaction === 'venda' || transaction === 'venda_aluguel') {
        query = query.gte('price_sale', args.budget_min);
      }
    }
  }

  return query.order('is_featured', { ascending: false }).order('updated_at', { ascending: false });
}

async function handleRecommendProperties(
  supabase: any,
  contactId: string,
  conversationId: string,
  args: any
) {
  const limit = Math.min(Math.max(Number(args.limit) || 3, 1), 5);

  // Tentativa 1: estrita (todos os filtros).
  const strictQuery = buildPropertyQuery(supabase, args, {}, limit);
  const { data: strict, error } = await strictQuery;
  if (error) {
    console.error('[Maria] Error querying properties:', error);
    return { error: error.message };
  }

  let properties = strict || [];
  let isAlternative = false;
  let relaxedFilters: string[] = [];

  // Cascata de relaxamento: tenta dar opções alternativas em vez de "no_match".
  if (properties.length === 0 && (typeof args.bedrooms_min === 'number' || typeof args.bathrooms_min === 'number' || typeof args.parking_spots_min === 'number')) {
    const { data } = await buildPropertyQuery(supabase, args, { ignoreRooms: true }, limit);
    if (data && data.length > 0) {
      properties = data;
      isAlternative = true;
      relaxedFilters.push('quartos/banheiros/vagas');
      console.log('[Maria] Strict match empty, relaxed rooms; got', data.length);
    }
  }

  if (properties.length === 0 && Array.isArray(args.neighborhoods) && args.neighborhoods.length > 0) {
    const { data } = await buildPropertyQuery(supabase, args, { ignoreRooms: true, ignoreNeighborhood: true }, limit);
    if (data && data.length > 0) {
      properties = data;
      isAlternative = true;
      relaxedFilters.push('bairro');
      console.log('[Maria] Relaxed rooms+neighborhood; got', data.length);
    }
  }

  if (properties.length === 0 && args.transaction) {
    const { data } = await buildPropertyQuery(supabase, args, { ignoreRooms: true, ignoreNeighborhood: true, ignoreTransaction: true, ignoreBudget: true }, limit);
    if (data && data.length > 0) {
      properties = data;
      isAlternative = true;
      relaxedFilters.push('tipo de transação (venda/aluguel)');
      console.log('[Maria] Relaxed all filters except type/status; got', data.length);
    }
  }

  // Último fallback: catálogo todo (qualquer disponível).
  if (properties.length === 0) {
    const { data } = await buildPropertyQuery(supabase, args, { ignoreRooms: true, ignoreNeighborhood: true, ignoreTransaction: true, ignoreBudget: true }, limit);
    if (data && data.length > 0) {
      properties = data;
      isAlternative = true;
      relaxedFilters.push('todos os critérios');
    }
  }

  if (properties.length === 0) {
    return { error: 'no_match', properties: [] };
  }

  // Registra recomendações em property_interests (default medium, recommended_at agora).
  const now = new Date().toISOString();
  const upserts = properties.map((p: any) => ({
    contact_id: contactId,
    property_id: p.id,
    interest_level: 'medium',
    recommended_at: now,
  }));
  const { error: upErr } = await supabase
    .from('property_interests')
    .upsert(upserts, { onConflict: 'contact_id,property_id', ignoreDuplicates: false });
  if (upErr) {
    console.warn('[Maria] property_interests upsert warning:', upErr.message);
  }

  // Separa imóveis com/sem foto. Com foto → 1 mensagem image+caption rica.
  // Sem foto → bloco inline no texto principal (fallback).
  // Caption rica unifica info, evitando duplicação texto+foto.
  const baseTs = Date.now();
  const photoRows: any[] = [];
  const withoutPhoto: any[] = [];
  let staggerIndex = 0;
  for (const p of properties.slice(0, 3)) {
    const firstPhoto = Array.isArray(p.photos) && p.photos.length > 0 ? p.photos[0] : null;
    const publicUrl = getPhotoPublicUrl(supabase, firstPhoto);
    if (!publicUrl) {
      withoutPhoto.push(p);
      continue;
    }
    staggerIndex += 1;
    const scheduledAt = new Date(baseTs + staggerIndex * 2000).toISOString();
    photoRows.push({
      conversation_id: conversationId,
      contact_id: contactId,
      content: buildPropertyCaption(p),
      from_type: 'nina',
      message_type: 'image',
      media_url: publicUrl,
      priority: 2,
      scheduled_at: scheduledAt,
      metadata: {
        property_id: p.id,
        property_code: p.code || null,
        recommendation_batch: now,
      },
    });
  }

  if (photoRows.length > 0) {
    const { error: queueErr } = await supabase.from('send_queue').insert(photoRows);
    if (queueErr) {
      console.warn('[Maria] Failed to enqueue property image messages:', queueErr.message);
    } else {
      console.log(`[Maria] Enqueued ${photoRows.length} property image message(s)`);
    }
  }

  return { properties, withoutPhoto, isAlternative, relaxedFilters };
}

// Monta a mensagem texto que acompanha as fotos. Estratégia:
//  - Se >1 imóvel: header curto "Separei N opções...".
//  - Imóveis SEM foto vão como bloco inline (cliente vê info no texto).
//  - Imóveis COM foto NÃO entram aqui (já vão como image+caption rica).
//  - Sempre termina com CTA.
//  - Se isAlternative=true: header e CTA mudam pra tom amigável ("não casa exatamente, mas...").
//  - Usa só `\n` simples (sem `\n\n`) pra não acionar breakMessageIntoChunks.
function formatRecommendationMessage(
  properties: any[],
  inlineProperties: any[] = [],
  isAlternative: boolean = false,
  relaxedFilters: string[] = []
): string {
  if (!properties || properties.length === 0) return '';
  const separator = '━━━━━━━━━━━━━━━━━━━';
  const parts: string[] = [];

  // Header — muda conforme houve match exato ou alternativa.
  if (isAlternative) {
    const reason = relaxedFilters.length > 0
      ? ` (não encontrei com os critérios exatos de ${relaxedFilters.join(', ')}, mas separei ${properties.length === 1 ? 'esta opção' : 'estas opções'} que ${properties.length === 1 ? 'pode' : 'podem'} te interessar)`
      : '';
    parts.push(`🏠 *Olha o que tenho disponível${reason}:*`);
  } else if (properties.length > 1) {
    parts.push(`🏠 *Separei ${pluralOpcoes(properties.length)} ${pluralCasam(properties.length)} com o que você procura:*`);
  }

  inlineProperties.forEach((p, idx) => {
    parts.push(separator);
    parts.push(formatPropertyBlock(p));
    if (idx === inlineProperties.length - 1) parts.push(separator);
  });

  // Footer — também muda quando é alternativa.
  let footer: string;
  if (isAlternative) {
    footer = properties.length === 1
      ? 'Esse imóvel chama atenção pra você? Se preferir, posso ajustar a busca com outros critérios. 📅'
      : 'Algum desses te interessa? Ou prefere que eu refine a busca com outros critérios? 📅';
  } else {
    footer = properties.length === 1
      ? 'Quer agendar uma visita ou prefere ver mais opções? 📅'
      : 'Qual chamou mais sua atenção? Posso agendar visita em alguma delas hoje ou amanhã. 📅';
  }
  parts.push(footer);

  return `\n${parts.join('\n')}`;
}

// ---------------------------------------------------------------------------
// Fase 4: alocação de corretor + sincronização Google Calendar
// ---------------------------------------------------------------------------

interface SelectedAgent {
  id: string;
  name?: string | null;
  email?: string | null;
  user_id?: string | null;
  team_id?: string | null;
  google_email?: string | null;
  google_calendar_id?: string | null;
  google_timezone?: string | null;
}

const AGENT_SELECT_COLS =
  'id, name, email, user_id, team_id, weight, status, is_available_for_visits, google_email, google_calendar_id, google_timezone, google_refresh_token_vault_key';

async function selectAssignedAgent(
  admin: any,
  conversationId: string,
  property: any,
): Promise<SelectedAgent | null> {
  // 1) Tenta o corretor já atribuído à conversa.
  const { data: conv } = await admin
    .from('conversations')
    .select('assigned_user_id')
    .eq('id', conversationId)
    .maybeSingle();

  if (conv?.assigned_user_id) {
    const { data: assigned } = await admin
      .from('team_members')
      .select(AGENT_SELECT_COLS)
      .eq('id', conv.assigned_user_id)
      .eq('is_available_for_visits', true)
      .not('google_refresh_token_vault_key', 'is', null)
      .maybeSingle();
    if (assigned) {
      console.log('[Maria] Visit will use assigned agent:', assigned.id);
      return assigned;
    }
  }

  // 2) Weighted round-robin no team que serve a transação do imóvel.
  if (property?.transaction) {
    const { data: teams } = await admin
      .from('teams')
      .select('id, serves_transaction')
      .contains('serves_transaction', [property.transaction])
      .eq('is_active', true)
      .limit(1);
    const team = teams?.[0];
    if (team) {
      const { data: agents } = await admin
        .from('team_members')
        .select(AGENT_SELECT_COLS)
        .eq('team_id', team.id)
        .eq('status', 'active')
        .eq('is_available_for_visits', true)
        .not('google_refresh_token_vault_key', 'is', null)
        .order('weight', { ascending: false });
      const picked = weightedRandomPick(agents ?? []);
      if (picked) {
        console.log('[Maria] Visit allocated to team agent:', picked.id);
        return picked;
      }
    }
  }

  // 3) Fallback: qualquer corretor conectado e disponível.
  const { data: fallback } = await admin
    .from('team_members')
    .select(AGENT_SELECT_COLS)
    .eq('status', 'active')
    .eq('is_available_for_visits', true)
    .not('google_refresh_token_vault_key', 'is', null);
  const picked = weightedRandomPick(fallback ?? []);
  if (picked) {
    console.log('[Maria] Visit fallback agent:', picked.id);
    return picked;
  }
  return null;
}

function weightedRandomPick<T extends { weight?: number | null }>(rows: T[]): T | null {
  if (!rows || rows.length === 0) return null;
  if (rows.length === 1) return rows[0];
  const weights = rows.map((r) => Math.max(1, Number(r.weight ?? 1)));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < rows.length; i++) {
    r -= weights[i];
    if (r <= 0) return rows[i];
  }
  return rows[rows.length - 1];
}

function buildIsoWithOffset(date: string, time: string, _timezone: string): string {
  // Trata o horário como "wall time" no timezone do corretor. Para o Google
  // Calendar enviamos start.dateTime junto com start.timeZone — o Google usa
  // a string local + timeZone, então `${date}T${time}:00` é suficiente.
  return `${date}T${time}:00`;
}

function addMinutesToTime(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number);
  const total = h * 60 + m + minutes;
  const hh = Math.floor(total / 60) % 24;
  const mm = total % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function buildVisitEventBody(opts: {
  property: any;
  contact: { name?: string | null; phone?: string | null; email?: string | null };
  date: string;
  startTime: string;
  endTime: string;
  timeZone: string;
  notes?: string;
}) {
  const propTitle = opts.property.title || opts.property.code || 'imóvel';
  const codePart = opts.property.code ? ` (Cód. ${opts.property.code})` : '';
  const contactName = opts.contact.name || 'cliente';
  const summary = `Visita: ${propTitle}${codePart} — ${contactName}`;

  const fichaLink = opts.property.code
    ? `${PUBLIC_APP_URL}/p/${encodeURIComponent(opts.property.code)}`
    : null;

  const descLines: string[] = [
    `Cliente: ${contactName}`,
    opts.contact.phone ? `Telefone: ${opts.contact.phone}` : null,
    opts.contact.email ? `Email: ${opts.contact.email}` : null,
    opts.property.address ? `Endereço: ${opts.property.address}` : null,
    fichaLink ? `Ficha completa: ${fichaLink}` : null,
    opts.notes ? `\nObservações: ${opts.notes}` : null,
  ].filter(Boolean) as string[];

  const event: any = {
    summary,
    description: descLines.join('\n'),
    location: opts.property.address ||
      [opts.property.neighborhood, opts.property.city].filter(Boolean).join(', ') ||
      undefined,
    start: { dateTime: buildIsoWithOffset(opts.date, opts.startTime, opts.timeZone), timeZone: opts.timeZone },
    end: { dateTime: buildIsoWithOffset(opts.date, opts.endTime, opts.timeZone), timeZone: opts.timeZone },
    reminders: {
      useDefault: false,
      overrides: [
        { method: 'popup', minutes: 60 },
        { method: 'popup', minutes: 15 },
      ],
    },
  };

  if (opts.contact.email) {
    event.attendees = [{ email: opts.contact.email, displayName: opts.contact.name || undefined }];
  }
  return event;
}

async function handleSchedulePropertyVisit(
  supabase: any,
  contactId: string,
  conversationId: string,
  _userId: string | null,
  args: any,
) {
  const property = await resolvePropertyRef(supabase, args);
  if (!property) return { error: 'property_not_found' };

  // Validação básica de data passada antes de gastar tokens Google.
  const duration = typeof args.duration === 'number' ? args.duration : 60;
  const startWall = new Date(`${args.date}T${args.time}:00`);
  if (Number.isNaN(startWall.getTime())) return { error: 'invalid_datetime' };
  if (startWall.getTime() < Date.now()) return { error: 'date_in_past' };

  // Carrega contato para nome/telefone/email + property_interests upsert.
  const { data: contact } = await supabase
    .from('contacts')
    .select('id, name, call_name, phone_number, email')
    .eq('id', contactId)
    .maybeSingle();
  const contactName = contact?.name || contact?.call_name || null;

  const agent = await selectAssignedAgent(supabase, conversationId, property);

  // -- Caminho sem agente conectado: cria appointment local, sinaliza warning.
  if (!agent) {
    const insertData: any = {
      title: `Visita: ${property.title || property.code || 'imóvel'} — ${contactName || 'cliente'}`,
      date: args.date,
      time: args.time,
      duration,
      type: 'visitacao',
      description: args.notes || (property.address ? `Endereço: ${property.address}` : null),
      contact_id: contactId,
      property_id: property.id,
      status: 'scheduled',
      metadata: {
        source: 'nina_ai',
        conversation_id: conversationId,
        no_agent_connected: true,
        created_at_conversation: new Date().toISOString(),
      },
    };
    const { data, error } = await supabase
      .from('appointments')
      .insert(insertData)
      .select()
      .single();
    if (error) return { error: error.message };
    await supabase.from('property_interests').upsert(
      { contact_id: contactId, property_id: property.id, interest_level: 'high' },
      { onConflict: 'contact_id,property_id', ignoreDuplicates: false },
    );
    return { ...data, property, warning: 'no_agent_connected' };
  }

  // -- Caminho com agente conectado ao Google Calendar.
  const endTime = addMinutesToTime(args.time, duration);
  const timeZone = agent.google_timezone || 'America/Sao_Paulo';
  const calendarId = agent.google_calendar_id || 'primary';

  let accessToken: string | null = null;
  try {
    const tokenInfo = await getAccessTokenForMember(supabase, agent.id);
    accessToken = tokenInfo?.token ?? null;
  } catch (e) {
    console.warn('[Maria] getAccessTokenForMember failed:', (e as Error).message);
  }

  if (!accessToken) {
    console.warn('[Maria] Agent has google_* cols mas token indisponível, criando sem Google sync');
    const insertData: any = {
      title: `Visita: ${property.title || property.code || 'imóvel'} — ${contactName || 'cliente'}`,
      date: args.date, time: args.time, duration, type: 'visitacao',
      description: args.notes || (property.address ? `Endereço: ${property.address}` : null),
      contact_id: contactId, property_id: property.id, status: 'scheduled',
      user_id: agent.user_id || null,
      metadata: {
        source: 'nina_ai', conversation_id: conversationId,
        assigned_team_member_id: agent.id,
        google_sync_error: 'token_unavailable',
      },
    };
    const { data, error } = await supabase.from('appointments').insert(insertData).select().single();
    if (error) return { error: error.message };
    await supabase.from('property_interests').upsert(
      { contact_id: contactId, property_id: property.id, interest_level: 'high' },
      { onConflict: 'contact_id,property_id', ignoreDuplicates: false },
    );
    return { ...data, property, agent, warning: 'google_token_unavailable' };
  }

  // FreeBusy
  const timeMinIso = new Date(`${args.date}T${args.time}:00`).toISOString();
  const timeMaxIso = new Date(`${args.date}T${endTime}:00`).toISOString();
  try {
    const busy = await checkFreeBusy(accessToken, calendarId, timeMinIso, timeMaxIso, timeZone);
    if (busy) {
      console.log('[Maria] Google freeBusy reportou conflito para agent', agent.id);
      return { error: 'time_conflict', conflictWith: `${args.time}`, agent };
    }
  } catch (e) {
    console.warn('[Maria] freeBusy check failed (prosseguindo sem):', (e as Error).message);
  }

  const eventBody = buildVisitEventBody({
    property,
    contact: { name: contactName, phone: contact?.phone_number, email: contact?.email },
    date: args.date,
    startTime: args.time,
    endTime,
    timeZone,
    notes: args.notes,
  });

  let googleEvent: any = null;
  try {
    googleEvent = await createCalendarEvent(accessToken, calendarId, eventBody);
  } catch (e) {
    console.error('[Maria] createCalendarEvent failed:', (e as Error).message);
    return { error: 'google_event_create_failed', detail: (e as Error).message, agent };
  }

  const insertData: any = {
    title: eventBody.summary,
    date: args.date,
    time: args.time,
    duration,
    type: 'visitacao',
    description: eventBody.description,
    contact_id: contactId,
    property_id: property.id,
    status: 'scheduled',
    user_id: agent.user_id || null,
    metadata: {
      source: 'nina_ai',
      conversation_id: conversationId,
      assigned_team_member_id: agent.id,
      google_event_id: googleEvent?.id || null,
      google_calendar_id: calendarId,
      google_event_link: googleEvent?.htmlLink || null,
      google_synced_at: new Date().toISOString(),
    },
  };

  const { data, error } = await supabase
    .from('appointments')
    .insert(insertData)
    .select()
    .single();
  if (error) {
    // Compensação best-effort: apaga o event do Google pra não ficar órfão.
    if (googleEvent?.id) {
      deleteCalendarEvent(accessToken, calendarId, googleEvent.id).catch((err) =>
        console.warn('[Maria] cleanup deleteCalendarEvent failed:', (err as Error).message),
      );
    }
    return { error: error.message, agent };
  }

  await supabase.from('property_interests').upsert(
    { contact_id: contactId, property_id: property.id, interest_level: 'high' },
    { onConflict: 'contact_id,property_id', ignoreDuplicates: false },
  );

  return { ...data, property, agent };
}

async function handleRegisterPropertyInterest(
  supabase: any,
  contactId: string,
  args: any
) {
  const property = await resolvePropertyRef(supabase, args);
  if (!property) return { error: 'property_not_found' };

  const { error } = await supabase
    .from('property_interests')
    .upsert(
      {
        contact_id: contactId,
        property_id: property.id,
        interest_level: args.interest_level || 'medium',
        notes: args.notes || null,
      },
      { onConflict: 'contact_id,property_id', ignoreDuplicates: false }
    );

  if (error) {
    console.error('[Maria] Error registering property interest:', error);
    return { error: error.message };
  }
  return { property, interest_level: args.interest_level };
}

async function processQueueItem(
  supabase: any,
  lovableApiKey: string,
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

  console.log('[Maria] Calling Lovable AI...');

  // Get AI model settings based on user configuration
  const aiSettings = getModelSettings(settings, conversationHistory, message, conversation.contact, clientMemory);

  console.log('[Maria] Using AI settings:', aiSettings);

  // Build tools array - only add appointment tools if enabled
  const tools: any[] = [];
  if (settings?.ai_scheduling_enabled !== false) {
    tools.push(createAppointmentTool);
    tools.push(rescheduleAppointmentTool);
    tools.push(cancelAppointmentTool);
    tools.push(recommendPropertiesTool);
    tools.push(schedulePropertyVisitTool);
    tools.push(registerPropertyInterestTool);
    console.log('[Maria] AI scheduling enabled, adding appointment + property tools');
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

  // Call Lovable AI Gateway
  const aiResponse = await fetch(LOVABLE_AI_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${lovableApiKey}`,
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
      throw new Error('Payment required - please add credits');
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

    if (toolCall.function?.name === 'recommend_properties') {
      try {
        const args = JSON.parse(toolCall.function.arguments);
        console.log('[Maria] Processing recommend_properties tool call:', args);
        const result = await handleRecommendProperties(supabase, conversation.contact_id, conversation.id, args);
        if (result?.error === 'no_match') {
          aiContent = ((aiContent || '').trimEnd()) + '\n⚠️ Não encontrei imóveis disponíveis com esse perfil agora. Quer ajustar algum critério (orçamento, bairro, tipo)?';
        } else if (result?.properties && result.properties.length > 0) {
          // Concatena: imóveis com foto vão como image+caption rica (separado);
          // imóveis sem foto entram como bloco inline no texto via inlineProperties.
          // Dedupe `\n\n+` pra não acionar breakMessageIntoChunks.
          aiContent = ((aiContent || '').trimEnd())
            + formatRecommendationMessage(result.properties, result.withoutPhoto || [], result.isAlternative || false, result.relaxedFilters || []);
          aiContent = aiContent.replace(/\n{2,}/g, '\n');
        } else if (result?.error) {
          console.error('[Maria] recommend_properties error:', result.error);
        }
      } catch (parseError) {
        console.error('[Maria] Error parsing recommend_properties arguments:', parseError);
      }
    }

    if (toolCall.function?.name === 'schedule_property_visit') {
      try {
        const args = JSON.parse(toolCall.function.arguments);
        console.log('[Maria] Processing schedule_property_visit tool call:', args);
        const result = await handleSchedulePropertyVisit(
          supabase,
          conversation.contact_id,
          conversation.id,
          settings?.user_id || null,
          args
        );
        if (result && !result.error) {
          const dateFormatted = args.date.split('-').reverse().join('/');
          const propName = result.property?.title || result.property?.code || 'o imóvel';
          aiContent = (aiContent || '') + `\n\n✅ Visita agendada para ${dateFormatted} às ${args.time} — ${propName}.`;
        } else if (result?.error === 'property_not_found') {
          aiContent = (aiContent || '') + '\n\n⚠️ Não localizei esse imóvel na nossa carteira. Pode me passar o código novamente?';
        } else if (result?.error === 'date_in_past') {
          aiContent = (aiContent || '') + '\n\n⚠️ Não consigo agendar visita para uma data passada. Escolha uma data futura, por favor.';
        } else if (result?.error === 'time_conflict') {
          aiContent = (aiContent || '') + `\n\n⚠️ Já existe um agendamento nesse horário (${result.conflictWith}). Podemos tentar outro?`;
        }
      } catch (parseError) {
        console.error('[Maria] Error parsing schedule_property_visit arguments:', parseError);
      }
    }

    if (toolCall.function?.name === 'register_property_interest') {
      try {
        const args = JSON.parse(toolCall.function.arguments);
        console.log('[Maria] Processing register_property_interest tool call:', args);
        const result = await handleRegisterPropertyInterest(supabase, conversation.contact_id, args);
        if (result?.error === 'property_not_found') {
          console.warn('[Maria] register_property_interest: property not found');
        }
        // Não adiciona mensagem visível — é registro silencioso.
      } catch (parseError) {
        console.error('[Maria] Error parsing register_property_interest arguments:', parseError);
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
      return { model: 'google/gemini-2.5-flash', temperature: 0.7 };
    case 'pro':
      return { model: 'google/gemini-2.5-pro', temperature: 0.7 };
    case 'pro3':
      return { model: 'google/gemini-3-pro-preview', temperature: 0.7 };
    case 'adaptive':
      return getAdaptiveSettings(conversationHistory, message, contact, clientMemory);
    default:
      return { model: 'google/gemini-2.5-flash', temperature: 0.7 };
  }
}

function getAdaptiveSettings(
  conversationHistory: any[], 
  message: any, 
  contact: any,
  clientMemory: any
): { model: string; temperature: number } {
  const defaultSettings = {
    model: 'google/gemini-2.5-flash',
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
      model: 'google/gemini-2.5-pro',
      temperature: 0.3
    };
  }

  if (isSales && qualificationScore > 50) {
    return {
      model: 'google/gemini-2.5-flash',
      temperature: 0.5
    };
  }

  if (isTechnical) {
    return {
      model: 'google/gemini-2.5-pro',
      temperature: 0.4
    };
  }

  if (messageCount < 5) {
    return {
      model: 'google/gemini-2.5-flash',
      temperature: 0.8
    };
  }

  if (messageCount > 15) {
    return {
      model: 'google/gemini-2.5-flash',
      temperature: 0.5
    };
  }

  return defaultSettings;
}
