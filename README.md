# FinanceDash

Aplicativo Next.js com autenticação, MySQL/MariaDB, extrato por conta e painel financeiro.

## Executar no Antigravity

```powershell
npm ci
Copy-Item .env.local.example .env.local
# Configure DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD, NEXTAUTH_SECRET e NEXTAUTH_URL em .env.local.
# Para uso local: NEXTAUTH_URL=http://localhost:3000
npm run dev
```

Acesse http://localhost:3000. A configuração de autenticação e banco é necessária para usar os dados reais. As tabelas adicionais são criadas automaticamente sem apagar registros existentes.

Para visualizar as abas sem banco nem login, acesse http://localhost:3000/demonstracao com `npm run dev`. Essa rota usa somente dados fictícios, desativa gravações e não está disponível em produção.

## Painel

- **Resumo:** entradas de fora, pagamentos a terceiros, resultado, saldo bancário, gráficos e últimas movimentações.
- **Projeção:** horizontes de 7, 14, 21 ou 30 dias, pagamentos, entradas previstas, saldo projetado e margem para gastar.
- **Financiamentos:** cadastro manual de contratos, comparação de saldos devedores ou parcelas mensais, edição e quitação. Acesse diretamente por `/?aba=financiamentos`.
- **Despesas:** distribuição por categoria, recorrências cadastradas, extrato, cartões e parcelamentos informados.
- **Transferências:** movimentação bruta, transferências entre contas próprias e itens que precisam de conferência no extrato.

Os filtros de 30, 60 e 90 dias afetam o histórico. O horizonte da projeção é independente: a opção de 7 dias cobre hoje e os seis dias seguintes, e as opções de 14, 21 e 30 dias ampliam essa janela. O filtro de conta restringe as movimentações e os saldos vinculados à conta selecionada.

Transferências confirmadas entre contas próprias continuam no extrato e na movimentação da conta, mas não aumentam os totais de entradas de fora ou pagamentos a terceiros. O volume dos pares conciliados considera cada par uma vez; entradas e saídas próprias sem par aparecem separadamente. A classificação considera os registros completos antes dos filtros de período ou conta. Coincidência de valor e data, sem evidência suficiente, exige conferência e não apaga um recebimento legítimo. O extrato permite corrigir a classificação sem remover a movimentação original.

O saldo bancário usa os saldos da última coleta. Na ausência de saldos bancários ou informados, o painel usa o resultado dos lançamentos históricos e identifica essa origem. A projeção considera lançamentos futuros cadastrados, recorrências ativas e o próximo vencimento informado de cartões, empréstimos e parcelamentos. Selecionar um horizonte maior não cria cobranças ou recebimentos futuros a partir do extrato passado. Se não houver compromissos nessa janela, a agenda permanece vazia. Não cadastre a mesma obrigação em mais de uma fonte para evitar contagem duplicada. Valores de cartão cadastrados manualmente não representam uma fatura detalhada importada do banco.

No cadastro de financiamentos, informe o saldo devedor atual, a parcela mensal, as parcelas restantes e o próximo vencimento. Os gráficos usam esses valores informados, sem estimar juros ou amortização. A quitação retira o contrato dos totais ativos e da projeção; o registro permanece disponível para edição.

## Belvo
### Panorama Belvo via OAuth

A tela **Contas** usa exclusivamente a Belvo. Clique em **Conectar banco** e autorize o FinanceDash na sua conta Panorama. O retorno é `/api/panorama/callback` no domínio de `NEXTAUTH_URL`. Não são necessárias chaves da API comercial para essa autorização.

O SDK oficial MCP executa descoberta OAuth, identificação do cliente por metadados HTTPS públicos, PKCE e renovação de tokens. A aplicação valida estado, cookie do navegador, prazo de dez minutos e emissor. Tokens e verificadores são criptografados com AES-256-GCM, vinculados ao usuário, no MySQL. Mantenha `NEXTAUTH_SECRET` estável para preservar as conexões.

A autorização e a importação são etapas separadas: após autorizar, use **Atualizar extrato** em Contas ou no painel. A importação lê contas e movimentações armazenadas na Belvo, com paginação, janela de 30/60/90 dias e identificação estável para evitar duplicação. O fluxo de caixa inclui apenas contas correntes/poupanças em BRL, sem somar compras de cartão ao pagamento de suas faturas. Saldos importados substituem saldos manuais no cálculo consolidado, com data de coleta indicada. Os recursos disponibilizados podem ser verificados em `/api/panorama/tools`, autenticado. O adaptador REST abaixo permanece disponível para instalações com acesso comercial.

### API REST opcional

O adaptador opcional usa a API REST no servidor. O conector MCP do vídeo não fornece automaticamente credenciais a uma aplicação Next.js.

Configure as variáveis de `.env.local.example`:

- `BELVO_SECRET_ID` e `BELVO_SECRET_PASSWORD`: chaves de API da Belvo.
- `BELVO_LINK_ID`: UUID de um vínculo já autorizado na Belvo e com dados disponíveis.
- `BELVO_OWNER_EMAIL`: email do usuário do FinanceDash autorizado a importar esse vínculo.
- `BELVO_ENV`: `sandbox` (dados de teste) ou `production` (requer acesso de produção da Belvo).

O adaptador REST é acionado pelo endpoint autenticado `POST /api/belvo/sync`. São lidas as páginas de transações já disponíveis para o vínculo configurado. A importação evita duplicação pela identidade da transação. Somente movimentações processadas em BRL e com direção conhecida entram no extrato. Pendentes e moedas diferentes são ignoradas e contadas na resposta.

Esta versão suporta um vínculo Belvo por instalação, vinculado a um usuário por configuração do servidor. Não cria consentimentos, não inclui widget Belvo nem agenda sincronização automática; a atualização é manual. Saldos, limites, contratos, juros, faturas e parcelas precisam ser informados no painel.

Referências oficiais: [Listar transações](https://developers.belvo.com/apis/belvoopenapispec/transactions/listtransactions), [integração no Brasil](https://developers.belvo.com/products/aggregation_brazil/aggregation-brazil-integration-widget).

## Verificação

```powershell
node --test tests/*.test.cjs
npx tsc --noEmit
npm run build
```

Os testes cobrem cálculos financeiros, classificação de transferências, limites das janelas de projeção, recorrências, saldos e dados vazios. Persistência e importação reais dependem de MySQL e Belvo configurados.

## Hospedagem Hostinger

Use o MySQL/MariaDB do plano Business. Crie um banco exclusivo para este aplicativo e informe DB_HOST=127.0.0.1, DB_PORT=3306, DB_NAME, DB_USER e DB_PASSWORD no ambiente Node.js da Hostinger. Use o prefixo completo fornecido pelo painel nos nomes do banco e usuário. Configure NEXTAUTH_URL com o endereço HTTPS publicado e NEXTAUTH_SECRET com uma chave aleatória persistente. Cadastre sua conta na página /cadastro após a implantação.

A implantação está vinculada à branch `main`. Alterações em uma branch de trabalho, como `feat/projecao-periodos`, só aparecem no site depois de integradas à `main`, enviadas ao GitHub e publicadas pela Hostinger. Confira o commit e o estado concluído da implantação antes de validar o site.

Esta versão cria tabelas em um banco MySQL vazio. Não copia automaticamente dados de uma instalação PostgreSQL anterior. As operações de inserção e leitura usam parâmetros vinculados; as APIs de movimentações, metas e contas bancárias filtram os registros pelo usuário autenticado.
