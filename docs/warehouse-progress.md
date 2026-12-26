# EAGLE | Coordenação do armazém de preços

## 26/12/2026 · Escopo autorizado

- Base aprovada e conferida em origin, integration/eagle-performance-v2 e130d7e97592feec00b6ee39def12948ac87f64f. Branch exclusiva feature/eagle-smart-data-warehouse. Os 80 commits além da main b5b387e precisam de revisão própria ao integrar a V2.
- Claude Code executa o código em modo restrito na worktree, sem shell, MCP, navegador, configurações do projeto ou variáveis de produção. Codex define etapas, revisa os diffs, executa validações independentes e faz commits locais. Se houver limite ou indisponibilidade, pausar e informar o usuário antes de substituir o executor. Não iniciar segundo executor.
- Sem push, deploy, merge, alteração de ambiente, credenciais, serviços, custos de infraestrutura, backup real ou carga de mercado. Somente testes locais e dados simulados. A homologação remota compartilha o histórico com produção.
- Plano detalhado fora do Git em ../Eagle-plano-armazem-20261226.html. Prompts e andamento local em artifacts/coordination. Dependências instaladas com npm ci --ignore-scripts --no-audit --no-fund --prefer-offline.

## Sequência e critérios

1. Abertura. Corrigir a composição de histórico e sessão dos 20 períodos. Medir a primeira série completa, mudanças, avisos e pintura. Garantir navegação, consultas em paralelo, nenhuma espera quando desnecessária e falhas com saída limitada.
2. Integridade. Rever reset intradiário, resposta truncada, confirmação de ajustes, isolamento e promoção ou recuperação atômica. Testar banco descartável.
3. Política. Identidade e conflitos, 48 ações + 15 pares USD + 3 ETFs, quatro bases, calendário, demanda e simulação sem escrita.
4. Execução. Fila com prioridade e limites compartilhados, estado persistente, pausa, cancelamento e recuperação. Atualização de sessão dentro do serviço, desabilitada por padrão.
5. Observabilidade. Capacidade, uso e latências por origem com controle administrativo. Testar a separação de ambientes.
6. Validação. Comparação local com e130d7e, navegador e quadros, testes, documentação de operação, integração V2 e reversão.

## Execução

- 01-opening em andamento. Claude Code 2.1.358. A auditoria reproduziu com SQLite em memória e simulação de 24/12 às 13h25 NY duas composições em 20/20 períodos tanto na main como na V2. Referência em 1m de 390 para 600 barras e em 1D de 750 para 751.
