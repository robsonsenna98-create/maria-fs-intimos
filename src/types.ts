// ============= Legacy Types (for backward compatibility) =============
export enum MessageType {
  TEXT = 'text',
  IMAGE = 'image',
  AUDIO = 'audio'
}

export enum MessageDirection {
  INCOMING = 'incoming',
  OUTGOING = 'outgoing'
}

export interface User {
  id: string;
  name: string;
  avatar: string;
  role: 'agent' | 'admin';
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'manager' | 'agent';
  status: 'active' | 'invited' | 'disabled';
  avatar: string;
  lastActive?: string;
  team_id?: string | null;
  function_id?: string | null;
  weight?: number;
  team?: Team;
  function?: TeamFunction;
  google_refresh_token_vault_key?: string | null;
  google_email?: string | null;
  google_calendar_id?: string | null;
  google_timezone?: string | null;
  google_connected_at?: string | null;
  google_last_sync_at?: string | null;
  is_available_for_visits?: boolean;
  // Link com auth.users (NULL enquanto o corretor não aceitou o convite).
  // Aliased como auth_user_id em consumidores que querem deixar a intenção
  // explícita; ambos referenciam a coluna team_members.user_id no banco.
  user_id?: string | null;
  auth_user_id?: string | null;
}

export interface Team {
  id: string;
  name: string;
  description: string | null;
  color: string | null;
  is_active: boolean | null;
  created_at: string;
  updated_at: string;
  serves_transaction?: string[] | null;
}

export interface TeamFunction {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean | null;
  created_at: string;
  updated_at: string;
}

export interface Message {
  id: string;
  content: string;
  timestamp: string;
  direction: MessageDirection;
  type: MessageType;
  status: 'sent' | 'delivered' | 'read';
}

export interface Conversation {
  id: string;
  contactName: string;
  contactPhone: string;
  contactAvatar: string;
  lastMessage: string;
  lastMessageTime: string;
  unreadCount: number;
  tags: string[];
  messages: Message[];
}

// Metadata for AI-created appointments
export interface AppointmentMetadata {
  source?: 'nina_ai' | 'manual';
  conversation_id?: string;
  created_at_conversation?: string;
}

export interface Contact {
  id: string;
  name: string;
  phone: string;
  email: string;
  status: 'lead' | 'customer' | 'churned';
  lastContact: string;
}

export interface StatMetric {
  label: string;
  value: string;
  trend: string;
  trendUp: boolean;
}

export interface Appointment {
  id: string;
  title: string;
  date: string;
  time: string;
  duration: number;
  type: 'visitacao' | 'consultoria' | 'assinatura_contrato' | 'vistoria' | 'avaliacao' | 'meeting' | 'demo' | 'support' | 'followup';
  description?: string;
  attendees?: string[];
  contact_id?: string;
  contact?: {
    id: string;
    name: string | null;
    phone_number: string;
  };
  metadata?: AppointmentMetadata;
  property_id?: string | null;
  property?: {
    id: string;
    code: string | null;
    title: string | null;
    neighborhood: string | null;
    photos: string[];
  };
}

export interface Deal {
  id: string;
  title: string;
  company: string;
  value: number;
  stage: string;
  stageId?: string; // New: reference to pipeline_stages
  ownerAvatar: string;
  ownerId?: string;
  ownerName?: string;
  tags: string[];
  dueDate?: string;
  priority: 'low' | 'medium' | 'high';
  contactId?: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  wonAt?: string;
  lostAt?: string;
  lostReason?: string;
  clientMemory?: ClientMemory;
  conversationId?: string;
  // Imóvel relacionado (Fase 4) — lido de deals.metadata.{property_id, property_code}
  propertyId?: string;
  propertyCode?: string;
}

export interface DealActivity {
  id: string;
  dealId: string;
  type: 'note' | 'call' | 'email' | 'meeting' | 'task';
  title: string;
  description?: string;
  scheduledAt?: string;
  completedAt?: string;
  isCompleted: boolean;
  createdBy?: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface KanbanColumn {
  id: string;
  title: string;
  color: string;
  position: number;
  isSystem: boolean;
  isActive: boolean;
  isAiManaged: boolean;
  aiTriggerCriteria: string | null;
}


export interface TagDefinition {
  id: string;
  key: string;
  label: string;
  color: string;
  category: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// ============= Database Types (Real Supabase Schema) =============
export type ConversationStatus = 'nina' | 'human' | 'paused';
export type MessageFromType = 'user' | 'nina' | 'human';
export type DBMessageStatus = 'sent' | 'delivered' | 'read' | 'failed' | 'processing';
export type DBMessageType = 'text' | 'audio' | 'image' | 'document' | 'video';

export interface PropertyPreferences {
  type: string[];
  neighborhoods: string[];
  bedrooms_min: number | null;
  bathrooms_min: number | null;
  parking_spots_min: number | null;
  budget_min: number | null;
  budget_max: number | null;
  must_haves: string[];
  deal_breakers: string[];
  purchase_intent: 'comprar' | 'alugar' | 'investimento' | 'unknown';
}

export interface FinancialProfile {
  monthly_income: number | null;
  entry_available: number | null;
  needs_financing: boolean | null;
  fgts_available: number | null;
  credit_score_estimate: 'low' | 'medium' | 'high' | 'unknown';
}

export interface TimelineIntent {
  urgency: 'low' | 'medium' | 'high' | 'unknown';
  move_date_target: string | null;
  reason: string;
}

export interface ViewedProperty {
  property_id: string;
  viewed_at: string;
  reaction_score: number;
}

// ============= Imóveis (Fase 3 schema, UI Fase 4) =============
export type PropertyType =
  | 'apartamento'
  | 'casa'
  | 'cobertura'
  | 'loft'
  | 'sobrado'
  | 'comercial'
  | 'lote'
  | 'galpao';

export type PropertyTransaction = 'venda' | 'aluguel' | 'venda_aluguel' | 'permuta';

export type PropertyStatus =
  | 'disponivel'
  | 'reservado'
  | 'vendido'
  | 'alugado'
  | 'indisponivel';

export interface Property {
  id: string;
  code: string | null;
  title: string | null;
  type: PropertyType | null;
  transaction: PropertyTransaction | null;
  status: PropertyStatus;
  price_sale: number | null;
  price_rent: number | null;
  address: string | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  zipcode: string | null;
  area_total: number | null;
  area_util: number | null;
  bedrooms: number;
  suites: number;
  bathrooms: number;
  parking_spots: number;
  condominium_fee: number | null;
  iptu_annual: number | null;
  year_built: number | null;
  features: string[];
  photos: string[];
  description: string | null;
  is_featured: boolean;
  created_at: string;
  updated_at: string;
}

export type PropertyInterestLevel = 'low' | 'medium' | 'high';

export interface PropertyInterest {
  id: string;
  contact_id: string;
  property_id: string;
  interest_level: PropertyInterestLevel;
  notes: string | null;
  recommended_at: string | null;
  created_at: string;
  property?: Property;
  contact?: { id: string; name: string | null; phone_number: string };
}

export interface PropertyFilters {
  search?: string;
  type?: PropertyType | 'all';
  transaction?: PropertyTransaction | 'all';
  status?: PropertyStatus | 'all';
  neighborhood?: string;
  bedrooms_min?: number;
  price_min?: number;
  price_max?: number;
}

export interface ClientMemory {
  last_updated: string | null;
  lead_profile: {
    interests: string[];
    lead_stage: string;
    objections: string[];
    products_discussed: string[];
    communication_style: string;
    qualification_score: number;
    property_preferences?: PropertyPreferences;
    financial_profile?: FinancialProfile;
    timeline_intent?: TimelineIntent;
    viewed_properties?: ViewedProperty[];
  };
  sales_intelligence: {
    pain_points: string[];
    next_best_action: string;
    budget_indication: string;
    decision_timeline: string;
  };
  interaction_summary: {
    response_pattern: string;
    last_contact_reason: string;
    total_conversations: number;
    preferred_contact_time: string;
  };
  conversation_history: Array<{
    timestamp: string;
    user_summary: string;
    ai_action: string;
  }>;
}

export interface DBContact {
  id: string;
  phone_number: string;
  whatsapp_id: string | null;
  name: string | null;
  call_name: string | null;
  email: string | null;
  profile_picture_url: string | null;
  tags: string[];
  notes: string | null;
  is_business: boolean;
  is_blocked: boolean;
  blocked_at: string | null;
  blocked_reason: string | null;
  client_memory: ClientMemory;
  first_contact_date: string;
  last_activity: string;
  created_at: string;
  updated_at: string;
}

export interface DBConversation {
  id: string;
  contact_id: string;
  status: ConversationStatus;
  is_active: boolean;
  assigned_user_id: string | null;
  assigned_team: string | null;
  tags: string[];
  metadata: Record<string, any>;
  nina_context: Record<string, any>;
  started_at: string;
  last_message_at: string;
  created_at: string;
  updated_at: string;
  // Joined data
  contact?: DBContact;
  messages?: DBMessage[];
}

export interface DBMessage {
  id: string;
  conversation_id: string;
  whatsapp_message_id: string | null;
  content: string | null;
  type: DBMessageType;
  from_type: MessageFromType;
  status: DBMessageStatus;
  media_url: string | null;
  media_type: string | null;
  reply_to_id: string | null;
  processed_by_nina: boolean;
  nina_response_time: number | null;
  metadata: Record<string, any>;
  sent_at: string;
  delivered_at: string | null;
  read_at: string | null;
  created_at: string;
}

// ============= Transformed Types for UI =============
export interface UIConversation {
  id: string;
  contactId: string;
  contactName: string;
  contactPhone: string;
  contactAvatar: string;
  contactEmail: string | null;
  status: ConversationStatus;
  isActive: boolean;
  assignedTeam: string | null;
  assignedUserId: string | null;
  assignedUserName: string | null;
  lastMessage: string;
  lastMessageTime: string;
  unreadCount: number;
  tags: string[];
  messages: UIMessage[];
  clientMemory: ClientMemory;
  notes: string | null;
}

export interface UIMessage {
  id: string;
  content: string;
  timestamp: string;
  direction: MessageDirection;
  type: MessageType;
  status: 'sent' | 'delivered' | 'read';
  fromType: MessageFromType;
  mediaUrl: string | null;
  whatsappMessageId: string | null;
}

// ============= Utility Functions =============
export function transformDBToUIConversation(
  conv: DBConversation,
  messages: DBMessage[]
): UIConversation {
  const sortedMessages = [...messages].sort(
    (a, b) => new Date(a.sent_at).getTime() - new Date(b.sent_at).getTime()
  );

  const lastMsg = sortedMessages[sortedMessages.length - 1];
  const unreadCount = messages.filter(
    m => m.from_type === 'user' && m.status !== 'read'
  ).length;

  return {
    id: conv.id,
    contactId: conv.contact_id,
    contactName: conv.contact?.name || conv.contact?.call_name || conv.contact?.phone_number || 'Desconhecido',
    contactPhone: conv.contact?.phone_number || '',
    contactAvatar: conv.contact?.profile_picture_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(conv.contact?.name || 'U')}&background=0ea5e9&color=fff`,
    contactEmail: conv.contact?.email || null,
    status: conv.status,
    isActive: conv.is_active,
    assignedTeam: conv.assigned_team,
    assignedUserId: conv.assigned_user_id,
    assignedUserName: null, // Will be populated if needed
    lastMessage: lastMsg?.content || '',
    lastMessageTime: formatRelativeTime(conv.last_message_at),
    unreadCount,
    tags: [...(conv.tags || []), ...(conv.contact?.tags || [])],
    messages: sortedMessages.map(transformDBToUIMessage),
    clientMemory: conv.contact?.client_memory || getDefaultClientMemory(),
    notes: conv.contact?.notes || null
  };
}

export function transformDBToUIMessage(msg: DBMessage): UIMessage {
  return {
    id: msg.id,
    content: msg.content || '',
    timestamp: formatMessageTime(msg.sent_at),
    direction: msg.from_type === 'user' ? MessageDirection.INCOMING : MessageDirection.OUTGOING,
    type: mapDBMessageType(msg.type),
    status: mapDBMessageStatus(msg.status),
    fromType: msg.from_type,
    mediaUrl: msg.media_url,
    whatsappMessageId: msg.whatsapp_message_id
  };
}

function mapDBMessageType(type: DBMessageType): MessageType {
  switch (type) {
    case 'image': return MessageType.IMAGE;
    case 'audio': return MessageType.AUDIO;
    default: return MessageType.TEXT;
  }
}

function mapDBMessageStatus(status: DBMessageStatus): 'sent' | 'delivered' | 'read' {
  switch (status) {
    case 'read': return 'read';
    case 'delivered': return 'delivered';
    default: return 'sent';
  }
}

function formatRelativeTime(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Agora';
  if (diffMins < 60) return `${diffMins}min`;
  if (diffHours < 24) return `${diffHours}h`;
  if (diffDays === 1) return 'Ontem';
  if (diffDays < 7) return `${diffDays}d`;
  
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

function formatMessageTime(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function getDefaultClientMemory(): ClientMemory {
  return {
    last_updated: null,
    lead_profile: {
      interests: [],
      lead_stage: 'new',
      objections: [],
      products_discussed: [],
      communication_style: 'unknown',
      qualification_score: 0,
      property_preferences: {
        type: [],
        neighborhoods: [],
        bedrooms_min: null,
        bathrooms_min: null,
        parking_spots_min: null,
        budget_min: null,
        budget_max: null,
        must_haves: [],
        deal_breakers: [],
        purchase_intent: 'unknown'
      },
      financial_profile: {
        monthly_income: null,
        entry_available: null,
        needs_financing: null,
        fgts_available: null,
        credit_score_estimate: 'unknown'
      },
      timeline_intent: {
        urgency: 'unknown',
        move_date_target: null,
        reason: ''
      },
      viewed_properties: []
    },
    sales_intelligence: {
      pain_points: [],
      next_best_action: 'qualify',
      budget_indication: 'unknown',
      decision_timeline: 'unknown'
    },
    interaction_summary: {
      response_pattern: 'unknown',
      last_contact_reason: '',
      total_conversations: 0,
      preferred_contact_time: 'unknown'
    },
    conversation_history: []
  };
}
