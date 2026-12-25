# Desempenho do dashboard: progresso

Branch `feature/dashboard-performance`, criada de `origin/main` em `b7c3bd4`. Worktree `Eagle-dashboard-performance`.

## Estado

Concluído. Resultados, metas e limitações em [dashboard-performance.md](dashboard-performance.md).

| Etapa | Situação |
|---|---|
| Isolamento e linha de base | concluída |
| Renders, grade e painéis flutuantes | concluída |
| Watchlist | concluída |
| Cache de feeds e nomes | concluída |
| Abertura e pacote | concluída |
| Persistência | medida, sem mudança: menos de 1 ms por gravação |
| Memória, estresse e falhas | concluída, estável |
| Regressão completa | 1.206 testes, 0 falhas |

Pendente, fora desta branch: requisições de histórico e `resize` do gráfico, e o merge com a `main`. Detalhes no documento final.

## Linha de base (código sem alterações)

- Testes: servidor 217/217. Frontend 979/980: falha só `8h: loads, groups and draws the bars…`, em `src/chart`, já no código original.
- Build de produção: chunk `App` com 1.525 KB (397 KB gzip).
- Números completos em `docs/bench/before-*.json`.

## Problemas encontrados

1. O estado do gesto da grade vivia no componente que desenha todos os painéis: cada passo de um arraste renderizava cerca de 1.400 componentes.
2. O painel arrastado fica translúcido e cada linha da Watchlist tem uma célula fixa. O Chrome reorganizava todas as camadas a cada quadro (`Layerize`, cerca de 1.400 ms em 2 s de arraste). Medido com `--groups trace`.
3. A Watchlist montava todas as linhas, compilava a fórmula de cada célula a cada leitura e avaliava as fórmulas dentro do comparador da ordenação.
4. Trocar de dashboard buscava de novo feeds que acabavam de responder.

## Tentativas descartadas

- Trocar `opacity: 0` por cor transparente nos botões das linhas: `Layerize` não mudou (1.388 para 1.378 ms). Revertido.
- Guardar em cache o resultado de `allDashboards` para todos: a sincronização precisa ler sempre o estado atual. O reaproveitamento ficou só na tela (`locateOnce`).
- Pausar os feeds com a página oculta: um painel aberto em outra janela pararia de atualizar com a principal minimizada.
