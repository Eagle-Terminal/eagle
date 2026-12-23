# Eagle

Primeira etapa do projeto: barra superior e organizador de páginas, folders e dashboards.

## Executar

Requer Node.js 24 (`engines` no `package.json`). O serviço de histórico não inicia com outra versão.

```sh
npm install
npm run dev
```

Abra o endereço local exibido pelo Vite. O gráfico requer um serviço de histórico real configurado no ambiente do servidor, conforme [server/README.md](server/README.md).

O desenvolvimento sem login fica restrito ao próprio computador e exige a ausência das configurações de acesso. Antes de compilar ou executar a prévia, configure o ambiente de homologação ou produção conforme [Acesso ao Eagle](docs/eagle-access.md). Forneça as variáveis ao processo do servidor também ao iniciar a prévia.

```sh
npm test
npm run build
npm run preview
```

## Comportamento

- Clique na águia, na marca EAGLE ou na seta cinza para abrir o dropdown de organização.
- Home aparece como dashboard fixo na lista geral e pode ser aberto ou fixado na barra.
- A barra começa com uma divisória após EAGLE. Clique em uma divisória para alternar entre linha e bolinha ou excluí-la. Use o botão direito na marca EAGLE para recolocar a divisória inicial ou em uma aba para inserir uma à esquerda ou à direita.
- Os nomes dos dashboards aparecem em maiúsculas na barra. Alertas e Perfil abrem caixas compactas no estilo do menu Eagle.
- Em dashboards criados pelo usuário, ADD APPS aparece na barra e no centro da área vazia e abre o catálogo de apps (veja Grade de painéis).
- Folders fica acima de Dashboard. O `＋` abre o modo de edição com o campo para criar uma pasta. Nesse modo, clique no nome para renomear ou use o `×` para excluir. As pastas Markets, Research, Calendars e Journal são protegidas contra renomeação e exclusão.
- O `＋` de Dashboard cria um dashboard solto ou o coloca na pasta selecionada. Ao excluir uma pasta, seus dashboards ficam soltos e mantêm os pins da lista geral. Em caso de nome repetido, o dashboard transferido recebe um número.
- Escolher uma pasta filtra a lista e a barra mostra os dashboards fixados nela. Para voltar à lista completa, clique na pasta novamente ou use o botão de sair da pasta ao lado do título Dashboard.
- **Search** procura por pastas e dashboards. Ao abrir um dashboard na lista geral, a barra mostra o dashboard aberto e os itens fixados nessa visão.
- Os dashboards usam ícones de pin. Alterar a fixação atualiza a barra imediatamente, preservando o dropdown, sua posição de rolagem e a página em uso. Desafixar a página atual não a fecha.
- Cada pasta e a lista geral têm sua própria ordem de pins na barra. Fixar um dashboard o coloca no fim da sequência dessa visão. A ordem é salva no navegador.
- Clicar fora, pressionar Escape ou clicar na marca fecha o dropdown. Escape em um formulário cancela primeiro a criação.
- Novos dashboards abrem sem pin. Nomes vazios ou repetidos no mesmo grupo não são aceitos.
- Pastas, dashboards e pins são compartilhados entre abas do mesmo navegador e endereço. Cada aba mantém sua navegação, e ao recarregar o Eagle restaura a última página salva. A gravação usa Web Locks para evitar perda de dados entre abas e requer HTTPS ou o endereço local de desenvolvimento.

## Grade de painéis

Dashboards criados pelo usuário têm uma grade de 36 × 36 células, com o motor de `src/dashboard/engine/` (revisão `4f08d2c` do Lab). Home continua sem grade.

Para testar, rode `npm run dev`, abra o dropdown pela águia, crie um dashboard no `＋` de Dashboard e use ADD APPS.

- **Add Apps** abre o catálogo fixo na lateral direita, abaixo da barra superior. Busque pelo nome ou abra as seções FAVORITES, CORE, VISUALIZATIONS, RESEARCH, JOURNAL e TOOLS. O navegador lembra quais seções foram fechadas. Arraste abas para cima ou para baixo de outra para mudar a ordem. Você também pode arrastar entre seções ou para FAVORITES para guardar um atalho. Abra a engrenagem ao lado de Search e escolha Criar caixa para salvar uma aba no catálogo. Clique em um app para colocá-lo no primeiro vão livre (sem vão, ele divide o maior painel) ou arraste o app até a grade para escolher o lugar. Um destino inválido aparece tracejado em vermelho e soltar ali não cria nada.
- **Mover** pelo espaço livre do cabeçalho. Os vizinhos cobertos saem do caminho e voltam quando a prévia se afasta. **Redimensionar** pelas quatro bordas e pelos quatro cantos. Use as setas do teclado com o foco no espaço livre ou numa borda da grade.
- **Esc** ou perda de foco da janela cancelam o gesto sem gravar. Soltar fora da área visível cancela um movimento. Um redimensionamento grava o tamanho no limite da grade.
- O menu de três pontos do painel tem **POP UP** para abrir seu conteúdo numa janela, **Settings** para editar seu nome e **Delete** para removê-lo da grade.
- A disposição completa é gravada no dashboard, junto ao restante do workspace (`eagle.workspace.v1`), ao concluir cada gesto válido. Recarregar restaura painéis, posições e tamanhos.
- O catálogo padrão fica em `src/dashboard/catalog.ts`, com o tamanho com que cada app entra na grade. Chart, Watchlist, Metrics e Notes têm conteúdo; Alerts e as caixas criadas no catálogo ainda exibem um espaço reservado.

### Pendências

- Conteúdo do Alerts: hoje é um espaço reservado.
- Arrastar do catálogo usa o arrasto nativo do navegador, que não funciona em telas de toque. Em toque, use o clique.
- Em larguras estreitas, cada coluna tem cerca de 10 px, e títulos de painéis pequenos aparecem truncados.

## Escopo desta etapa

O painel Chart tem o motor gráfico próprio, com desenhos, indicadores e templates. O gráfico carrega velas reais da Alpaca sob demanda, pelo serviço de histórico. Uma falha de conexão aparece no painel, com a opção de tentar novamente.

## Estrutura

- `src/workspace.ts`: modelo, navegação, fixação e validação dos dados salvos.
- `src/App.tsx` e `src/TopNavigation.tsx`: barra superior e divisórias.
- `src/WorkspaceMenu.tsx` e `src/Dashboards.tsx`: busca, organização de pastas e ações dos dashboards.
- `src/ActionMenu.tsx` e `src/WorkspaceForms.tsx`: menus e formulários usados pelo dropdown.
- `src/useWorkspace.ts`: armazenamento local e atualização entre abas.
- `src/useWorkspace.test.ts`: proteção dos dados salvos e falhas de gravação.
- `src/dashboard/DashboardGrid.tsx`: grade dos dashboards e gravação da disposição.
- `src/dashboard/catalog.ts`: apps disponíveis em Add Apps e o tamanho com que cada um entra.
- `src/chart/`: painel Chart, com o motor gráfico em `src/chart/engine/` e o histórico do piloto em `historyPilot.ts`.
- `server/`: serviço de histórico do piloto (veja `server/README.md`).
- `src/dashboard/engine/`: motor da grade vindo do Lab (veja o README da pasta).
- `src/dashboard/*.test.tsx`: fluxo da grade no App, com o armazenamento do navegador.
- `test/`: carregador de `.tsx` e DOM (jsdom) usados por `npm test`.
- `src/styles.css`: visual e adaptação a telas menores.
- `src/workspace.test.ts`: cenários de navegação, isolamento de pastas e persistência.
- `public/assets/`: águia, marca e fonte servidas localmente.
- `docs/requirements.md`: requisitos acordados para esta etapa.

## Referência visual

Conferida diretamente na sessão autenticada de `eagleterminal.com` em 27/11/2026. A barra original mede 42 px; o dropdown da watchlist mede 420 px. Esta versão usa 320 px.

As imagens da águia e da marca são os assets originais observados na página. O texto EAGLE permanece prateado; os destaques usam `--gold: #e0b669`, um tom representativo extraído dos pixels dourados da águia, que contém diversas tonalidades. A barra usa Roboto Condensed e o dropdown usa Arial, como a referência. Search tem 31 px, os cabeçalhos 20 px e as linhas de dashboards 21 px. Folders reproduz os links de Quick Lists, com separadores `•` e sem ícones de pasta. Nenhum token, cookie, dado de conta ou código de API do Eagle original foi incorporado.
