# Consulta de dívidas do próprio titular

Pesquisa em fontes oficiais, revisada em 28/11/2026. Este documento registra opções; nenhuma consulta de CPF ou integração com birô foi realizada.

“Dívidas no nome da pessoa” pode significar restrições em birôs, contratos bancários em dia ou atrasados, ou ofertas de renegociação. As coberturas são diferentes. Não foi confirmada uma API pública gratuita que reúna todas essas informações de qualquer CPF.

## Opções comerciais para restrições

| Fornecedor | Cobertura documentada | Acesso e pontos a confirmar |
| --- | --- | --- |
| Serasa Experian | Relatórios PF com ocorrências como Pefin, Refin, dívidas vencidas, cheques e protestos, conforme o produto e as funcionalidades contratadas. | O portal documenta integração, autenticação e homologação. Layout e liberação de produção dependem do representante comercial. Confirmar licença para mostrar ao próprio titular os dados dentro do FinanceDash. [Portal de integração](https://www.serasaexperian.com.br/portal-integracao/). |
| Equifax Boa Vista | API Reports combina bases cadastrais, negativas, positivas e alternativas; os campos variam conforme o relatório escolhido. | Produto voltado a empresas e decisões de crédito. Referência técnica exige cadastro/login. Solicitar escopo comercial específico para acompanhamento financeiro do próprio consumidor. [API Reports](https://developer.equifax.com/products/apiproducts/equifax-boa-vista-api-reports). |
| Quod | Studio oferece soluções de crédito e recuperação por API ou lote; a consulta de pendências do consumidor contempla dívidas informadas por credores. | Escopo e valores dependem de contrato. Não foi confirmado um endpoint público que, sozinho, entregue todas as pendências para este uso. Validar produto, campos e permissão de exibição. [Quod Studio](https://cloud.inteligencia.quod.com.br/quod-studio), [termos oficiais](https://www.quod.com.br/termos-de-uso). |

Não foi localizada uma tabela pública de preços aplicável às consultas de API deste projeto. Solicitar cotação por volume, eventuais mínimos e funcionalidades. Consentimento do titular não substitui a contratação e a habilitação do produto.

## Empréstimos bancários: SCR e Belvo

O relatório SCR do Banco Central informa operações com bancos e financeiras, saldo e situação em dia ou em atraso. O titular pode emiti-lo gratuitamente pelo Meu BC/Registrato, seguindo os requisitos de autenticação indicados no serviço. Uma futura importação de relatório fornecido pelo próprio titular é uma alternativa a avaliar. [Serviço oficial do SCR](https://www.gov.br/pt-br/servicos/obter-relatorio-do-sistema-de-informacoes-de-credito-scr).

O acesso institucional ao SCR exige elegibilidade, habilitação e autorização do cliente; não equivale a uma API pública de CPF para qualquer aplicativo. A documentação descreve permissões Sisbacen e formas de consulta. [Manual de consultas do SCR](https://www.bcb.gov.br/content/estabilidadefinanceira/Leiaute_de_documentos/scrdoc3040/SCR3040_ConceitosDeConsultas.pdf), [referência técnica do serviço](https://www9.bcb.gov.br/wsscr2n/api/swagger-ui/index.html).

A API de contas da Belvo documenta contas de empréstimos e financiamentos, com saldo devedor e campos em `loan_data`, como valor contratado, custo efetivo e parcelas em aberto ou vencidas. Isso se limita às instituições e informações compartilhadas pelo titular. A presença desses campos na API geral não garante que a projeção MCP Panorama atualmente usada pelo FinanceDash os exponha; verificar a resposta disponível antes de implementar. [Detalhes de conta da Belvo](https://developers.belvo.com/pt-br/apis/belvoopenapispec/accounts/detailaccount.md).

Dados de empréstimos da Belvo e do SCR não substituem uma consulta de negativações. Também não se deve tratar ausência de dados como ausência de dívida.

## Renegociação e recomendação

O Serasa Limpa Nome Parceiros permite a credores disponibilizar suas carteiras e ofertas de negociação, inclusive via integração. Essa finalidade não representa uma consulta universal de todas as dívidas do consumidor. [Limpa Nome Parceiros](https://www.serasaexperian.com.br/solucoes/limpa-nome-parceiros/).

Para o FinanceDash, a recomendação técnica é primeiro verificar os empréstimos já disponíveis na conexão Belvo. Para acrescentar restrições por CPF, solicitar proposta da Serasa Experian e comparar com Equifax Boa Vista e Quod, confirmando expressamente o uso para acompanhamento e exibição ao próprio titular, a verificação de identidade exigida, a cobertura, a atualização e o preço. A integração de birô permanece pendente dessa definição comercial e das credenciais de homologação.
