# Eagle

Primeira etapa do projeto: barra superior e organizador de páginas, folders e dashboards.

## Executar

Requer Node.js 24 ou superior.

```sh
npm install
npm run dev
```

Abra o endereço local exibido pelo Vite. Para verificar e gerar a versão de produção:

```sh
npm test
npm run build
npm run preview
```

## Comportamento

- Clique na águia, na marca EAGLE ou na seta cinza para abrir o dropdown de organização.
- A pasta Classic fica abaixo de Dashboard quando nenhuma pasta está selecionada. Clique nela para mostrar ou ocultar Home, Markets, Journal, Themes e Research. Os cinco itens usam a navegação e os pins dos demais dashboards.
- A barra começa com uma divisória após EAGLE. Clique em uma divisória para alternar entre linha e bolinha ou excluí-la. Use o botão direito na marca EAGLE para recolocar a divisória inicial ou em uma aba para inserir uma à esquerda ou à direita.
- Os nomes dos dashboards aparecem em maiúsculas na barra. Alertas e o espaço da foto de perfil ficam à direita como controles visuais.
- Os cinco dashboards de Classic são fixos. Em dashboards criados pelo usuário, ADD APPS aparece na barra e no centro da área vazia. Os botões de ADD APPS são visuais nesta etapa.
- Folders fica acima de Dashboard. O `＋` abre o modo de edição com o campo para criar uma pasta. Nesse modo, clique no nome para renomear ou use o `×` para excluir.
- O `＋` de Dashboard cria um dashboard solto ou o coloca na pasta selecionada. Ao excluir uma pasta, seus dashboards ficam soltos e mantêm os pins da lista geral. Em caso de nome repetido, o dashboard transferido recebe um número.
- Escolher uma pasta filtra a lista e a barra mostra os dashboards fixados nela. Para voltar à lista completa, clique na pasta novamente ou use o botão de sair da pasta ao lado do título Dashboard.
- **Search** procura por pastas e dashboards. Na lista geral, clique em Classic para ver os itens da pasta que correspondem à busca. Ao abrir um dashboard na lista geral, a barra mostra o dashboard aberto e os itens fixados nessa visão.
- Os dashboards usam ícones de pin. Alterar a fixação atualiza a barra imediatamente, preservando o dropdown, sua posição de rolagem e a página em uso. Desafixar a página atual não a fecha.
- Cada pasta e a lista geral têm sua própria ordem de pins na barra. Fixar um dashboard o coloca no fim da sequência dessa visão. A ordem é salva no navegador.
- Clicar fora, pressionar Escape ou clicar na marca fecha o dropdown. Escape em um formulário cancela primeiro a criação.
- Novos dashboards abrem sem pin. Nomes vazios ou repetidos no mesmo grupo não são aceitos.
- Pastas, dashboards e pins são compartilhados entre abas do mesmo navegador e endereço. Cada aba mantém sua navegação, e ao recarregar o Eagle restaura a última página salva. A gravação usa Web Locks para evitar perda de dados entre abas e requer HTTPS ou o endereço local de desenvolvimento.

## Escopo desta etapa

Os dashboards possuem uma área de conteúdo vazia, pronta para as próximas etapas. Esta versão não implementa gráficos, dados financeiros, autenticação ou os demais módulos do Eagle original.

## Estrutura

- `src/workspace.ts`: modelo, navegação, fixação e validação dos dados salvos.
- `src/App.tsx` e `src/TopNavigation.tsx`: barra superior e divisórias.
- `src/WorkspaceMenu.tsx` e `src/Dashboards.tsx`: busca, organização de pastas e ações dos dashboards.
- `src/ActionMenu.tsx` e `src/WorkspaceForms.tsx`: menus e formulários usados pelo dropdown.
- `src/useWorkspace.ts`: armazenamento local e atualização entre abas.
- `src/useWorkspace.test.ts`: proteção dos dados salvos e falhas de gravação.
- `src/styles.css`: visual e adaptação a telas menores.
- `src/workspace.test.ts`: cenários de navegação, isolamento de pastas e persistência.
- `public/assets/`: águia, marca e fonte servidas localmente.
- `docs/requirements.md`: requisitos acordados para esta etapa.

## Referência visual

Conferida diretamente na sessão autenticada de `eagleterminal.com` em 27/11/2026. A barra original mede 42 px; o dropdown da watchlist mede 420 px. Esta versão usa 320 px.

As imagens da águia e da marca são os assets originais observados na página. O texto EAGLE permanece prateado; os destaques usam `--gold: #e0b669`, um tom representativo extraído dos pixels dourados da águia, que contém diversas tonalidades. A barra usa Roboto Condensed e o dropdown usa Arial, como a referência. Search tem 31 px, os cabeçalhos 20 px e as linhas de dashboards 21 px. Folders reproduz os links de Quick Lists, com separadores `•` e sem ícones de pasta. Nenhum token, cookie, dado de conta ou código de API do Eagle original foi incorporado.
