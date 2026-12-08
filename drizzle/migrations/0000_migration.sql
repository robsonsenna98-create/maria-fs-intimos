-- Tighten RLS: scope every tenant table to its owner (user_id), and child tables via their parent.

-- 1. Drop permissive catch-all policies
drop policy if exists authenticated_all_access on public.appointments;
drop policy if exists authenticated_all_access on public.contacts;
drop policy if exists authenticated_all_access on public.conversations;
drop policy if exists authenticated_all_access on public.conversation_states;
drop policy if exists authenticated_all_access on public.deals;
drop policy if exists authenticated_all_access on public.deal_activities;
drop policy if exists authenticated_all_access on public.messages;
drop policy if exists authenticated_all_access on public.property_interests;

-- 2. Owner-scoped policies on tables with user_id
create policy "Users manage own appointments" on public.appointments
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Users manage own contacts" on public.contacts
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Users manage own conversations" on public.conversations
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Users manage own deals" on public.deals
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 3. Child tables scoped through their parent
create policy "Users manage messages of own conversations" on public.messages
  for all to authenticated
  using (exists (select 1 from public.conversations c where c.id = conversation_id and c.user_id = auth.uid()))
  with check (exists (select 1 from public.conversations c where c.id = conversation_id and c.user_id = auth.uid()));

create policy "Users manage states of own conversations" on public.conversation_states
  for all to authenticated
  using (exists (select 1 from public.conversations c where c.id = conversation_id and c.user_id = auth.uid()))
  with check (exists (select 1 from public.conversations c where c.id = conversation_id and c.user_id = auth.uid()));

create policy "Users manage activities of own deals" on public.deal_activities
  for all to authenticated
  using (exists (select 1 from public.deals d where d.id = deal_id and d.user_id = auth.uid()))
  with check (exists (select 1 from public.deals d where d.id = deal_id and d.user_id = auth.uid()));

create policy "Users manage interests of own contacts" on public.property_interests
  for all to authenticated
  using (exists (select 1 from public.contacts ct where ct.id = contact_id and ct.user_id = auth.uid()))
  with check (exists (select 1 from public.contacts ct where ct.id = contact_id and ct.user_id = auth.uid()));

-- 4. system_settings: only admins may change; keep public read (registration toggle)
drop policy if exists "Authenticated can insert system_settings" on public.system_settings;
drop policy if exists "Authenticated can update system_settings" on public.system_settings;
create policy "Admins can modify system_settings" on public.system_settings
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

-- 5. Shared default tables: read own rows plus global defaults (user_id is null)
drop policy if exists "Authenticated can read teams" on public.teams;
create policy "Read own or global teams" on public.teams
  for select to authenticated
  using (user_id is null or user_id = auth.uid());

drop policy if exists "Authenticated can read team_functions" on public.team_functions;
create policy "Read own or global team_functions" on public.team_functions
  for select to authenticated
  using (user_id is null or user_id = auth.uid());

drop policy if exists "Authenticated can read tag_definitions" on public.tag_definitions;
create policy "Read own or global tag_definitions" on public.tag_definitions
  for select to authenticated
  using (user_id is null or user_id = auth.uid());

drop policy if exists "Authenticated can read pipeline_stages" on public.pipeline_stages;
create policy "Read own or global pipeline_stages" on public.pipeline_stages
  for select to authenticated
  using (user_id is null or user_id = auth.uid());