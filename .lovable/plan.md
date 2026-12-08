## Decisão

Manter o SMTP padrão do Supabase (sem domínio próprio). Foco: corrigir o trigger e normalizar dados pra que o reenvio do convite funcione corretamente.

**⚠️ Aviso importante:** o SMTP padrão tem rate limit ~3-4 emails/hora e alta chance de cair em spam/promoções. O email do Guilherme provavelmente vai aparecer lá. Sem domínio próprio não há como melhorar isso.

## Problema do trigger

`link_team_member_on_signup` roda no INSERT de `auth.users`. Mas no fluxo `inviteUserByEmail`, o Supabase **cria o `auth.users` imediatamente** (com `email_confirmed_at = NULL`) — antes do convidado clicar no link. Resultado: o trigger marca `team_members.status = 'active'` na hora do convite, e a UI mostra o corretor como ativo mesmo sem ele ter definido senha.

Caso real: Guilherme está `status='active'` + `auth_user_id` vinculado, mas `email_confirmed_at IS NULL` e `last_sign_in_at IS NULL`.

## Plano

### Etapa 1 — Migration: separar "link" de "ativação"

**1.1 Reescrever `link_team_member_on_signup`** — só vincular `auth_user_id`, manter `status='invited'`:

```sql
CREATE OR REPLACE FUNCTION public.link_team_member_on_signup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE matched_id uuid;
BEGIN
  SELECT id INTO matched_id
    FROM public.team_members
   WHERE lower(email) = lower(NEW.email)
     AND auth_user_id IS NULL
     AND status = 'invited'
   ORDER BY created_at ASC LIMIT 1;

  IF matched_id IS NOT NULL THEN
    UPDATE public.team_members
       SET auth_user_id = NEW.id,
           updated_at = now()
           -- status permanece 'invited'
     WHERE id = matched_id;
  END IF;
  RETURN NEW;
END $$;
```

**1.2 Criar `activate_team_member_on_confirm`** — promover a `active` quando `email_confirmed_at` é preenchido:

```sql
CREATE OR REPLACE FUNCTION public.activate_team_member_on_confirm()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF OLD.email_confirmed_at IS NULL
     AND NEW.email_confirmed_at IS NOT NULL THEN
    UPDATE public.team_members
       SET status = 'active',
           last_active = now(),
           updated_at = now()
     WHERE auth_user_id = NEW.id
       AND status <> 'active';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_confirmed_activate_team_member ON auth.users;
CREATE TRIGGER on_auth_user_confirmed_activate_team_member
  AFTER UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.activate_team_member_on_confirm();
```

**1.3 Normalizar dados existentes** — todo `team_member` vinculado mas não confirmado volta pra `invited`:

```sql
UPDATE public.team_members tm
   SET status = 'invited', updated_at = now()
  FROM auth.users u
 WHERE tm.auth_user_id = u.id
   AND u.email_confirmed_at IS NULL
   AND tm.status = 'active';
```

### Etapa 2 — Reenviar convite ao Guilherme

Após a migration, o Guilherme estará `status='invited'`. Reenviar pela UI (Team → reenviar convite). Como o `invite-team-member/index.ts` trata `User already registered` com fallback `already_invited: true`, o Supabase dispara novo email automaticamente.

### Etapa 3 — Avisar o usuário sobre limitações do SMTP padrão

Adicionar nota visível no `Team.tsx` (próximo ao botão "Convidar corretor") ou um toast informativo após enviar convite:

> "Convite enviado. Pode levar alguns minutos. Peça ao convidado para checar spam/promoções (remetente: noreply@mail.app.supabase.io)."

E orientar o Guilherme via WhatsApp/outro canal a procurar o email do `noreply@mail.app.supabase.io` na caixa de spam.

## O que NÃO entra

- Não vou configurar domínio próprio nem Lovable Emails.
- Não vou editar `invite-team-member/index.ts` nem `AcceptInvite.tsx`.
- Não vou alterar fluxo de signup público (`handle_new_user` continua igual).

## Risco residual

Mesmo com o trigger corrigido, **se o email não chegar (spam, rate limit, filtro do provedor)**, o problema permanece. O fix do trigger resolve só o lado de UX/dados; a entrega depende do SMTP do Supabase. Se em 24h o Guilherme não receber, a única saída técnica será configurar domínio próprio.

## Confirmação

Posso aplicar a migration descrita acima (alterar `link_team_member_on_signup`, criar `activate_team_member_on_confirm` + trigger em `auth.users`, e normalizar `team_members` ativos não-confirmados)?
