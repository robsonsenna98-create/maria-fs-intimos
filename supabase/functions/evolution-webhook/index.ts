import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { EVOLUTION_INSTANCE_NAME } from '../_shared/evolution.ts';

declare const EdgeRuntime: {
  waitUntil(promise: Promise<any>): void;
};

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const GROUPING_DELAY_MS = 10000; // 10 segundos (igual ao webhook da Meta)

interface EvolutionWebhookPayload {
  event: string;
  instance: string;
  data: any;
  date_time?: string;
  sender?: string;
  server_url?: string;
  apikey?: string;
}

interface MessageData {
  key: {
    remoteJid: string;
    remoteJidAlt?: string;
    fromMe: boolean;
    id: string;
    addressingMode?: string;
  };
  pushName?: string;
  senderPn?: string;
  message?: {
    conversation?: string;
    extendedTextMessage?: { text: string };
    imageMessage?: { caption?: string; mimetype?: string; url?: string };
    audioMessage?: { mimetype?: string; url?: string; seconds?: number };
    documentMessage?: { caption?: string; mimetype?: string; fileName?: string; url?: string };
    videoMessage?: { caption?: string; mimetype?: string; url?: string };
  };
  messageType?: string;
  messageTimestamp?: number;
  status?: string;
}

// Webhook da Evolution API para a instância única "fs-intimos".
// Autenticação: ?token= deve ser igual ao whatsapp_verify_token da
// configuração global (mesmo token do webhook da Meta). Eventos:
// messages.upsert (cria contato/conversa/mensagem e enfileira em
// message_grouping_queue com phone_number_id = 'fs-intimos', como o
// whatsapp-webhook faz), messages.update, connection.update e
// qrcode.updated.
serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    const payload: EvolutionWebhookPayload = await req.json();
    console.log(`[evolution-webhook] Event: ${payload.event}, Instance: ${payload.instance}`);

    if (payload.instance !== EVOLUTION_INSTANCE_NAME) {
      console.log(`[evolution-webhook] Instance not handled: ${payload.instance}`);
      return new Response(JSON.stringify({ error: 'Instance not found' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Verificar token (mesmo verify token da Meta, guardado em nina_settings)
    const { data: settings } = await supabase
      .from('nina_settings')
      .select('whatsapp_verify_token')
      .is('user_id', null)
      .maybeSingle();
    const expectedToken = (settings as any)?.whatsapp_verify_token || 'viver-de-ia-nina-webhook';
    const providedToken = new URL(req.url).searchParams.get('token') || '';
    if (!providedToken || providedToken !== expectedToken) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    switch (payload.event) {
      case 'messages.upsert':
        // Receber uma mensagem prova que a instância está conectada.
        await supabase.from('nina_settings').update({ whatsapp_connected: true }).is('user_id', null);
        await processMessageUpsert(payload, supabase, supabaseUrl, supabaseServiceKey);
        break;
      case 'messages.update':
        await processMessageUpdate(payload, supabase);
        break;
      case 'connection.update':
        await processConnectionUpdate(payload, supabase);
        break;
      case 'qrcode.updated':
        console.log('[evolution-webhook] QR code updated (novo QR disponível via get-evolution-qrcode)');
        break;
      default:
        console.log(`[evolution-webhook] Unhandled event: ${payload.event}`);
    }

    return new Response(JSON.stringify({ success: true }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error: unknown) {
    console.error('[evolution-webhook] Error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ error: message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

async function processMessageUpsert(
  payload: EvolutionWebhookPayload,
  supabase: any,
  supabaseUrl: string,
  supabaseServiceKey: string,
) {
  const messageData = payload.data as MessageData;
  if (!messageData?.key) {
    console.log('[evolution-webhook] No message key found');
    return;
  }

  const remoteJid = messageData.key.remoteJid;
  const fromMe = messageData.key.fromMe;
  const messageId = messageData.key.id;

  // Mensagens enviadas por nós (fromMe=true): salvar no chat, sem processar pela Maria
  if (fromMe) {
    await saveOutgoingMessage(messageData, supabase);
    return;
  }

  // Ignorar mensagens de grupos e status
  if (remoteJid.includes('@g.us') || remoteJid === 'status@broadcast') {
    console.log('[evolution-webhook] Ignoring group/status message');
    return;
  }

  // Ignorar vCards para evitar contatos corrompidos
  const firstMessageKey = Object.keys(messageData.message || {})[0];
  if (firstMessageKey === 'contactMessage' || firstMessageKey === 'contactsArrayMessage') {
    console.log('[evolution-webhook] Ignoring contact card message');
    return;
  }

  // Resolver número real quando @lid (remoteJidAlt > senderPn > remoteJid)
  const isLid = remoteJid.includes('@lid');
  let whatsappId: string;
  if (isLid && messageData.key.remoteJidAlt) {
    whatsappId = messageData.key.remoteJidAlt;
  } else if (isLid && messageData.senderPn) {
    whatsappId = messageData.senderPn;
  } else {
    whatsappId = remoteJid;
  }
  const phoneNumber = whatsappId.replace('@s.whatsapp.net', '').replace('@lid', '');
  const contactName = messageData.pushName || phoneNumber;

  // 1. Contato (single-tenant: user_id null)
  let { data: contact } = await supabase
    .from('contacts')
    .select('*')
    .eq('phone_number', phoneNumber)
    .maybeSingle();

  if (!contact) {
    const { data: newContact, error: contactError } = await supabase
      .from('contacts')
      .insert({
        phone_number: phoneNumber,
        whatsapp_id: whatsappId,
        name: contactName,
        call_name: contactName.split(' ')[0] || null,
        user_id: null,
      })
      .select()
      .single();
    if (contactError) {
      console.error('[evolution-webhook] Error creating contact:', contactError);
      return;
    }
    contact = newContact;
    console.log('[evolution-webhook] Created NEW contact:', contact.id);
  } else {
    const updates: Record<string, any> = { last_activity: new Date().toISOString() };
    if (contactName && !contact.name) {
      updates.name = contactName;
      updates.call_name = contactName.split(' ')[0];
    }
    await supabase.from('contacts').update(updates).eq('id', contact.id);
  }

  // 2. Conversa ativa (single-tenant: user_id null)
  let { data: conversation } = await supabase
    .from('conversations')
    .select('*')
    .eq('contact_id', contact.id)
    .eq('is_active', true)
    .maybeSingle();

  if (!conversation) {
    const { data: newConversation, error: convError } = await supabase
      .from('conversations')
      .insert({
        contact_id: contact.id,
        status: 'nina',
        is_active: true,
        user_id: null,
      })
      .select()
      .single();
    if (convError) {
      console.error('[evolution-webhook] Error creating conversation:', convError);
      return;
    }
    conversation = newConversation;
  }

  // 3. Conteúdo da mensagem (mesmo mapeamento do whatsapp-webhook)
  const { content, messageType, mediaUrl, mediaType } = extractMessageContent(messageData);

  const { data: message, error: msgError } = await supabase
    .from('messages')
    .insert({
      conversation_id: conversation.id,
      whatsapp_message_id: messageId,
      content,
      type: messageType,
      from_type: 'user',
      status: 'delivered',
      media_type: mediaType,
      media_url: mediaUrl,
      sent_at: messageData.messageTimestamp
        ? new Date(messageData.messageTimestamp * 1000).toISOString()
        : new Date().toISOString(),
    })
    .select()
    .single();

  if (msgError) {
    if (msgError.code === '23505') {
      console.log('[evolution-webhook] Duplicate message ignored:', messageId);
      return;
    }
    console.error('[evolution-webhook] Error creating message:', msgError);
    return;
  }

  await supabase
    .from('conversations')
    .update({ last_message_at: new Date().toISOString() })
    .eq('id', conversation.id);

  // 4. Enfileirar em message_grouping_queue (phone_number_id = instância)
  const processAfter = new Date(Date.now() + GROUPING_DELAY_MS).toISOString();
  await supabase
    .from('message_grouping_queue')
    .update({ process_after: processAfter })
    .eq('phone_number_id', EVOLUTION_INSTANCE_NAME)
    .eq('processed', false)
    .filter('message_data->>from', 'eq', phoneNumber);

  const { error: queueError } = await supabase
    .from('message_grouping_queue')
    .insert({
      whatsapp_message_id: messageId,
      phone_number_id: EVOLUTION_INSTANCE_NAME,
      message_id: message.id,
      message_data: {
        content,
        type: messageType,
        messageType,
        mediaUrl,
        from: phoneNumber,
        contactName,
        key: messageData.key,
        audio: messageType === 'audio' ? { id: messageId } : undefined,
        image: messageType === 'image' ? { id: messageId, caption: messageData.message?.imageMessage?.caption || '' } : undefined,
      },
      contacts_data: { wa_id: phoneNumber, profile: { name: contactName } },
      process_after: processAfter,
    });

  if (queueError) {
    if (queueError.code === '23505') {
      console.log('[evolution-webhook] Duplicate queue entry ignored:', messageId);
    } else {
      console.error('[evolution-webhook] Queue insert error:', queueError);
    }
  } else {
    console.log(`[evolution-webhook] Message queued for processing: ${message.id}`);
  }

  // Disparar message-grouper em background
  EdgeRuntime.waitUntil(
    fetch(`${supabaseUrl}/functions/v1/message-grouper`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${supabaseServiceKey}`,
      },
      body: JSON.stringify({ triggered_by: 'evolution-webhook' }),
    }).catch((err) => console.error('[evolution-webhook] Error triggering message-grouper:', err)),
  );
}

async function saveOutgoingMessage(messageData: MessageData, supabase: any) {
  const remoteJid = messageData.key.remoteJid;
  const messageId = messageData.key.id;

  if (remoteJid.includes('@g.us') || remoteJid === 'status@broadcast') return;
  const firstMessageKey = Object.keys(messageData.message || {})[0];
  if (firstMessageKey === 'contactMessage' || firstMessageKey === 'contactsArrayMessage') return;

  const isLid = remoteJid.includes('@lid');
  let whatsappId = remoteJid;
  if (isLid && messageData.key.remoteJidAlt) whatsappId = messageData.key.remoteJidAlt;
  else if (isLid && messageData.senderPn) whatsappId = messageData.senderPn;
  const phoneNumber = whatsappId.replace('@s.whatsapp.net', '').replace('@lid', '');

  const { data: contact } = await supabase
    .from('contacts')
    .select('id')
    .eq('phone_number', phoneNumber)
    .maybeSingle();
  if (!contact) return;

  const { data: conversation } = await supabase
    .from('conversations')
    .select('id')
    .eq('contact_id', contact.id)
    .eq('is_active', true)
    .maybeSingle();
  if (!conversation) return;

  const { data: existingMsg } = await supabase
    .from('messages')
    .select('id')
    .eq('whatsapp_message_id', messageId)
    .maybeSingle();
  if (existingMsg) return;

  const { content, messageType, mediaUrl, mediaType } = extractMessageContent(messageData);
  const { error: msgError } = await supabase
    .from('messages')
    .insert({
      conversation_id: conversation.id,
      whatsapp_message_id: messageId,
      content,
      type: messageType,
      from_type: 'human',
      status: 'sent',
      media_type: mediaType,
      media_url: mediaUrl,
      sent_at: new Date().toISOString(),
    });
  if (msgError) {
    console.error('[evolution-webhook] Error saving outgoing message:', msgError);
    return;
  }

  await supabase
    .from('conversations')
    .update({ last_message_at: new Date().toISOString() })
    .eq('id', conversation.id);

  // Pausar a Maria se um atendente respondeu pelo celular (ignora ecos da própria Maria)
  const since = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const { data: aiEcho } = await supabase
    .from('messages')
    .select('id')
    .eq('conversation_id', conversation.id)
    .eq('from_type', 'nina')
    .eq('content', content)
    .gte('sent_at', since)
    .limit(1);
  if (!aiEcho || aiEcho.length === 0) {
    await supabase.from('conversations').update({ status: 'human' }).eq('id', conversation.id);
    console.log(`[evolution-webhook] Human reply detected - AI paused for ${conversation.id}`);
  }
}

function extractMessageContent(messageData: MessageData): {
  content: string; messageType: string; mediaUrl: string | null; mediaType: string | null;
} {
  const msg = messageData.message;
  if (!msg) return { content: '', messageType: 'text', mediaUrl: null, mediaType: null };
  if (msg.conversation) return { content: msg.conversation, messageType: 'text', mediaUrl: null, mediaType: null };
  if (msg.extendedTextMessage?.text) return { content: msg.extendedTextMessage.text, messageType: 'text', mediaUrl: null, mediaType: null };
  if (msg.imageMessage) {
    return { content: msg.imageMessage.caption || '[Imagem]', messageType: 'image', mediaUrl: msg.imageMessage.url || null, mediaType: 'image' };
  }
  if (msg.audioMessage) {
    return { content: '[áudio - processando transcrição...]', messageType: 'audio', mediaUrl: msg.audioMessage.url || null, mediaType: 'audio' };
  }
  if (msg.documentMessage) {
    return { content: msg.documentMessage.caption || msg.documentMessage.fileName || '[Documento]', messageType: 'document', mediaUrl: msg.documentMessage.url || null, mediaType: 'document' };
  }
  if (msg.videoMessage) {
    return { content: msg.videoMessage.caption || '[Vídeo]', messageType: 'video', mediaUrl: msg.videoMessage.url || null, mediaType: 'video' };
  }
  return { content: messageData.messageType || '', messageType: 'text', mediaUrl: null, mediaType: null };
}

async function processMessageUpdate(payload: EvolutionWebhookPayload, supabase: any) {
  const data = payload.data;
  if (!data?.key?.id) return;
  const messageId = data.key.id;
  const status = data.status;

  let dbStatus: string;
  switch (status) {
    case 'DELIVERY_ACK':
    case 'delivered':
      dbStatus = 'delivered';
      break;
    case 'READ':
    case 'read':
    case 'PLAYED':
      dbStatus = 'read';
      break;
    case 'ERROR':
    case 'FAILED':
      dbStatus = 'failed';
      break;
    default:
      dbStatus = 'sent';
  }

  const updateData: any = { status: dbStatus };
  if (dbStatus === 'delivered') updateData.delivered_at = new Date().toISOString();
  if (dbStatus === 'read') updateData.read_at = new Date().toISOString();

  await supabase.from('messages').update(updateData).eq('whatsapp_message_id', messageId);
  console.log(`[evolution-webhook] Updated message status: ${messageId} -> ${dbStatus}`);
}

async function processConnectionUpdate(payload: EvolutionWebhookPayload, supabase: any) {
  const data = payload.data;
  const state = data?.state || data?.connection;

  // A conexão oscila com estados transitórios (connecting, qrcode, etc.).
  // Só 'open'/'connected' confirma conexão e só 'close' confirma queda.
  // Estados transitórios não alteram o flag — antes, qualquer estado
  // diferente de 'open' marcava whatsapp_connected=false e o
  // whatsapp-sender recusava todos os envios.
  if (state === 'open' || state === 'connected') {
    await supabase.from('nina_settings').update({ whatsapp_connected: true }).is('user_id', null);
    console.log('[evolution-webhook] Updated connection status: connected=true');
  } else if (state === 'close' || state === 'closed' || state === 'disconnected') {
    await supabase.from('nina_settings').update({ whatsapp_connected: false }).is('user_id', null);
    console.log('[evolution-webhook] Updated connection status: connected=false');
  } else {
    console.log(`[evolution-webhook] Ignored transient connection state: ${state}`);
  }
}
