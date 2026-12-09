-- Migration 0004 — WhatsApp por QR Code (Evolution API) — Maria / FS Íntimos
--
-- Adiciona à configuração global (public.nina_settings) as colunas que
-- controlam a conexão de WhatsApp por QR Code via Evolution API, reusando
-- o servidor Evolution da Ana (instância única "fs-intimos").
--
-- A evolution_api_key NÃO vai em coluna de texto: ela é um segredo de
-- edge function do Supabase (EVOLUTION_API_KEY) e é lida via Deno.env
-- pelas funções get-evolution-qrcode, create-evolution-instance,
-- delete-evolution-instance, evolution-webhook, test-evolution-connection,
-- update-evolution-settings e whatsapp-sender.
--
-- Aplicar no projeto crm-fs-intimos (ref dcqgardkrwktojzmlzde), ex. pelo
-- SQL Editor do Supabase Dashboard.

alter table public.nina_settings
  add column if not exists whatsapp_connection_type text not null default 'meta',
  add column if not exists whatsapp_connected boolean not null default false,
  add column if not exists whatsapp_phone_number text,
  add column if not exists evolution_api_url text;

comment on column public.nina_settings.whatsapp_connection_type is
  'Provedor de WhatsApp ativo: meta (Cloud API) ou qr (Evolution API por QR Code).';
comment on column public.nina_settings.whatsapp_connected is
  'true quando a instância Evolution fs-intimos está com o WhatsApp conectado.';
comment on column public.nina_settings.whatsapp_phone_number is
  'Número conectado via QR Code (ex.: 5528992529679).';
comment on column public.nina_settings.evolution_api_url is
  'URL base do servidor Evolution API (ex.: https://evolution.exemplo.com). A chave fica no segredo EVOLUTION_API_KEY.';
