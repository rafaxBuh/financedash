# FinanceDash

Aplicativo Next.js com autenticação, MySQL/MariaDB e painel financeiro PF/PJ.

## Executar no Antigravity

```powershell
npm ci
Copy-Item .env.local.example .env.local
# Configure DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD, NEXTAUTH_SECRET e NEXTAUTH_URL em .env.local.
# Para uso local: NEXTAUTH_URL=http://localhost:3000
npm run dev
```

Acesse http://localhost:3000. A configuração de autenticação e banco é necessária para usar os dados reais. As tabelas adicionais são criadas automaticamente sem apagar registros existentes.

Para visualizar as quatro abas sem banco nem login, acesse http://localhost:3000/demonstracao com `npm run dev`. Essa rota usa somente dados fictícios, desativa gravações e não está disponível em produção.

## Painel

- **Resumo:** saldo, resultado do mês, limite disponível informado, dívida, fluxo diário, categorias e últimas movimentações.
- **Próximos 7 dias:** hoje e os seis dias seguintes, pagamentos, entradas previstas, linha de saldo projetado e margem para gastar.
- **Despesas:** distribuição por categoria, recorrências cadastradas, extrato, cartões e parcelamentos informados.
- **Oportunidades:** maior categoria de despesa, cenário hipotético de redução de 10%, alerta de saldo negativo e comparação nominal entre parcelas e cotação de quitação.

Os filtros de 30, 60 e 90 dias afetam o histórico de despesas e fluxo. Resultado do mês usa o mês atual; saldo e posições representam o estado informado; a previsão sempre cobre sete dias. Os registros podem ser classificados como PF, PJ ou sem classificação pelo seletor em cada lançamento ou recorrência. Sem classificação permanece visível no consolidado e em seu filtro próprio.

O saldo é a soma das contas informadas. Na ausência delas, é o resultado dos lançamentos históricos, identificado como tal. Não há conciliação automática dos saldos informados: atualize-os excluindo o registro anterior e cadastrando o atual. A projeção considera lançamentos futuros, recorrências ativas e o próximo vencimento informado de cartões, empréstimos e parcelamentos. Não cadastre a mesma obrigação em mais de uma fonte para evitar contagem duplicada. Valores de cartão são compromissos informados, não faturas bancárias importadas.

## Belvo
### Panorama Belvo via OAuth

A tela **Contas** usa exclusivamente a Belvo. Clique em **Conectar com a Belvo** e autorize o FinanceDash na sua conta Panorama. O retorno é `/api/panorama/callback` no domínio de `NEXTAUTH_URL`. Não são necessárias chaves da API comercial para essa autorização.

O SDK oficial MCP executa descoberta OAuth, identificação do cliente por metadados HTTPS públicos, PKCE e renovação de tokens. A aplicação valida estado, cookie do navegador, prazo de dez minutos e emissor. Tokens e verificadores são criptografados com AES-256-GCM, vinculados ao usuário, no MySQL. Mantenha `NEXTAUTH_SECRET` estável para preservar as conexões.

A autorização e a importação são etapas separadas: após autorizar, use Sincronizar dados em Contas ou no painel. A importação lê contas e movimentações armazenadas na Belvo, com paginação, janela de 30/60/90 dias e identificação estável para evitar duplicação. O fluxo de caixa inclui apenas contas correntes/poupanças em BRL, sem somar compras de cartão ao pagamento de suas faturas. Saldos importados substituem saldos manuais no cálculo consolidado, com data de coleta indicada. Os recursos disponibilizados podem ser verificados em `/api/panorama/tools`, autenticado. O adaptador REST abaixo permanece disponível para instalações com acesso comercial.

### API REST opcional

O adaptador opcional usa a API REST no servidor. O conector MCP do vídeo não fornece automaticamente credenciais a uma aplicação Next.js.

Configure as variáveis de `.env.local.example`:

- `BELVO_SECRET_ID` e `BELVO_SECRET_PASSWORD`: chaves de API da Belvo.
- `BELVO_LINK_ID`: UUID de um vínculo já autorizado na Belvo e com dados disponíveis.
- `BELVO_OWNER_EMAIL`: email do usuário do FinanceDash autorizado a importar esse vínculo.
- `BELVO_PROFILE`: `PF`, `PJ` ou `unassigned` para novos registros importados.
- `BELVO_ENV`: `sandbox` (dados de teste) ou `production` (requer acesso de produção da Belvo).

Clique em **Sincronizar Belvo** no painel. São lidas as páginas de transações já disponíveis para o vínculo configurado. A importação preserva a classificação editada pelo usuário e evita duplicação pela identidade da transação. Somente movimentações processadas em BRL e com direção conhecida entram no extrato. Pendentes e moedas diferentes são ignoradas e contadas na resposta.

Esta versão suporta um vínculo Belvo por instalação, vinculado a um usuário por configuração do servidor. Não cria consentimentos, não inclui widget Belvo nem agenda sincronização automática; a atualização é manual. Saldos, limites, contratos, juros, faturas e parcelas precisam ser informados no painel.

Referências oficiais: [Listar transações](https://developers.belvo.com/apis/belvoopenapispec/transactions/listtransactions), [integração no Brasil](https://developers.belvo.com/products/aggregation_brazil/aggregation-brazil-integration-widget).

## Verificação

```powershell
node --test tests/*.test.cjs
npx tsc --noEmit
npm run build
```

Os testes cobrem exclusão de lançamentos futuros do saldo histórico, prioridade de saldos informados, recorrências e término, fronteira de sete dias, valor de parcela versus dívida, saldo negativo e dados vazios. Operações reais de persistência e importação dependem de MySQL e Belvo configurados e não foram verificadas com credenciais de produção.

## Hospedagem Hostinger

Use o MySQL/MariaDB do plano Business. Crie um banco exclusivo para este aplicativo e informe DB_HOST=127.0.0.1, DB_PORT=3306, DB_NAME, DB_USER e DB_PASSWORD no ambiente Node.js da Hostinger. Use o prefixo completo fornecido pelo painel nos nomes do banco e usuário. Configure NEXTAUTH_URL com o endereço HTTPS publicado e NEXTAUTH_SECRET com uma chave aleatória persistente. Cadastre sua conta na página /cadastro após a implantação.

Esta versão cria tabelas em um banco MySQL vazio. Não copia automaticamente dados de uma instalação PostgreSQL anterior. As operações de inserção e leitura usam parâmetros vinculados; as APIs de movimentações, metas e contas bancárias filtram os registros pelo usuário autenticado.
