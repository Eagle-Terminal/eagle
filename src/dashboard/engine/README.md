# Motor da grade de painéis

Lógica e gestos de uma grade de painéis móveis, redimensionáveis e removíveis, sem visual nenhum. A aplicação desenha os painéis, o catálogo ("Add Apps") e a persistência; o motor diz onde cada coisa fica e quando gravar.

| Arquivo | O que é |
| --- | --- |
| `core.ts` | Cálculo puro, sem DOM e sem dependências |
| `useGridGestures.ts` | Hook React com os gestos: ponteiro, teclado, rolagem na borda, arrasto do catálogo |
| `index.ts` | Exportações públicas |
| `ExampleGrid.tsx` | Exemplo mínimo e sem estilo de como ligar tudo |
| `*.test.ts(x)` | Testes do núcleo e dos gestos, pelo exemplo |

Dependência de execução: React 18 ou mais recente. No Eagle, os testes rodam com `node --test` (`npm test`), com jsdom e o carregador de `.tsx` de `test/`.

Copiado da revisão `c8e3f9c` do Lab e atualizado até `4f08d2c`. Diferenças em relação a ela:

- Importações com a extensão `.ts`, como pede o Node e o restante do Eagle.
- `useRef(undefined)` em `useGridGestures.ts`, exigido pelos tipos do React 19.
- Testes convertidos de Vitest para `node:test`, com os mesmos casos.
- `DashboardCanvas.tsx`, citado abaixo, é do Lab. No Eagle, o equivalente é `src/dashboard/DashboardGrid.tsx`, que ainda não memoriza o conteúdo porque os painéis só mostram um texto reservado.

Mantenha esta pasta igual ao Lab: atualizar fica sendo copiar os arquivos e refazer só os itens acima. O Eagle não usa `suggestion` nem `ExampleGrid.tsx`; eles ficam pela paridade com o Lab e não entram no build, porque nada do app os importa.

## Modelo

Um painel é qualquer objeto com `{ id, x, y, w, h }` em **células**; o motor preserva os outros campos (tipo, título, configurações).

- **Grade.** `DEFAULT_GRID`: 36 colunas × 36 linhas. As 36 linhas ocupam a altura visível, e o passo vertical é `altura / 36`. A largura das colunas acompanha a largura do contêiner.
- **Limites.** Nenhum gesto aumenta o número de linhas. Uma disposição salva que já passava de 36 mantém a própria altura e rola.
- **Mínimo.** 3 × 3 células.
- **Vão.** `gap` px entre painéis, metade de cada lado, também no topo e no fim da grade: o painel de altura cheia termina `gap / 2` antes do fim do contêiner.
- **Configuração.** Tudo isso vem de `GridConfig`. Passe outro objeto para `useGridGestures({ grid })` e para as funções de `core.ts`.

## Comportamento

- **Mover.** Pela alça (`moveHandleProps`), em passos de célula. A prévia só vale quando os painéis cobertos cabem, com o mesmo tamanho, em algum espaço livre da grade: eles vão para o espaço mais próximo e voltam assim que a prévia sai de cima. Se algum não cabe, a prévia fica **inválida** (`preview.invalid`): ninguém se mexe e soltar não grava nada.
- **Redimensionar.** Por 4 bordas e 4 cantos (`resizeHandleProps`), em passos de célula. O vizinho coberto se afasta no sentido do gesto; ao bater num painel ou no limite da grade, ele encolhe por esse lado. Quando chegaria abaixo do mínimo, o gesto trava no maior tamanho válido.
- **Gravar.** `onChange(disposiçãoCompleta)` é chamado **uma vez**, ao soltar um gesto válido. Esc, perda de foco da janela ou cancelamento do ponteiro descartam o gesto. Soltar fora da área visível descarta um movimento, mas um redimensionamento grava o tamanho já travado no limite da grade. Cada passo de seta no teclado grava na hora.
- **Vãos.** Não há gravidade: os vãos deixados por um movimento ou uma remoção continuam vazios.
- **Painel novo.** `newPanelPlacement(painéis, w, h)` amplia o primeiro painel e adapta os seguintes ao melhor vão livre. Quando falta espaço, a rolagem permite adicionar abaixo dos painéis. No modo fixo, a função procura um painel que possa ser dividido e retorna `null` se nenhum comportar a divisão. Aplique a posição e a possível divisão com `addPanel(painéis, novo, split)`.
- **Remover.** A aplicação filtra o painel e chama a própria persistência; o motor não precisa de nada.

## Ligando o "Add Apps"

Cada app do catálogo declara o tamanho com que entra. Os valores de referência, em colunas × linhas:

| Tamanho | Apps |
| --- | --- |
| 8 × 8 | Gráfico, mapa de calor, gráfico de bolhas, ranking de temas |
| 6 × 8 | Screener, watchlist |
| 6 × 6 | Painel de dados, alertas |

```tsx
// Clique no catálogo
const placement = newPanelPlacement(panels, app.w, app.h)
if (placement) save(addPanel(panels, { id: crypto.randomUUID(), kind: app.kind, ...placement.rect }, placement.split))

// Ponteiro ou foco sobre o item do catálogo: só mostra o destino, sem mexer em ninguém
const grid = useGridGestures({ panels, onChange: save, suggestion: { id: 'preview', kind: app.kind, ...rect } })
```

Para arrastar um item do catálogo até a grade, use o arrasto nativo do navegador. No `dragstart`, faça `event.dataTransfer.setData(GRID_PANEL_DRAG, panel.id)` e passe o painel em `insertion`. A grade mostra o destino sob o ponteiro e grava ao soltar.

## API do hook

```ts
const grid = useGridGestures({ panels, onChange, disabled?, insertion?, suggestion?, grid?, gap?, dragType? })
```

| Campo | Uso |
| --- | --- |
| `containerRef`, `containerProps`, `containerStyle` | No elemento da grade. Ele precisa ficar **dentro de um elemento rolável**, cuja altura visível define o passo vertical. `containerStyle` traz `position`, a altura e as variáveis `--grid-columns` e `--grid-row`, para desenhar a grade pontilhada durante o gesto. |
| `items` | `{ panel, rect, state }` para cada painel. Desenhe em `position(rect)`. `state`: `origin` (painel sendo movido, ainda na partida), `resize` (sendo redimensionado) ou `displaced` (vizinho deslocado pela prévia). |
| `preview` | `{ rect, invalid }`: destino do gesto ou sugestão do catálogo. |
| `gesture` | `move`, `resize`, `add`, `suggest` ou `undefined`: útil para cursor e grade pontilhada. |
| `moveHandleProps(id)`, `resizeHandleProps(id, borda)` | Espalhe nos botões das alças. As bordas são `n s e w ne nw se sw`. |
| `position(rect)` | Estilo absoluto do retângulo, com `gap` px entre painéis (padrão: 8). |
| `adding`, `rowHeight`, `rows` | Estado auxiliar. |

Os componentes de cada painel não são recriados durante a prévia: só a posição muda. Para manter gráficos e tabelas montados, memorize o conteúdo por `id`, como faz `DashboardCanvas.tsx`.

## Aproximações e pontos em aberto

- **Encaixe dos vizinhos.** A busca (do mais próximo para o mais distante, voltando atrás quando o seguinte não cabe) reproduz os casos de referência, mas não segue uma regra conhecida. Ela para em `searchLimit` tentativas.
- **Disposições antigas.** Uma disposição com mais de 36 linhas mantém a própria altura: decisão nossa.
- **Arrasto do catálogo.** O destino fica centrado no ponteiro, com as mesmas regras de validade do movimento. Desenho nosso, ainda não comparado com uma referência.
- **Grade sem nenhum painel divisível.** O painel novo vai para baixo de tudo, e a grade passa de 36 linhas.
