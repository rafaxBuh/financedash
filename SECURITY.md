# Segurança do FinanceDash

## Isolamento e migração

O ID da sessão NextAuth filtra as operações privadas. Todas as novas transações, metas, recorrências, categorias e conexões são gravadas com o ID autenticado. Contribuições herdam a propriedade pela chave estrangeira da meta. As categorias padrão são materializadas uma vez para cada usuário, de modo que editar a lista de categorias afeta apenas o próprio usuário.

A inicialização em `lib/db.ts` executa a migração idempotente em `lib/migrations/001-tenants.ts`. A migração adiciona colunas, índices e tabelas. A restrição de unicidade global das categorias é substituída pela unicidade por usuário. São mantidos os IDs e conteúdos existentes. Linhas sem proprietário ficam no banco com `user_id IS NULL`, fora das consultas, alterações e sincronizações dos usuários. Nenhuma classificação é feita pelo número de usuários, pela descrição, pelo nome da instituição ou pelo `clientUserId` gravado pelo código legado.

Antes de migrar um banco existente, desligue as instâncias antigas, faça backup e execute a inicialização em homologação. Confirme a procedência dos vínculos já preenchidos. A versão anterior podia atribuir todos os órfãos ao único usuário, e a migração atual não consegue distinguir esse preenchimento de um ID legítimo. Compare com histórico ou backups confiáveis e coloque vínculos demonstravelmente incorretos ou sem evidência em quarentena, definindo `user_id = NULL` em uma transação administrativa auditada.

Para reconciliar, inventarie as linhas órfãs em `transactions`, `goals`, `recurring_transactions`, `categories` e `connected_accounts`. Registre para cada ID a prova da titularidade e o ID verificado em `users`. Atualize apenas as linhas com prova suficiente, em uma transação administrativa com filtro pelo ID exato e `user_id IS NULL`. Confira conflitos de categorias e transações importadas após o corte. Contribuições voltam a aparecer junto com a meta reconciliada. Em contas Pluggy, comprove também que o Item pertence à conexão consentida pelo usuário. Clientes podem criar uma nova conexão se um vínculo legado permanecer em quarentena.

## Configuração

Veja `.env.local.example` para todas as variáveis. Use a URL HTTPS canônica em `NEXTAUTH_URL` e um segredo forte em `NEXTAUTH_SECRET`. A conexão `DATABASE_URL` precisa de permissão para as mudanças de esquema durante a inicialização. `ADMIN_EMAIL` e `ADMIN_PASSWORD` são opcionais. O bcrypt rejeita senhas acima de 72 bytes UTF-8 no cadastro, no login e no bootstrap de admin. Contas legadas afetadas pelo truncamento devem passar pelo procedimento administrativo de redefinição.

Configure `UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN`. O limitador usa Lua para incrementar a chave e determinar sua expiração atomicamente. O proxy de entrada deve sobrescrever `X-FinanceDash-Client-IP` com o endereço obtido da infraestrutura confiável, inclusive para cadastro e login, e o acesso direto ao backend deve ficar restrito. Sem o cabeçalho confiável, as requisições entram no mesmo bucket de IP. Falhas do Redis bloqueiam as operações limitadas.

Configure os segredos `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET` e `PLUGGY_USER_REFERENCE_SECRET`. Essa última chave permanece estável e serve para derivar do ID da sessão a referência opaca usada pela Pluggy. O cadastro da conexão exige que o Item retornado pela API Pluggy tenha essa referência. Mesmo com a referência correta, um Item já associado a outro usuário ou em quarentena fica indisponível para novo cadastro.

No Dashboard da Pluggy, gere a chave de assinatura em `PLUGGY_WEBHOOK_SECRET` e configure um webhook global HTTPS para `/api/webhooks/pluggy` com `Authorization: Bearer <PLUGGY_WEBHOOK_HEADER_TOKEN>`. Inscreva os eventos `item/created` e `item/updated`. O token de cabeçalho e a chave de assinatura têm funções distintas. As variáveis opcionais com sufixo `_PREVIOUS` permitem sobreposição durante a rotação. Para rotação da assinatura, mantenha a chave atual também como anterior antes de gerar a nova, depois retire a anterior quando a transição estiver concluída. Entregas via `webhookUrl` de Item ou Connect Token não enviam esse cabeçalho. [Protocolo de segurança de webhooks Pluggy](https://docs.pluggy.ai/en/docs/developer-tools/webhook-security)

## Sessões e navegador

O login cria uma sessão de até oito horas com ID próprio e expiração no PostgreSQL. Cada leitura da sessão NextAuth consulta o registro ativo. `GET /api/sessions` lista sessões ativas do usuário e `DELETE /api/sessions` recebe JSON com `id` para revogar uma delas. O logout revoga a sessão corrente. Os JWTs legados exigem novo login após o corte.

A CSP usa nonce para scripts gerados pelo Next.js, limita as origens Pluggy e bloqueia o carregamento da página em frames. Estilos inline continuam necessários para os gráficos e estilos dinâmicos. O service worker novo apaga o cache legado ao ativar e guarda apenas arquivos estáticos e ícones. Em navegadores com a versão anterior instalada, confirme a ativação do worker novo antes de trocar de usuário em um dispositivo compartilhado.

## Arquivos modificados

| Arquivo ou área | Alterações |
| --- | --- |
| `app/api/{transactions,goals,categories,pluggy}/` | Consultas, criações, exclusões, contribuições e sincronização limitadas à sessão. |
| `app/api/webhooks/pluggy/route.ts`, `lib/pluggy.ts`, `lib/pluggy-signature.ts` | Autenticação, vínculo de Item, sincronização e deduplicação. |
| `app/api/sessions/route.ts`, `lib/auth.ts`, `lib/api-auth.ts`, `lib/next-auth.d.ts` | Validação central e revogação individual das sessões. |
| `app/api/register/route.ts`, `lib/rate-limit.ts`, `.env.local.example` | Proteção distribuída, configuração e validação de senha. |
| `lib/db.ts`, `lib/migrations/001-tenants.ts`, `lib/categories.ts`, `lib/recurring.ts` | Migração, categorias por usuário e lançamentos recorrentes atômicos. |
| `app/page.tsx`, `app/{transacoes,metas,recorrentes}/{page,actions}.tsx/ts` | Uso do ID de sessão e operações privadas nas páginas e Server Actions. |
| `app/{contas,categorias}/layout.tsx`, `app/contas/page.tsx`, `app/layout.tsx` | Sessão validada no servidor e fluxo de cadastro de conexão. |
| `middleware.ts`, `next.config.js`, `public/sw.js` | CSP, controles de origem e cache, e retirada do cache de dados privados. |
| `tests/security.test.mjs`, `package.json` | Testes automatizados e comando `npm test`. |

## Verificação e riscos remanescentes

- `npm test` usa Node 22.18+ ou uma versão mais recente compatível com `node:sqlite` e `registerHooks`. Exercita os handlers e o SQL compatível em SQLite, com Next.js, NextAuth, Redis e Pluggy simulados nas fronteiras. A migração, os CTEs de importação e a concorrência de webhooks ainda precisam de validação em PostgreSQL/Neon e homologação Pluggy. Valide também CSP e Widget no navegador.
- O npm padrão do ambiente tentou usar cache offline e faltavam pacotes. Em modo online, o registro recusou a conexão. `npm audit` sem rede não fornece cobertura confiável, `npm ci` não concluiu e `npm run build` não conseguiu iniciar o binário Next.js. A tentativa de atualização para a série 15 também falhou. `next` continua em 14.2.3, versão afetada pela CVE-2025-29927 e fora de suporte. Antes de expor a aplicação, atualize para uma série suportada com as correções atuais, regenere o lockfile e repita a auditoria e o build. [Aviso oficial de segurança](https://github.com/vercel/next.js/security/advisories/GHSA-f82v-jwr5-mffw) · [Política de suporte](https://nextjs.org/support-policy)
- O webhook sincroniza em linha. Se a Pluggy ou o PostgreSQL demorarem, a entrega pode expirar e ser repetida. O marcador por evento e as escritas são atômicos, mas requisições simultâneas podem repetir leituras remotas. O banco também retém os marcadores de eventos e as sessões expiradas até que seja configurada manutenção.
- A autorização por proprietário é aplicada pelo código e por chaves estrangeiras, sem políticas PostgreSQL RLS. Restrinja o acesso direto ao banco e reconcilie a procedência dos vínculos anteriores ao corte.
