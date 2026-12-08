-- Allow rows created by the WhatsApp webhook (user_id null) to be visible to signed-in users,
-- while still isolating rows owned by a specific user.

drop policy if exists "Users manage own appointments" on public.appointments;
create policy "Users manage own appointments" on public.appointments
  for all to authenticated
  using (user_id is null or user_id = auth.uid())
  with check (user_id is null or user_id = auth.uid());

drop policy if exists "Users manage own contacts" on public.contacts;
create policy "Users manage own contacts" on public.contacts
  for all to authenticated
  using (user_id is null or user_id = auth.uid())
  with check (user_id is null or user_id = auth.uid());

drop policy if exists "Users manage own conversations" on public.conversations;
create policy "Users manage own conversations" on public.conversations
  for all to authenticated
  using (user_id is null or user_id = auth.uid())
  with check (user_id is null or user_id = auth.uid());

drop policy if exists "Users manage own deals" on public.deals;
create policy "Users manage own deals" on public.deals
  for all to authenticated
  using (user_id is null or user_id = auth.uid())
  with check (user_id is null or user_id = auth.uid());

drop policy if exists "Users manage messages of own conversations" on public.messages;
create policy "Users manage messages of own conversations" on public.messages
  for all to authenticated
  using (exists (select 1 from public.conversations c where c.id = conversation_id and (c.user_id is null or c.user_id = auth.uid())))
  with check (exists (select 1 from public.conversations c where c.id = conversation_id and (c.user_id is null or c.user_id = auth.uid())));

drop policy if exists "Users manage states of own conversations" on public.conversation_states;
create policy "Users manage states of own conversations" on public.conversation_states
  for all to authenticated
  using (exists (select 1 from public.conversations c where c.id = conversation_id and (c.user_id is null or c.user_id = auth.uid())))
  with check (exists (select 1 from public.conversations c where c.id = conversation_id and (c.user_id is null or c.user_id = auth.uid())));

drop policy if exists "Users manage activities of own deals" on public.deal_activities;
create policy "Users manage activities of own deals" on public.deal_activities
  for all to authenticated
  using (exists (select 1 from public.deals d where d.id = deal_id and (d.user_id is null or d.user_id = auth.uid())))
  with check (exists (select 1 from public.deals d where d.id = deal_id and (d.user_id is null or d.user_id = auth.uid())));

drop policy if exists "Users manage interests of own contacts" on public.property_interests;
create policy "Users manage interests of own contacts" on public.property_interests
  for all to authenticated
  using (exists (select 1 from public.contacts ct where ct.id = contact_id and (ct.user_id is null or ct.user_id = auth.uid())))
  with check (exists (select 1 from public.contacts ct where ct.id = contact_id and (ct.user_id is null or ct.user_id = auth.uid())));