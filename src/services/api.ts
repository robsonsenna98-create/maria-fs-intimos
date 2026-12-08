import { supabase } from '@/integrations/supabase/client';
import {
  Contact,
  StatMetric,
  TeamMember,
  Appointment,
  Deal,
  DBConversation,
  DBMessage,
  UIConversation,
  FSProduct,
  FSProductVariant,
  FSProductFilters,
  FSStockMovement,
  transformDBToUIConversation
} from '../types';
import { MOCK_CONTACTS, MOCK_TEAM, MOCK_APPOINTMENTS, MOCK_DEALS } from '../constants';

// Helper function to get current user ID
const getCurrentUserId = async (): Promise<string> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('User not authenticated');
  return user.id;
};

// Cache for system stage IDs (Ganho/Perdido) - keyed by user_id for multi-tenant
const systemStagesCacheByUser: Map<string, { ganhoId: string | null; perdidoId: string | null }> = new Map();

// Helper function to get system stage IDs dynamically
const getSystemStageIds = async (): Promise<{ ganhoId: string | null; perdidoId: string | null }> => {
  const userId = await getCurrentUserId();
  
  if (systemStagesCacheByUser.has(userId)) {
    return systemStagesCacheByUser.get(userId)!;
  }
  
  const { data: stages } = await supabase
    .from('pipeline_stages')
    .select('id, title, is_system')
    .eq('is_system', true)
    .eq('is_active', true);
  
  const ganhoStage = stages?.find(s => s.title.toLowerCase() === 'ganho');
  const perdidoStage = stages?.find(s => s.title.toLowerCase() === 'perdido');
  
  const result = {
    ganhoId: ganhoStage?.id || null,
    perdidoId: perdidoStage?.id || null
  };
  
  systemStagesCacheByUser.set(userId, result);
  return result;
};

// Clear cache (call when stages are modified)
export const clearStagesCache = () => {
  systemStagesCacheByUser.clear();
};

// Helper functions for dashboard metrics
const formatResponseTime = (ms: number): string => {
  if (!ms || ms === 0) return '0s';
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}m ${remainingSeconds}s`;
};

const calculateTrend = (today: number, yesterday: number): string => {
  if (yesterday === 0) return today > 0 ? '+100%' : '0%';
  const diff = ((today - yesterday) / yesterday) * 100;
  return `${diff >= 0 ? '+' : ''}${diff.toFixed(0)}%`;
};

const formatCurrency = (value: number): string => {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  }).format(value);
};

const getDayName = (date: Date): string => {
  const days = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  return days[date.getDay()];
};

const getDateString = (date: Date): string => {
  return date.toISOString().split('T')[0];
};

export const api = {
  /**
   * Fetch dashboard metrics with real data from Supabase
   * @param days - Number of days to fetch (1 = today, 7 = last 7 days, 30 = last 30 days)
   */
  fetchDashboardMetrics: async (days: number = 1): Promise<StatMetric[]> => {
    const now = new Date();
    now.setHours(23, 59, 59, 999);
    
    // Period start
    const periodStart = new Date();
    periodStart.setDate(periodStart.getDate() - (days - 1));
    periodStart.setHours(0, 0, 0, 0);
    const periodStartStr = periodStart.toISOString();
    
    // Previous period for comparison
    const prevPeriodEnd = new Date(periodStart);
    prevPeriodEnd.setMilliseconds(-1);
    const prevPeriodEndStr = prevPeriodEnd.toISOString();
    
    const prevPeriodStart = new Date(periodStart);
    prevPeriodStart.setDate(prevPeriodStart.getDate() - days);
    const prevPeriodStartStr = prevPeriodStart.toISOString();

    try {
      // Fetch all metrics in parallel
      const [
        messagesPeriodResult,
        messagesPrevResult,
        contactsPeriodResult,
        contactsPrevResult,
        wonDealsPeriodResult,
        wonDealsPrevResult,
        appointmentsPeriodResult,
        appointmentsPrevResult,
        avgResponseResult
      ] = await Promise.all([
        // Atendimentos = conversas únicas com atividade no período
        supabase
          .from('conversations')
          .select('id', { count: 'exact', head: true })
          .gte('last_message_at', periodStartStr),
        // Atendimentos no período anterior
        supabase
          .from('conversations')
          .select('id', { count: 'exact', head: true })
          .gte('last_message_at', prevPeriodStartStr)
          .lt('last_message_at', periodStartStr),
        // New contacts in period
        supabase
          .from('contacts')
          .select('id', { count: 'exact', head: true })
          .gte('created_at', periodStartStr),
        // New contacts in previous period
        supabase
          .from('contacts')
          .select('id', { count: 'exact', head: true })
          .gte('created_at', prevPeriodStartStr)
          .lt('created_at', periodStartStr),
        // Won deals in period
        supabase
          .from('deals')
          .select('id', { count: 'exact', head: true })
          .not('won_at', 'is', null)
          .gte('won_at', periodStartStr),
        // Won deals in previous period
        supabase
          .from('deals')
          .select('id', { count: 'exact', head: true })
          .not('won_at', 'is', null)
          .gte('won_at', prevPeriodStartStr)
          .lt('won_at', periodStartStr),
        // Appointments in period
        supabase
          .from('appointments')
          .select('id', { count: 'exact', head: true })
          .gte('created_at', periodStartStr),
        // Appointments in previous period
        supabase
          .from('appointments')
          .select('id', { count: 'exact', head: true })
          .gte('created_at', prevPeriodStartStr)
          .lt('created_at', periodStartStr),
        // Average response time (for the period)
        supabase
          .from('messages')
          .select('nina_response_time')
          .not('nina_response_time', 'is', null)
          .gt('nina_response_time', 0)
          .gte('sent_at', periodStartStr)
      ]);

      const atendimentosPeriod = messagesPeriodResult.count || 0;
      const atendimentosPrev = messagesPrevResult.count || 0;
      const contactsPeriod = contactsPeriodResult.count || 0;
      const contactsPrev = contactsPrevResult.count || 0;
      
      // Conversões = deals ganhos + appointments agendados
      const conversionsPeriod = (wonDealsPeriodResult.count || 0) + (appointmentsPeriodResult.count || 0);
      const conversionsPrev = (wonDealsPrevResult.count || 0) + (appointmentsPrevResult.count || 0);
      
      const responseTimes = (avgResponseResult.data?.map(m => m.nina_response_time).filter((v): v is number => v !== null && v !== undefined)) || [];
      const avgResponseMs = responseTimes.length > 0 
        ? responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length 
        : 0;

      return [
        {
          label: 'Atendimentos',
          value: atendimentosPeriod.toString(),
          trend: calculateTrend(atendimentosPeriod, atendimentosPrev),
          trendUp: atendimentosPeriod >= atendimentosPrev
        },
        {
          label: 'Conversões',
          value: conversionsPeriod.toString(),
          trend: calculateTrend(conversionsPeriod, conversionsPrev),
          trendUp: conversionsPeriod >= conversionsPrev
        },
        {
          label: 'Tempo Médio',
          value: formatResponseTime(avgResponseMs),
          trend: '-',
          trendUp: true
        },
        {
          label: 'Novos Leads',
          value: contactsPeriod.toString(),
          trend: calculateTrend(contactsPeriod, contactsPrev),
          trendUp: contactsPeriod >= contactsPrev
        }
      ];
    } catch (error) {
      console.error('[API] Error fetching dashboard metrics:', error);
      // Return fallback metrics
      return [
        { label: 'Atendimentos', value: '0', trend: '0%', trendUp: true },
        { label: 'Conversões', value: '0', trend: '0%', trendUp: true },
        { label: 'Tempo Médio', value: '0s', trend: '-', trendUp: true },
        { label: 'Novos Leads', value: '0', trend: '0%', trendUp: true }
      ];
    }
  },

  /**
   * Fetch chart data for the specified number of days
   * @param days - Number of days to fetch
   */
  fetchChartData: async (days: number = 7): Promise<any[]> => {
    const periodStart = new Date();
    periodStart.setDate(periodStart.getDate() - (days - 1));
    periodStart.setHours(0, 0, 0, 0);

    try {
      const [messagesResult, dealsResult, appointmentsResult] = await Promise.all([
        supabase
          .from('messages')
          .select('sent_at')
          .gte('sent_at', periodStart.toISOString()),
        supabase
          .from('deals')
          .select('won_at')
          .not('won_at', 'is', null)
          .gte('won_at', periodStart.toISOString()),
        supabase
          .from('appointments')
          .select('created_at')
          .gte('created_at', periodStart.toISOString())
      ]);

      // Group messages by day
      const messagesMap = new Map<string, number>();
      (messagesResult.data || []).forEach(m => {
        const dateStr = getDateString(new Date(m.sent_at));
        messagesMap.set(dateStr, (messagesMap.get(dateStr) || 0) + 1);
      });

      // Group conversions by day (deals + appointments)
      const conversionsMap = new Map<string, number>();
      (dealsResult.data || []).forEach(d => {
        if (d.won_at) {
          const dateStr = getDateString(new Date(d.won_at));
          conversionsMap.set(dateStr, (conversionsMap.get(dateStr) || 0) + 1);
        }
      });
      (appointmentsResult.data || []).forEach(a => {
        if (a.created_at) {
          const dateStr = getDateString(new Date(a.created_at));
          conversionsMap.set(dateStr, (conversionsMap.get(dateStr) || 0) + 1);
        }
      });

      // Generate days
      const result = [];
      for (let i = days - 1; i >= 0; i--) {
        const date = new Date();
        date.setDate(date.getDate() - i);
        const dateStr = getDateString(date);
        
        // Format name based on number of days
        let name: string;
        if (days === 1) {
          name = 'Hoje';
        } else if (days <= 7) {
          name = getDayName(date);
        } else {
          name = `${date.getDate()}/${date.getMonth() + 1}`;
        }
        
        result.push({
          name,
          chats: messagesMap.get(dateStr) || 0,
          sales: conversionsMap.get(dateStr) || 0
        });
      }

      return result;
    } catch (error) {
      console.error('[API] Error fetching chart data:', error);
      // Return empty data
      const result = [];
      for (let i = days - 1; i >= 0; i--) {
        const date = new Date();
        date.setDate(date.getDate() - i);
        result.push({
          name: days === 1 ? 'Hoje' : (days <= 7 ? getDayName(date) : `${date.getDate()}/${date.getMonth() + 1}`),
          chats: 0,
          sales: 0
        });
      }
      return result;
    }
  },

  /**
   * Fetch contacts from database
   */
  createContact: async (input: {
    name: string;
    phone: string;
    email?: string;
    call_name?: string;
    notes?: string;
  }): Promise<Contact> => {
    const userId = await getCurrentUserId();
    const phone_number = (input.phone || '').replace(/\D/g, '');
    if (!phone_number) throw new Error('Telefone inválido');
    if (!input.name?.trim()) throw new Error('Nome obrigatório');

    const { data, error } = await supabase
      .from('contacts')
      .insert({
        phone_number,
        name: input.name.trim(),
        call_name: input.call_name?.trim() || null,
        email: input.email?.trim() || null,
        notes: input.notes?.trim() || null,
        user_id: userId,
      })
      .select()
      .single();

    if (error) {
      // 23505 = unique violation (phone_number already exists)
      if ((error as any).code === '23505') {
        throw new Error('Já existe um contato com esse telefone');
      }
      throw error;
    }

    return {
      id: data.id,
      name: data.name || data.call_name || data.phone_number,
      phone: data.phone_number,
      email: data.email || '',
      status: 'lead' as const,
      lastContact: new Date(data.last_activity).toLocaleDateString('pt-BR'),
    };
  },

  fetchContacts: async (): Promise<Contact[]> => {
    const { data, error } = await supabase
      .from('contacts')
      .select('*')
      .order('last_activity', { ascending: false })
      .limit(100);

    if (error) {
      console.error('[API] Error fetching contacts:', error);
      return []; // Return empty array on error
    }

    if (!data || data.length === 0) {
      return []; // Return empty array if no data
    }

    return data.map(c => ({
      id: c.id,
      name: c.name || c.call_name || c.phone_number,
      phone: c.phone_number,
      email: c.email || '',
      status: 'lead' as const, // Map from tags or client_memory in future
      lastContact: new Date(c.last_activity).toLocaleDateString('pt-BR')
    }));
  },

  /**
   * Fetch team members from database
   */
  fetchTeam: async (): Promise<TeamMember[]> => {
    const { data, error } = await supabase
      .from('team_members')
      .select(`
        *,
        team:teams(*),
        function:team_functions(*)
      `)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[API] Error fetching team members:', error);
      return [];
    }

    if (!data || data.length === 0) {
      return [];
    }

    return data.map((m: any) => ({
      id: m.id,
      name: m.name,
      email: m.email,
      role: m.role as 'admin' | 'manager' | 'agent',
      status: m.status as 'active' | 'invited' | 'disabled',
      avatar: m.avatar || `https://ui-avatars.com/api/?name=${m.name.replace(' ', '+')}&background=random`,
      lastActive: m.last_active || undefined,
      team_id: m.team_id,
      function_id: m.function_id,
      weight: m.weight ?? undefined,
      team: m.team as any,
      function: m.function as any,
      google_email: m.google_email ?? null,
      google_calendar_id: m.google_calendar_id ?? null,
      google_timezone: m.google_timezone ?? null,
      google_connected_at: m.google_connected_at ?? null,
      google_last_sync_at: m.google_last_sync_at ?? null,
      google_refresh_token_vault_key: m.google_refresh_token_vault_key ?? null,
      is_available_for_visits: m.is_available_for_visits ?? true,
      // auth_user_id é a coluna canônica adicionada pela migration de convite.
      // user_id é mantido como alias para componentes legados que ainda
      // referenciam o nome antigo.
      auth_user_id: m.auth_user_id ?? m.user_id ?? null,
      user_id: m.auth_user_id ?? m.user_id ?? null,
    }));
  },

  /**
   * Create team member
   */
  createTeamMember: async (member: {
    name: string;
    email: string;
    role: 'admin' | 'manager' | 'agent';
    team_id?: string;
    function_id?: string;
    weight?: number;
  }): Promise<TeamMember> => {
    const userId = await getCurrentUserId();
    
    const { data, error } = await supabase
      .from('team_members')
      .insert({
        name: member.name,
        email: member.email,
        role: member.role,
        team_id: member.team_id,
        function_id: member.function_id,
        weight: member.weight || 1,
        status: 'invited',
        user_id: null
      })
      .select()
      .single();

    if (error) {
      console.error('[API] Error creating team member:', error);
      throw error;
    }

    return {
      id: data.id,
      name: data.name,
      email: data.email,
      role: data.role as 'admin' | 'manager' | 'agent',
      status: data.status as 'active' | 'invited' | 'disabled',
      avatar: data.avatar || `https://ui-avatars.com/api/?name=${data.name.replace(' ', '+')}&background=random`,
      team_id: data.team_id,
      function_id: data.function_id,
      weight: data.weight ?? undefined
    };
  },

  /**
   * Update team member
   */
  updateTeamMember: async (id: string, updates: Partial<{
    name: string;
    email: string;
    role: 'admin' | 'manager' | 'agent';
    status: 'active' | 'invited' | 'disabled';
    team_id: string | null;
    function_id: string | null;
    weight: number;
  }>): Promise<void> => {
    const { error } = await supabase
      .from('team_members')
      .update(updates)
      .eq('id', id);

    if (error) {
      console.error('[API] Error updating team member:', error);
      throw error;
    }
  },

  /**
   * Delete team member
   */
  deleteTeamMember: async (id: string): Promise<void> => {
    const { error } = await supabase
      .from('team_members')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('[API] Error deleting team member:', error);
      throw error;
    }
  },

  /**
   * Fetch teams
   */
  fetchTeams: async () => {
    const { data, error } = await supabase
      .from('teams')
      .select('*')
      .eq('is_active', true)
      .order('name', { ascending: true });

    if (error) {
      console.error('[API] Error fetching teams:', error);
      throw error;
    }

    return data || [];
  },

  /**
   * Create team
   */
  createTeam: async (team: { name: string; description?: string; color?: string }) => {
    const userId = await getCurrentUserId();
    // CRM teams.org_id is NOT NULL — read it from the user's CRM profile.
    const { data: profile } = await supabase.from('profiles').select('org_id').eq('id', userId).maybeSingle();
    const orgId = (profile as any)?.org_id;
    if (!orgId) throw new Error('Usuário sem empresa (org_id) — não é possível criar a equipe.');

    const { data, error } = await supabase
      .from('teams')
      .insert({
        org_id: orgId,
        name: team.name,
        description: team.description,
        color: team.color || '#3b82f6',
        user_id: null
      })
      .select()
      .single();

    if (error) {
      console.error('[API] Error creating team:', error);
      throw error;
    }

    return data;
  },

  /**
   * Update team
   */
  updateTeam: async (id: string, updates: Partial<{ name: string; description: string; color: string }>) => {
    const { error } = await supabase
      .from('teams')
      .update(updates)
      .eq('id', id);

    if (error) {
      console.error('[API] Error updating team:', error);
      throw error;
    }
  },

  /**
   * Delete team
   */
  deleteTeam: async (id: string) => {
    const { error } = await supabase
      .from('teams')
      .update({ is_active: false })
      .eq('id', id);

    if (error) {
      console.error('[API] Error deleting team:', error);
      throw error;
    }
  },

  /**
   * Fetch team functions
   */
  fetchTeamFunctions: async () => {
    const { data, error } = await supabase
      .from('team_functions')
      .select('*')
      .eq('is_active', true)
      .order('name', { ascending: true });

    if (error) {
      console.error('[API] Error fetching team functions:', error);
      throw error;
    }

    return data || [];
  },

  /**
   * Create team function
   */
  createTeamFunction: async (func: { name: string; description?: string }) => {
    const userId = await getCurrentUserId();
    
    const { data, error } = await supabase
      .from('team_functions')
      .insert({
        name: func.name,
        description: func.description,
        user_id: null
      })
      .select()
      .single();

    if (error) {
      console.error('[API] Error creating team function:', error);
      throw error;
    }

    return data;
  },

  /**
   * Update team function
   */
  updateTeamFunction: async (id: string, updates: Partial<{ name: string; description: string }>) => {
    const { error } = await supabase
      .from('team_functions')
      .update(updates)
      .eq('id', id);

    if (error) {
      console.error('[API] Error updating team function:', error);
      throw error;
    }
  },

  /**
   * Delete team function
   */
  deleteTeamFunction: async (id: string) => {
    const { error } = await supabase
      .from('team_functions')
      .update({ is_active: false })
      .eq('id', id);

    if (error) {
      console.error('[API] Error deleting team function:', error);
      throw error;
    }
  },

  /**
   * Fetch appointments from database
   */
  fetchAppointments: async (): Promise<Appointment[]> => {
    const { data, error } = await supabase
      .from('appointments')
      .select(`
        *,
        contact:contacts(id, name, phone_number)
      `)
      .order('date', { ascending: true })
      .order('time', { ascending: true });

    if (error) {
      console.error('[API] Error fetching appointments:', error);
      return []; // Return empty array on error
    }

    if (!data || data.length === 0) {
      return [];
    }

    return data.map((a: any) => ({
      id: a.id,
      title: a.title,
      date: a.date,
      time: a.time,
      duration: a.duration,
      type: a.type as Appointment['type'],
      description: a.description ?? undefined,
      attendees: a.attendees || [],
      contact_id: a.contact_id ?? undefined,
      contact: a.contact ? {
        id: a.contact.id,
        name: a.contact.name,
        phone_number: a.contact.phone_number
      } : undefined,
      metadata: a.metadata as Appointment['metadata'],
      property_id: a.property_id ?? null,
    }));
  },

  /**
   * Create new appointment
   */
  createAppointment: async (appointment: {
    title: string;
    description?: string;
    date: string;
    time: string;
    duration?: number;
    type: Appointment['type'];
    attendees?: string[];
    contact_id?: string;
    meeting_url?: string;
  }): Promise<Appointment> => {
    const userId = await getCurrentUserId();

    const { data, error } = await supabase
      .from('appointments')
      .insert({
        title: appointment.title,
        description: appointment.description,
        date: appointment.date,
        time: appointment.time,
        duration: appointment.duration || 60,
        type: appointment.type as any,
        attendees: appointment.attendees || [],
        contact_id: appointment.contact_id,
        meeting_url: appointment.meeting_url,
        status: 'scheduled',
        user_id: userId
      } as any)
      .select()
      .single();

    if (error) {
      console.error('[API] Error creating appointment:', error);
      throw error;
    }

    return {
      id: data.id,
      title: data.title,
      date: data.date,
      time: data.time,
      duration: data.duration,
      type: data.type as Appointment['type'],
      description: data.description ?? undefined,
      attendees: data.attendees || [],
      property_id: (data as any).property_id ?? null,
    };
  },

  /**
   * Update existing appointment
   */
  updateAppointment: async (id: string, updates: Partial<{
    title: string;
    description: string;
    date: string;
    time: string;
    duration: number;
    type: Appointment['type'];
    attendees: string[];
    meeting_url: string;
    status: string;
    contact_id: string;
    property_id: string | null;
  }>): Promise<void> => {
    const { error } = await supabase
      .from('appointments')
      .update(updates as any)
      .eq('id', id);

    if (error) {
      console.error('[API] Error updating appointment:', error);
      throw error;
    }
  },

  /**
   * Delete appointment
   */
  deleteAppointment: async (id: string): Promise<void> => {
    const { error } = await supabase
      .from('appointments')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('[API] Error deleting appointment:', error);
      throw error;
    }
  },
  
  /**
   * Fetch pipeline/deals with real data
   */
  fetchPipeline: async (): Promise<Deal[]> => {
    const { data, error } = await supabase
      .from('deals')
      .select(`
        *,
        contact:contacts(name, call_name, phone_number, email, client_memory),
        owner:team_members(name, avatar)
      `)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[API] Error fetching pipeline:', error);
      return [];
    }

    // Buscar conversation IDs para cada deal com contact_id
    const contactIds = (data?.filter(d => d.contact_id).map(d => d.contact_id) || []).filter((id): id is string => id !== null);
    
    const { data: conversations } = await supabase
      .from('conversations')
      .select('id, contact_id')
      .in('contact_id', contactIds);

    const convMap = new Map(conversations?.map(c => [c.contact_id, c.id]) || []);

    return (data || []).map((d: any) => ({
      id: d.id,
      title: d.title,
      company: d.company || d.contact?.name || d.contact?.call_name || 'Sem empresa',
      value: Number(d.value) || 0,
      stage: d.stage,
      stageId: d.stage_id,
      ownerAvatar: d.owner?.avatar || 'https://ui-avatars.com/api/?name=NA&background=334155&color=fff',
      ownerId: d.owner_id,
      ownerName: d.owner?.name,
      tags: d.tags || [],
      dueDate: d.due_date,
      priority: (d.priority || 'medium') as 'low' | 'medium' | 'high',
      contactId: d.contact_id,
      contactName: d.contact?.name || d.contact?.call_name,
      contactPhone: d.contact?.phone_number,
      contactEmail: d.contact?.email,
      wonAt: d.won_at,
      lostAt: d.lost_at,
      lostReason: d.lost_reason,
      clientMemory: d.contact?.client_memory || null,
      conversationId: convMap.get(d.contact_id) || undefined,
      propertyId: d.metadata?.property_id ?? undefined,
      propertyCode: d.metadata?.property_code ?? undefined,
    }));
  },

  // Pipeline Stages CRUD
  fetchPipelineStages: async (): Promise<any[]> => {
    const userId = await getCurrentUserId();
    
    const { data, error } = await supabase
      .from('pipeline_stages')
      .select('*')
      .eq('is_active', true)
      .order('position', { ascending: true });

    if (error) {
      console.error('Error fetching pipeline stages:', error);
      throw error;
    }

    return data.map(stage => ({
      id: stage.id,
      title: stage.title,
      color: stage.color,
      position: stage.position,
      isSystem: stage.is_system,
      isActive: stage.is_active,
      isAiManaged: stage.is_ai_managed || false,
      aiTriggerCriteria: stage.ai_trigger_criteria
    }));
  },

  createPipelineStage: async (stage: { title: string; color: string; isAiManaged?: boolean; aiTriggerCriteria?: string }): Promise<any> => {
    const userId = await getCurrentUserId();

    // CRM pipeline_stages requires org_id, pipeline_id and name (NOT NULL).
    const { data: profile } = await supabase.from('profiles').select('org_id').eq('id', userId).maybeSingle();
    const orgId = (profile as any)?.org_id;
    if (!orgId) throw new Error('Usuário sem empresa (org_id) — não é possível criar o estágio.');
    const { data: pipeline } = await supabase
      .from('pipelines')
      .select('id')
      .eq('org_id', orgId)
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (!pipeline) throw new Error('Nenhum pipeline encontrado para a empresa — faça login novamente para inicializar o sistema.');

    // Get the highest position for all active stages
    const { data: stages } = await supabase
      .from('pipeline_stages')
      .select('position')
      .eq('is_active', true)
      .order('position', { ascending: false })
      .limit(1);

    const nextPosition = stages && stages.length > 0 ? stages[0].position + 1 : 0;

    const { data, error } = await supabase
      .from('pipeline_stages')
      .insert({
        org_id: orgId,
        pipeline_id: (pipeline as any).id,
        name: stage.title,
        title: stage.title,
        order: nextPosition,
        color: stage.color,
        position: nextPosition,
        is_system: false,
        is_active: true,
        is_ai_managed: stage.isAiManaged || false,
        ai_trigger_criteria: stage.aiTriggerCriteria || null,
        user_id: null
      })
      .select()
      .single();

    if (error) {
      console.error('Error creating pipeline stage:', error);
      throw error;
    }

    // Clear cache since stages changed
    clearStagesCache();

    return {
      id: data.id,
      title: data.title,
      color: data.color,
      position: data.position,
      isSystem: data.is_system,
      isActive: data.is_active,
      isAiManaged: data.is_ai_managed || false,
      aiTriggerCriteria: data.ai_trigger_criteria
    };
  },

  updatePipelineStage: async (id: string, updates: any): Promise<void> => {
    const dbUpdates: any = {};
    
    if (updates.title !== undefined) dbUpdates.title = updates.title;
    if (updates.color !== undefined) dbUpdates.color = updates.color;
    if (updates.position !== undefined) dbUpdates.position = updates.position;
    if (updates.isActive !== undefined) dbUpdates.is_active = updates.isActive;
    if (updates.isAiManaged !== undefined) dbUpdates.is_ai_managed = updates.isAiManaged;
    if (updates.aiTriggerCriteria !== undefined) dbUpdates.ai_trigger_criteria = updates.aiTriggerCriteria;

    const { error } = await supabase
      .from('pipeline_stages')
      .update(dbUpdates)
      .eq('id', id);

    if (error) {
      console.error('Error updating pipeline stage:', error);
      throw error;
    }
    
    // Clear cache since stages changed
    clearStagesCache();
  },

  deletePipelineStage: async (id: string, moveToStageId?: string): Promise<void> => {
    // If moveToStageId is provided, move all deals to that stage first
    if (moveToStageId) {
      const { error: moveError } = await supabase
        .from('deals')
        .update({ stage_id: moveToStageId })
        .eq('stage_id', id);

      if (moveError) {
        console.error('Error moving deals:', moveError);
        throw moveError;
      }
    }

    // Delete the stage
    const { error } = await supabase
      .from('pipeline_stages')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('Error deleting pipeline stage:', error);
      throw error;
    }
    
    // Clear cache since stages changed
    clearStagesCache();
  },

  reorderPipelineStages: async (stageIds: string[]): Promise<void> => {
    // Update position for each stage
    const updates = stageIds.map((id, index) => 
      supabase
        .from('pipeline_stages')
        .update({ position: index })
        .eq('id', id)
    );

    const results = await Promise.all(updates);
    
    const errors = results.filter(r => r.error);
    if (errors.length > 0) {
      console.error('Error reordering stages:', errors);
      throw errors[0].error;
    }
  },

  /**
   * Create a new deal
   */
  createDeal: async (deal: {
    contact_id: string;
    title: string;
    company?: string;
    value?: number;
    stage?: string;
    stage_id?: string;
    priority?: string;
    tags?: string[];
    due_date?: string;
    owner_id?: string;
    notes?: string;
  }): Promise<Deal> => {
    const userId = await getCurrentUserId();
    
    // Remove undefined stage_id to let DB use default
    const dealData: any = { ...deal, user_id: userId };
    if (!dealData.stage_id) {
      delete dealData.stage_id;
    }
    
    const { data, error } = await supabase
      .from('deals')
      .insert([dealData])
      .select()
      .single();

    if (error) {
      console.error('[API] Error creating deal:', error);
      throw error;
    }

    return {
      id: data.id,
      title: data.title,
      company: data.company || 'Sem empresa',
      value: Number(data.value) || 0,
      stage: data.stage || 'new',
      stageId: data.stage_id,
      ownerAvatar: 'https://ui-avatars.com/api/?name=NA&background=334155&color=fff',
      tags: data.tags || [],
      dueDate: data.due_date ?? undefined,
      priority: data.priority as 'low' | 'medium' | 'high',
    };
  },

  /**
   * Update a deal
   */
  updateDeal: async (id: string, updates: Partial<{
    title: string;
    company: string;
    value: number;
    stage: string;
    priority: string;
    tags: string[];
    due_date: string;
    owner_id: string;
    notes: string;
    lost_reason: string;
  }>): Promise<void> => {
    const { error } = await supabase
      .from('deals')
      .update(updates)
      .eq('id', id);

    if (error) {
      console.error('[API] Error updating deal:', error);
      throw error;
    }
  },

  /**
   * Delete a deal
   */
  deleteDeal: async (id: string): Promise<void> => {
    const { error } = await supabase
      .from('deals')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('[API] Error deleting deal:', error);
      throw error;
    }
  },

  /**
   * Move deal to a new stage
   * Clears won_at/lost_at/lost_reason when moving away from Ganho/Perdido
   */
  moveDealStage: async (id: string, newStageId: string): Promise<void> => {
    const { ganhoId, perdidoId } = await getSystemStageIds();
    
    // Build update object - clear won_at/lost_at if moving away from those stages
    const updates: Record<string, any> = { stage_id: newStageId };
    
    if (newStageId !== ganhoId && newStageId !== perdidoId) {
      updates.won_at = null;
      updates.lost_at = null;
      updates.lost_reason = null;
      updates.stage = 'in_progress';
    }
    
    const { error } = await supabase
      .from('deals')
      .update(updates)
      .eq('id', id);

    if (error) {
      console.error('[API] Error moving deal stage:', error);
      throw error;
    }
  },

  /**
   * Mark deal as won
   */
  markDealWon: async (dealId: string): Promise<void> => {
    const { ganhoId } = await getSystemStageIds();
    
    if (!ganhoId) {
      console.error('[API] Ganho stage not found');
      throw new Error('Stage "Ganho" not found in pipeline');
    }
    
    const { error } = await supabase
      .from('deals')
      .update({ 
        stage: 'won',
        stage_id: ganhoId,
        won_at: new Date().toISOString()
      })
      .eq('id', dealId);
      
    if (error) {
      console.error('[API] Error marking deal as won:', error);
      throw error;
    }
  },

  /**
   * Mark deal as lost with reason
   */
  markDealLost: async (dealId: string, reason: string): Promise<void> => {
    const { perdidoId } = await getSystemStageIds();
    
    if (!perdidoId) {
      console.error('[API] Perdido stage not found');
      throw new Error('Stage "Perdido" not found in pipeline');
    }
    
    const { error } = await supabase
      .from('deals')
      .update({ 
        stage: 'lost',
        stage_id: perdidoId,
        lost_at: new Date().toISOString(),
        lost_reason: reason
      })
      .eq('id', dealId);
      
    if (error) {
      console.error('[API] Error marking deal as lost:', error);
      throw error;
    }
  },

  /**
   * Update deal owner
   */
  updateDealOwner: async (dealId: string, ownerId: string): Promise<void> => {
    const { error } = await supabase
      .from('deals')
      .update({ owner_id: ownerId })
      .eq('id', dealId);
      
    if (error) {
      console.error('[API] Error updating deal owner:', error);
      throw error;
    }
  },

  /**
   * Fetch activities for a deal
   */
  fetchDealActivities: async (dealId: string): Promise<any[]> => {
    const { data, error } = await supabase
      .from('deal_activities')
      .select(`
        *,
        created_by_member:team_members!deal_activities_created_by_fkey(name)
      `)
      .eq('deal_id', dealId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[API] Error fetching deal activities:', error);
      throw error;
    }
    
    return data || [];
  },

  /**
   * Create a new deal activity
   */
  createDealActivity: async (activity: {
    dealId: string;
    type: 'note' | 'call' | 'email' | 'meeting' | 'task';
    title: string;
    description?: string;
    scheduledAt?: string;
    createdBy?: string;
  }): Promise<any> => {
    const { data, error } = await supabase
      .from('deal_activities')
      .insert({
        deal_id: activity.dealId,
        type: activity.type,
        title: activity.title,
        description: activity.description,
        scheduled_at: activity.scheduledAt,
        created_by: activity.createdBy,
      })
      .select()
      .single();

    if (error) {
      console.error('[API] Error creating deal activity:', error);
      throw error;
    }
    
    return data;
  },

  /**
   * Update a deal activity
   */
  updateDealActivity: async (id: string, updates: {
    title?: string;
    description?: string;
    scheduledAt?: string;
    isCompleted?: boolean;
  }): Promise<void> => {
    const dbUpdates: any = {};
    if (updates.title !== undefined) dbUpdates.title = updates.title;
    if (updates.description !== undefined) dbUpdates.description = updates.description;
    if (updates.scheduledAt !== undefined) dbUpdates.scheduled_at = updates.scheduledAt;
    if (updates.isCompleted !== undefined) {
      dbUpdates.is_completed = updates.isCompleted;
      dbUpdates.completed_at = updates.isCompleted ? new Date().toISOString() : null;
    }

    const { error } = await supabase
      .from('deal_activities')
      .update(dbUpdates)
      .eq('id', id);

    if (error) {
      console.error('[API] Error updating deal activity:', error);
      throw error;
    }
  },

  /**
   * Delete a deal activity
   */
  deleteDealActivity: async (id: string): Promise<void> => {
    const { error } = await supabase
      .from('deal_activities')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('[API] Error deleting deal activity:', error);
      throw error;
    }
  },

  /**
   * Fetch conversations with messages from database
   */
  fetchConversations: async (): Promise<UIConversation[]> => {
    console.log('[API] Fetching conversations from Supabase...');
    
    // Fetch active conversations with contact data
    const { data: conversations, error: convError } = await supabase
      .from('conversations')
      .select(`
        *,
        contact:contacts(*)
      `)
      .eq('is_active', true)
      .order('last_message_at', { ascending: false })
      .limit(50);

    if (convError) {
      console.error('[API] Error fetching conversations:', convError);
      throw convError;
    }

    if (!conversations || conversations.length === 0) {
      console.log('[API] No conversations found');
      return [];
    }

    console.log(`[API] Found ${conversations.length} conversations`);

    // Fetch messages for each conversation
    const conversationsWithMessages: UIConversation[] = await Promise.all(
      conversations.map(async (conv) => {
        const { data: messages, error: msgError } = await supabase
          .from('messages')
          .select('*')
          .eq('conversation_id', conv.id)
          .order('sent_at', { ascending: true })
          .limit(100);

        if (msgError) {
          console.error(`[API] Error fetching messages for ${conv.id}:`, msgError);
        }

        return transformDBToUIConversation(
          conv as unknown as DBConversation,
          (messages || []) as unknown as DBMessage[]
        );
      })
    );

    return conversationsWithMessages;
  },

  /**
   * Send a message (insert into send_queue for human messages)
   * Returns the ID of the created message
   */
  sendMessage: async (conversationId: string, content: string): Promise<string> => {
    console.log(`[API] Sending message to conversation ${conversationId}`);

    // Get conversation to find contact_id
    const { data: conversation, error: convError } = await supabase
      .from('conversations')
      .select('contact_id')
      .eq('id', conversationId)
      .single();

    if (convError || !conversation) {
      console.error('[API] Error getting conversation:', convError);
      throw new Error('Conversation not found');
    }

    // First create the message record with status 'processing'
    const { data: msgData, error: msgError } = await supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        content: content,
        type: 'text',
        from_type: 'human',
        status: 'processing',
        sent_at: new Date().toISOString()
      })
      .select('id')
      .single();

    if (msgError || !msgData) {
      console.error('[API] Error creating message record:', msgError);
      throw new Error('Failed to create message record');
    }

    console.log('[API] Message created with ID:', msgData.id);

    // Then queue message for sending WITH message_id reference
    const { error: sendError } = await supabase
      .from('send_queue')
      .insert({
        conversation_id: conversationId,
        contact_id: conversation.contact_id,
        content: content,
        from_type: 'human',
        message_type: 'text',
        priority: 2, // Higher priority for human messages
        message_id: msgData.id  // Reference to the pre-created message
      });

    if (sendError) {
      console.error('[API] Error queuing message:', sendError);
      throw sendError;
    }

    console.log('[API] Message queued for sending');

    // Trigger whatsapp-sender to process the queue immediately
    try {
      console.log('[API] Triggering whatsapp-sender...');
      const { error: triggerError } = await supabase.functions.invoke('whatsapp-sender');
      
      if (triggerError) {
        console.error('[API] Error triggering whatsapp-sender:', triggerError);
        // Don't throw - message is in queue and will be processed eventually
      } else {
        console.log('[API] whatsapp-sender triggered successfully');
      }
    } catch (err) {
      console.error('[API] Failed to trigger whatsapp-sender:', err);
      // Don't throw - message is in queue
    }

    return msgData.id;
  },

  /**
   * Update conversation status (nina/human/paused)
   */
  updateConversationStatus: async (
    conversationId: string, 
    status: 'nina' | 'human' | 'paused'
  ): Promise<void> => {
    const { error } = await supabase
      .from('conversations')
      .update({ status })
      .eq('id', conversationId);

    if (error) {
      console.error('[API] Error updating conversation status:', error);
      throw error;
    }

    console.log(`[API] Conversation ${conversationId} status updated to ${status}`);
  },

  /**
   * Mark all unread messages in a conversation as read
   */
  markMessagesAsRead: async (conversationId: string): Promise<void> => {
    const { error } = await supabase
      .from('messages')
      .update({ 
        status: 'read',
        read_at: new Date().toISOString()
      })
      .eq('conversation_id', conversationId)
      .eq('from_type', 'user')
      .in('status', ['sent', 'delivered']);

    if (error) {
      console.error('[API] Error marking messages as read:', error);
      throw error;
    }

    console.log(`[API] Messages marked as read for conversation ${conversationId}`);
  },

  /**
   * Assign conversation to a team member and sync with deal
   */
  assignConversation: async (conversationId: string, userId: string | null, contactId: string): Promise<void> => {
    // Update conversation
    const { error: convError } = await supabase
      .from('conversations')
      .update({ assigned_user_id: userId })
      .eq('id', conversationId);

    if (convError) {
      console.error('[API] Error assigning conversation:', convError);
      throw convError;
    }

    // Update deal(s) with same contact_id
    const { error: dealError } = await supabase
      .from('deals')
      .update({ owner_id: userId })
      .eq('contact_id', contactId);

    if (dealError) {
      console.error('[API] Error updating deal owner:', dealError);
      throw dealError;
    }

    console.log(`[API] Conversation ${conversationId} and deals assigned to user ${userId}`);
  },

  /**
   * Update contact notes
   */
  updateContactNotes: async (contactId: string, notes: string): Promise<void> => {
    const { error } = await supabase
      .from('contacts')
      .update({ notes })
      .eq('id', contactId);

    if (error) {
      console.error('[API] Error updating contact notes:', error);
      throw error;
    }
  },

  /**
   * Block/unblock contact
   */
  toggleContactBlock: async (contactId: string, blocked: boolean, reason?: string): Promise<void> => {
    const { error } = await supabase
      .from('contacts')
      .update({ 
        is_blocked: blocked,
        blocked_at: blocked ? new Date().toISOString() : null,
        blocked_reason: blocked ? reason : null
      })
      .eq('id', contactId);

    if (error) {
      console.error('[API] Error toggling contact block:', error);
      throw error;
    }
  },

  /**
   * Fetch tag definitions
   */
  fetchTagDefinitions: async () => {
    const { data, error } = await supabase
      .from('tag_definitions')
      .select('*')
      .eq('is_active', true)
      .order('category', { ascending: true });
    
    if (error) {
      console.error('[API] Error fetching tag definitions:', error);
      throw error;
    }
    return data || [];
  },

  /**
   * Update contact tags
   */
  updateContactTags: async (contactId: string, tags: string[]): Promise<void> => {
    const { error } = await supabase
      .from('contacts')
      .update({ tags })
      .eq('id', contactId);
    
    if (error) {
      console.error('[API] Error updating contact tags:', error);
      throw error;
    }
  },

  /**
   * Create new tag definition
   */
  createTagDefinition: async (tag: { key: string; label: string; color: string; category: string }) => {
    const userId = await getCurrentUserId();
    
    const { data, error } = await supabase
      .from('tag_definitions')
      .insert({
        key: tag.key,
        label: tag.label,
        color: tag.color,
        category: tag.category,
        is_active: true,
        user_id: null
      })
      .select()
      .single();
    
    if (error) {
      console.error('[API] Error creating tag definition:', error);
      throw error;
    }
    return data;
  },

  /**
   * Fetch recent messages for a conversation (for deal drawer)
   */
  fetchConversationMessages: async (conversationId: string, limit: number = 10): Promise<any[]> => {
    const { data, error } = await supabase
      .from('messages')
      .select('id, content, from_type, type, sent_at, media_url')
      .eq('conversation_id', conversationId)
      .order('sent_at', { ascending: false })
      .limit(limit);

    if (error) {
      console.error('[API] Error fetching conversation messages:', error);
      return [];
    }

    return (data || []).reverse(); // Reverter para ordem cronológica
  },

  // ============= Produtos FS Íntimos (banco compartilhado do CRM) =============
  // Lê public.products + public.product_variants + public.product_categories.
  // O RLS do CRM já isola por org_id (get_user_org_id(auth.uid())); não
  // criamos tabelas duplicadas. Estoque NUNCA é alterado por UPDATE direto:
  // só via inserts em stock_movements (a trigger do CRM aplica a baixa e
  // rejeita saldo negativo). Preço exibido é sempre o da variação.

  fetchProductCategories: async (): Promise<{ id: string; nome: string; slug: string; descricao: string | null }[]> => {
    const { data, error } = await supabase
      .from('product_categories')
      .select('id, nome, slug, descricao')
      .order('nome');
    if (error) {
      console.error('[API] Error fetching product categories:', error);
      return [];
    }
    return (data || []) as { id: string; nome: string; slug: string; descricao: string | null }[];
  },

  fetchProducts: async (filters: FSProductFilters = {}): Promise<FSProduct[]> => {
    let query = (supabase as any)
      .from('products')
      .select('*, categoria:product_categories(id, nome, slug, descricao), variants:product_variants(*)')
      .eq('ativo', true)
      .order('nome');
    if (filters.categoria_id && filters.categoria_id !== 'all') query = query.eq('categoria_id', filters.categoria_id);
    if (filters.categoria_slug && filters.categoria_slug !== 'all') {
      const { data: cat } = await (supabase as any).from('product_categories').select('id').eq('slug', filters.categoria_slug).maybeSingle();
      if (cat) query = query.eq('categoria_id', cat.id);
    }
    if (typeof filters.price_min === 'number') query = query.gte('preco', filters.price_min);
    if (typeof filters.price_max === 'number') query = query.lte('preco', filters.price_max);
    if (filters.search) {
      const q = filters.search.replace(/'/g, "''");
      query = query.ilike('nome', `%${q}%`);
    }
    const { data, error } = await query;
    if (error) {
      console.error('[API] Error fetching products:', error);
      return [];
    }
    const products = (data || []).map((p: any): FSProduct => {
      const variants: FSProductVariant[] = (p.variants || []).map((v: any) => ({
        id: v.id, produto_id: v.produto_id, cor: v.cor, tamanho: v.tamanho,
        sku: v.sku ?? null, preco: Number(v.preco) || 0, estoque: Number(v.estoque) || 0,
      }));
      return {
        id: p.id, nome: p.nome, descricao: p.descricao ?? null,
        categoria_id: p.categoria_id ?? null, categoria: p.categoria ?? null,
        preco: Number(p.preco) || 0, foto_url: p.foto_url ?? null,
        material: p.material ?? null, ativo: !!p.ativo,
        estoque_minimo: Number(p.estoque_minimo) || 0,
        variants,
        estoque_total: variants.reduce((acc, v) => acc + v.estoque, 0),
      };
    });
    if (filters.only_in_stock) return products.filter((p) => p.estoque_total > 0);
    return products;
  },

  fetchProductVariants: async (produtoId: string): Promise<FSProductVariant[]> => {
    const { data, error } = await (supabase as any)
      .from('product_variants')
      .select('*')
      .eq('produto_id', produtoId)
      .order('cor')
      .order('tamanho');
    if (error) {
      console.error('[API] Error fetching product variants:', error);
      return [];
    }
    return (data || []).map((v: any) => ({
      id: v.id, produto_id: v.produto_id, cor: v.cor, tamanho: v.tamanho,
      sku: v.sku ?? null, preco: Number(v.preco) || 0, estoque: Number(v.estoque) || 0,
    }));
  },

  fetchStockMovements: async (produtoId?: string): Promise<FSStockMovement[]> => {
    let query = (supabase as any)
      .from('stock_movements')
      .select('id, produto_id, variante_id, tipo, quantidade, motivo, saldo_apos, created_at')
      .order('created_at', { ascending: false })
      .limit(200);
    if (produtoId) query = query.eq('produto_id', produtoId);
    const { data, error } = await query;
    if (error) {
      console.error('[API] Error fetching stock movements:', error);
      return [];
    }
    return (data || []) as FSStockMovement[];
  },

  /** Baixa de estoque de uma venda: insert em stock_movements tipo 'saida'.
   *  A trigger do CRM (apply_stock_movement) atualiza product_variants.estoque,
   *  preenche saldo_apos e REJEITA a venda se o saldo ficar negativo.
   *  quantidade deve ser positiva. Retorna o saldo após a baixa. */
  registerSale: async (input: {
    produto_id: string;
    variante_id: string;
    quantidade: number;
    motivo?: string;
  }): Promise<{ saldo_apos: number }> => {
    const userId = await getCurrentUserId();
    const { data: profile } = await supabase.from('profiles').select('org_id').eq('id', userId).maybeSingle();
    const orgId = (profile as any)?.org_id;
    if (!orgId) throw new Error('Usuário sem empresa (org_id) — não é possível dar baixa no estoque.');
    if (!input.quantidade || input.quantidade <= 0) throw new Error('Quantidade da venda deve ser maior que zero.');
    const { data, error } = await (supabase as any)
      .from('stock_movements')
      .insert({
        org_id: orgId,
        produto_id: input.produto_id,
        variante_id: input.variante_id,
        tipo: 'saida',
        quantidade: Math.trunc(input.quantidade),
        motivo: input.motivo || 'venda',
      })
      .select('saldo_apos')
      .single();
    if (error) {
      console.error('[API] Error registering sale (stock write-off):', error);
      throw error;
    }
    return { saldo_apos: Number((data as any)?.saldo_apos) || 0 };
  },

  /** Ajuste/entrada de estoque: insert em stock_movements tipo 'entrada' ou
   *  'ajuste' (ajuste aceita quantidade negativa, conforme a trigger do CRM). */
  adjustStock: async (input: {
    produto_id: string;
    variante_id: string;
    tipo: 'entrada' | 'ajuste';
    quantidade: number;
    motivo: string;
  }): Promise<{ saldo_apos: number }> => {
    const userId = await getCurrentUserId();
    const { data: profile } = await supabase.from('profiles').select('org_id').eq('id', userId).maybeSingle();
    const orgId = (profile as any)?.org_id;
    if (!orgId) throw new Error('Usuário sem empresa (org_id) — não é possível ajustar o estoque.');
    if (input.tipo === 'entrada' && input.quantidade <= 0) throw new Error('Entrada deve ter quantidade positiva.');
    const { data, error } = await (supabase as any)
      .from('stock_movements')
      .insert({
        org_id: orgId,
        produto_id: input.produto_id,
        variante_id: input.variante_id,
        tipo: input.tipo,
        quantidade: Math.trunc(input.quantidade),
        motivo: input.motivo,
      })
      .select('saldo_apos')
      .single();
    if (error) {
      console.error('[API] Error adjusting stock:', error);
      throw error;
    }
    return { saldo_apos: Number((data as any)?.saldo_apos) || 0 };
  },

  // ============= Google Calendar (Fase 3) =============

  saveGoogleCredentials: async (
    client_id: string,
    client_secret: string,
  ): Promise<{ success: true; configured: true }> => {
    const { data, error } = await supabase.functions.invoke('save-google-credentials', {
      body: { client_id, client_secret },
    });
    if (error) {
      console.error('[API] Error saving Google credentials:', error);
      throw error;
    }
    return data as { success: true; configured: true };
  },

  startGoogleOAuth: async (team_member_id: string): Promise<{ authorize_url: string }> => {
    const { data, error } = await supabase.functions.invoke('google-oauth-start', {
      body: { team_member_id },
    });
    if (error) {
      console.error('[API] Error starting Google OAuth:', error);
      throw error;
    }
    return data as { authorize_url: string };
  },

  disconnectGoogle: async (team_member_id: string): Promise<{ success: true }> => {
    const { data, error } = await supabase.functions.invoke('google-disconnect', {
      body: { team_member_id },
    });
    if (error) {
      console.error('[API] Error disconnecting Google:', error);
      throw error;
    }
    return data as { success: true };
  },

  // ============= Convites por email =============

  /**
   * Dispara o envio de um convite por email para o membro da equipe (cria o usuário
   * em auth.users e envia link de definição de senha via Supabase Auth).
   * Backend: edge function `invite-team-member`.
   */
  inviteTeamMember: async (
    team_member_id: string,
  ): Promise<{ success: true; email?: string; user_id?: string }> => {
    const { data, error } = await supabase.functions.invoke('invite-team-member', {
      body: { team_member_id },
    });
    if (error) {
      console.error('[API] Error inviting team member:', error);
      throw error;
    }
    if (data && (data as { error?: string }).error) {
      throw new Error((data as { error: string }).error);
    }
    return data as { success: true; email?: string; user_id?: string };
  },
};
