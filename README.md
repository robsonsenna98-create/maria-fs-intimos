# Maria — FS Íntimos (ex-Nina)

Aplicativo de vendas da FS Íntimos: a assistente **Maria** atende clientes no
WhatsApp, ajuda a escolher lingerie (modelo, tamanho, cor, quantidade),
oferece kits e ajuda a fechar o pedido. Código exportado do projeto Lovable
"Nina" e migrado para GitHub + Vercel.

## Banco de dados

O banco é o projeto Supabase **compartilhado com o CRM da FS Íntimos**
(`crm-fs-intimos`, ref `dcqgardkrwktojzmlzde`). O schema adaptado da Maria
(seções 1–9 de `nina-maria-schema-shared-crm.sql`) já foi aplicado nesse
projeto: 15 tabelas próprias da Maria, sem duplicar os produtos do CRM
(33 produtos / 66 variações / 330 em estoque). **Não aplicar o schema-base
original nem as migrations drizzle 0000–0003 como estão** — elas colidem
com as tabelas do CRM.

## Deploy (Vercel)

Variáveis de ambiente (ver `.env.example`):

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `VITE_SUPABASE_PROJECT_ID`

O `vercel.json` já inclui rewrites de SPA, para rotas como `/auth` não
darem 404.

## Limitações conhecidas (próximas fases)

- **IA não funciona no Vercel ainda:** as edge functions (`nina-orchestrator`
  etc.) chamam o gateway da Lovable (`LOVABLE_API_KEY`), que não é exposto.
  Sem trocar por um provedor de LLM direto com chave própria, a Maria não
  responde. Fase separada.
- **WhatsApp por QR ainda não existe no código:** só há Meta Cloud API por
  token. Conectar por QR exige Evolution API (URL + chave) e uma tela de
  conexão — também fica para depois, por decisão do Robson.
- Restos de imobiliária (telas de imóveis, agendamento, financiamento)
  ainda estão no código e precisam ser limpos.
- A Maria ainda oferece a partir de `properties`; falta adaptar o código
  para ler produtos/variações/estoque do CRM.
- Imagens `public/favicon.png`, `src/assets/icon-via.png`,
  `src/assets/logo-via-white.png` e `src/assets/logo-via.png` são
  placeholders simples — trocar pelas imagens reais da FS Íntimos.

## Rodar localmente

```bash
npm install
cp .env.example .env.local  # preencher com as chaves do Supabase
npm run dev
```
