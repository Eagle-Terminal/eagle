# Desempenho do dashboard

Branch `feature/dashboard-performance`, criada de `origin/main` em `b7c3bd4`. Nada em `src/chart/` foi alterado e nenhuma dependência foi adicionada.

## Resultado

Medianas em Chrome headless, com dados sintéticos e servidor simulado. `p8` e `p25` são dashboards com 8 e 25 painéis.

| Métrica | Antes | Depois | Melhoria |
|---|---:|---:|---:|
| Abertura fria, p8 | 813 ms | 677 ms | 17% |
| Abertura fria, p25 | 991 ms | 876 ms | 12% |
| Abertura quente, p8 | 726 ms | 688 ms | 5% |
| Abertura quente, p25 | 891 ms | 861 ms | 3%, dentro da variação |
| Troca para p8 | 173 ms | 134 ms | 23% |
| Troca para 16 painéis | 248 ms | 226 ms | 9% |
| Troca para p25 | 332 ms | 300 ms | 10% |
| Abrir painel | 28 ms | 32 ms | sem ganho |
| Abrir menu de um painel | 32 ms | 32 ms | sem ganho |
| Mover painel, p25: FPS | 16,8 | 55,9 | 3,3 vezes |
| Mover painel, p25: tempo de quadro (p95) | 166,5 ms | 17,1 ms | 90% |
| Mover painel, p25: CPU da thread principal | 96,5% | 27,2% | 72% |
| Redimensionar, p25: FPS | 54,4 | 57,7 | 6% |
| Redimensionar, p25: tempo de quadro (p95) | 33,3 ms | 17,1 ms | 49% |
| Componentes renderizados ao mover, p25 | 21.215 | 55 | 99,7% |
| Componentes renderizados ao redimensionar, p25 | 9.179 | 140 | 98% |
| Componentes renderizados ao abrir menu, p25 | 1.533 | 18 | 99% |
| Componentes renderizados ao selecionar ativo, p25 | 3.096 | 1.231 | 60% |
| Watchlist, 2.000 ativos: selecionar | 317 ms | 33 ms | 90% |
| Watchlist, 2.000 ativos: ordenar | 455 ms | 42 ms | 91% |
| Watchlist, 2.000 ativos: buscar | 351 ms | 28 ms | 92% |
| Watchlist, 5.000 ativos: selecionar | 1.514 ms | 40 ms | 97% |
| Watchlist, 5.000 ativos: ordenar | 2.666 ms | 63 ms | 98% |
| Memória (heap), 2.000 ativos | 52,3 MB | 13,5 MB | 74% |
| Memória (heap), 5.000 ativos | 139,2 MB | 14,6 MB | 90% |
| Arquivo `App` de produção (gzip) | 388 KB | 326 KB | 16% |
| Requisições na abertura, p25 | 129 | 140 | 11 a mais: os arquivos separados do pacote |
| Consultas de dados na abertura, p25 | 115 | 115 | sem ganho |
| Gravação do workspace | 0,9 ms | 0,6 ms | já era irrelevante |
| CPU ociosa, p25 | 0,3% | 0,2% | sem diferença real |
| Uso longo: heap da 12ª à 48ª troca de dashboard | 17,7 para 18,6 MB | 16,8 para 17,7 MB | estável nos dois, sem acumular elementos |

### Metas

| Meta | Resultado |
|---|---|
| Dashboard utilizável em menos de 1,5 s, quente | Atingida: 0,69 a 1,09 s, de 8 a 50 painéis |
| Troca de dashboard em menos de 200 ms | **Atingida só com 8 painéis.** 226 ms com 16 e 300 ms com 25 |
| Abrir painel em menos de 100 ms | Atingida: 32 ms |
| Selecionar ativo em menos de 50 ms | Atingida: 33 ms com 2.000 ativos e 40 ms com 5.000 |
| Abrir menu em menos de 50 ms | Atingida: 32 ms |
| Ordenar 2.000 ativos em menos de 100 ms | Atingida: 42 ms |
| Menos requisições duplicadas | **Parcial.** O catálogo de nomes e os feeds recentes não se repetem, mas o total por troca não caiu (31 e 35 com 25 painéis), porque o histórico dos gráficos ocupa essa janela |

O que sobra na troca é a montagem dos próprios painéis: estilo, layout e desenho inicial. Uma parte é o `resize` do gráfico, listado nos pontos de integração.

### Perfis

A máquina real é um i5-8265U com 16 GB. Os outros perfis são **emulados** pelo Chrome nessa mesma máquina, não aparelhos reais.

| Perfil | Medida | Antes | Depois |
|---|---|---:|---:|
| CPU 4 vezes mais lenta, p8 | Abertura fria | 3.694 ms | 3.212 ms |
| | Abertura quente | 3.432 ms | 2.799 ms |
| | Mover painel | 2,3 fps | 14 fps |
| | Redimensionar | 4,4 fps | 24,4 fps |
| | Selecionar em 2.000 ativos | 1.597 ms | 152 ms |
| | Ordenar 2.000 ativos | 7.454 ms | 251 ms |
| Rede de 10 Mbps com 80 ms, p8 | Abertura fria | 1.394 ms | 1.243 ms |
| | Abertura quente | 817 ms | 760 ms |

Num computador quatro vezes mais lento, o arraste melhora muito, mas ainda não é fluido.

### Como os números foram obtidos

- Abertura, troca, tamanhos, abrir painel e perfis: original e atual em rodadas alternadas (3 ou 4), com `ab.mjs`. Cada valor de cada rodada está em `docs/bench/`.
- Mover, redimensionar e Watchlist na velocidade normal: uma rodada de cada lado, em sequência. As diferenças são muito maiores que a variação e se repetiram nas rodadas com CPU lenta. Foram medidas antes das duas últimas correções, que não mexem na grade nem na Watchlist.
- Outros programas usavam de 45% a 77% da CPU durante as medições. Os valores absolutos devem ser melhores numa máquina livre. Uma primeira rodada, com a CPU entre 60% e 100%, foi descartada.
- `drag` e `resize` com CPU lenta mostram mais tempo de script no "depois" porque o navegador consegue processar mais quadros no mesmo tempo.

### Verificações

- 1.206 testes, 0 falhas. No código original, o teste `8h: loads, groups and draws the bars…` de `src/chart` falhou uma vez sob carga.
- Tipos e build de produção sem erros. O build usou variáveis falsas de ambiente.
- Imagens iguais pixel a pixel às do original em seis telas (8, 16, 25 e 50 painéis, 500 ativos, 1024x768 e 1920x1080) e nas quatro páginas de configurações.
- No Chrome: rolagem até o último de 2.000 ativos, foco e Tab, arraste para fora da área montada, redimensionamento por toque.
- 100 trocas de ativo e 60 aberturas e fechamentos de painel sem erros nem acúmulo de elementos. Duas abas editando o mesmo workspace mantiveram as duas edições.
- Com todas as consultas falhando, a página abre, responde e não repete chamadas.

### Limitações

- O Ctrl+F do navegador só encontra as linhas montadas em listas com mais de 60 ativos. A busca da própria Watchlist encontra todos.
- Não foi testado com dados reais, conta real, Firefox, Safari nem aparelhos físicos lentos.
- O efeito do número de colunas da Watchlist não foi medido em separado: os testes usam 11 colunas, 9 delas com fórmula.
- O preview da Vercel falhou nesta branch e também em `feature/chart-performance`; a `main` publica normalmente. O log exige acesso à conta da Vercel. A causa provável é `scripts/verify-release-environment.mjs` não encontrar as variáveis de Preview para essas branches.

## O que deixava o dashboard lento e o que mudou

| Gargalo | Evidência | Mudança |
|---|---|---|
| Cada passo de um arraste ou redimensionamento renderizava todos os painéis | Contagem de componentes renderizados (`--groups renders`) | O estado do gesto saiu de `DashboardGrid` e ficou em `PanelGrid`, que só reposiciona as molduras |
| Durante o arraste, o Chrome reorganizava as camadas da página inteira a cada quadro | Rastreamento do navegador (`--groups trace`), função `Layerize` | `will-change: transform` nos painéis, só enquanto o gesto dura |
| Abrir um menu renderizava o dashboard | Contagem de componentes | `DashboardGrid` com `memo` e propriedades estáveis em `App` |
| A Watchlist montava todas as linhas | Elementos na página e tempo de seleção | Acima de 60 ativos, só as linhas próximas da área visível são montadas (`useRowWindow`) |
| A ordenação recalculava a fórmula a cada comparação | Perfil de CPU | Cada valor é lido uma vez por ativo, e a fórmula é compilada uma vez por texto |
| A busca da Watchlist era calculada mesmo fechada | Perfil de CPU | Calculada só com a busca aberta |
| Voltar a um dashboard repetia consultas recém-respondidas | Registro de requisições por troca | A última resposta válida é reaproveitada até a hora em que o painel já ia atualizar (`feedCache`) |
| O catálogo de nomes era baixado a cada dashboard | Registro de requisições por troca | Baixado de novo só depois de 5 minutos |
| Diário, on-chain, estratégias, AI Terminal e configurações vinham no primeiro download | Análise do pacote (`bundle.mjs`) | Arquivos separados, buscados quando a página fica ociosa |
| Arrastar um painel flutuante renderizava o dashboard a cada passo | Leitura do código | A moldura se move direto e a posição é gravada ao soltar |

### Garantias mantidas

- **Dados atuais:** o reaproveitamento nunca passa do intervalo de atualização que o painel já tinha. Resposta marcada como antiga, erro e o botão Retry sempre consultam de novo.
- **Contas:** uma resposta só é reaproveitada na sessão que a pediu, mesmo que chegue depois da troca de conta.
- **Workspace:** a gravação e a sincronização leem sempre o estado atual. O reaproveitamento de cálculos ficou restrito à tela.
- **Teclado e arraste na Watchlist:** a linha com foco, as vizinhas dela e a linha arrastada continuam montadas fora da área visível.

## Regressões que o próprio benchmark pegou

- **Primeira abertura de painéis separados do pacote:** o React segura o aviso "Loading…" por cerca de 300 ms mesmo com o código já em memória. Trades passou de cerca de 45 para 337 ms e Whale Buy/Sell Volume de cerca de 110 para 370 ms. `lazyPart` agora usa o componente direto quando ele já foi buscado.
- **Altura das linhas da Watchlist:** a primeira versão forçava um cálculo de layout a cada abertura, cerca de 85 ms no dashboard de 25 painéis. A medida agora vem do `ResizeObserver`.

## Tentativas descartadas

- **Trocar `opacity: 0` por cor transparente nos botões das linhas:** `Layerize` foi de 1.388 para 1.378 ms. Revertido.
- **Guardar `allDashboards` em cache para todos:** quebrou dois testes de persistência. A sincronização precisa ler o estado atual.
- **Pausar as atualizações com a página oculta:** um painel aberto em outra janela pararia de atualizar quando a principal fosse minimizada.
- **Adiar `metrics/catalogData` (384 KB):** a validação do workspace precisa dele antes de abrir.
- **Adiar a lista local de nomes (84 KB):** a busca ficaria sem nomes até o download.
- **Agrupar ou adiar gravações do workspace:** cada ação grava uma vez, e adiar criaria uma janela de perda de dados.

## Pontos para integrar com a branch do gráfico

Os itens 1 e 2 foram feitos em `integration/eagle-performance`: veja [eagle-performance-integration.md](eagle-performance-integration.md).

Dependem de `src/chart/` e por isso não foram alterados:

1. `historyPilot.ts` guarda no máximo 60 séries (`DEFAULT_MAX_SERIES`). Um dashboard com 100 ativos passa disso, então voltar a ele busca séries de novo. Vale medir um limite maior por número de séries, mantendo o de barras (`DEFAULT_MAX_BARS`).
2. Cada série é uma requisição a `/api/chart-history`. Uma rota que aceite vários símbolos reduziria cerca de 100 requisições a poucas na abertura.
3. `resize` em `ChartPane` força o cálculo de layout na montagem, cerca de 65 ms por troca para o dashboard de 25 painéis.

## Integração com a `main`

A `main` recebeu 5 commits de Team depois da criação da branch. Uma simulação de merge mostrou dois conflitos, um em cada arquivo:

- `src/App.tsx`: a propriedade `team` agora vem de um `useMemo`. Incluir nele o campo `theme` e a dependência `appearance.theme`.
- `src/dashboard/DashboardGrid.tsx`: a assinatura do componente ficou dentro de `memo(...)`. Manter o `memo` e acrescentar as propriedades novas.

Depois do merge, conferir se `JournalGuest` não traz os painéis do diário de volta para o primeiro download.

## Como repetir

```sh
npm run bench:build                       # versão atual em artifacts/bench
npm run bench -- --groups load,switch     # tempos; --cpu 4, --network 80,10, --layouts p8,p25, --sizes 2000
npm run bench:check                       # reprova regressões, por contagem e não por tempo
npm run bench:verify                      # rolagem, teclado, arraste e toque no Chrome
node scripts/bench/ab.mjs --name load -- --groups load --layouts p8,p25   # original e atual em rodadas alternadas
node scripts/bench/compare.mjs            # tabela a partir de docs/bench/*.json
```

### Os dois métodos de redimensionamento

`--groups renders` mede o redimensionamento de duas formas. As duas contam todos os componentes renderizados, inclusive por atualizações de fundo.

| Saída | Como mede | No `bench:check` |
|---|---|---|
| `renders resize p25` | 125 movimentos em 2 s, sem esperar cada um | Reprova acima de 500 componentes ou se a largura não mudar |
| `renders resize fixed30 p25` | 30 movimentos em 2 s, esperando cada um | Controle extra, mais lento. Reprova acima de 500 |

- **O de 125 movimentos continua valendo.** O de 30 é um controle reproduzível e não o substitui. Os números dos dois não são comparáveis.
- **Variação:** em 5 execuções anteriores do mesmo build, o contínuo teve de 135 a 146 renderizações (5 a 7 larguras) e, uma vez, 962 (51 larguras). Parado, o dashboard teve 15.
- **Ajuste adaptativo:** se `useGridGestures.ts` percebe dois intervalos lentos seguidos entre quadros (mais de 25 ms e menos de 250 ms), a prévia passa a seguir a grade até o fim do gesto. Isso pode acontecer ou não em cada execução. No controle de 30 movimentos, o ritmo mais lento pode ativar o ajuste.
- **Limite:** a contagem de renderizações e larguras não mede tempo nem prova que o ajuste foi ativado.
- **Larguras:** `widths` conta as larguras diferentes vistas no painel, incluindo a inicial. O controle de 30 também falha se a largura não mudar no meio do gesto ou não voltar à inicial (tolerância de 1 px).
- **Parado:** `idle2500ms` mostra 2,5 s sem gesto, medidos entre os dois métodos.

O `ab.mjs` compara `artifacts/bench` com `artifacts/bench-base`. A pasta `artifacts` não vai para o Git: em outra cópia, gere a base a partir de `b7c3bd4` com a pasta `scripts/bench` desta branch e `--outDir ../../artifacts/bench-base`.

O benchmark usa workspaces sintéticos e um servidor local simulado. Nenhum provedor real é consultado.
