-- Fix: contatos da Maria sem org_id
-- A tabela public.contacts (CRM) exige org_id NOT NULL, mas nem o app Maria
-- (createContact) nem o evolution-webhook preenchem org_id ao inserir.
-- Resultado: criar contato falha ("null value in column org_id violates
-- not-null constraint") e mensagens recebidas não criam contato/conversa.
-- Este trigger preenche org_id automaticamente: org do usuário logado, ou
-- a única organização (single-tenant FS Íntimos) como fallback.
-- Aplicar no SQL Editor do Supabase, projeto crm-fs-intimos.

CREATE OR REPLACE FUNCTION public.fill_contact_org_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_org_id uuid;
BEGIN
  IF NEW.org_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- Org do usuário logado (quando há sessão)
  SELECT org_id INTO v_org_id
  FROM public.profiles
  WHERE id = auth.uid();

  -- Fallback: única organização (FS Íntimos, single-tenant)
  IF v_org_id IS NULL THEN
    SELECT id INTO v_org_id
    FROM public.organizations
    ORDER BY created_at
    LIMIT 1;
  END IF;

  NEW.org_id := v_org_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_fill_contact_org_id ON public.contacts;

CREATE TRIGGER trg_fill_contact_org_id
BEFORE INSERT ON public.contacts
FOR EACH ROW EXECUTE FUNCTION public.fill_contact_org_id();
