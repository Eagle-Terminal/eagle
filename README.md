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
- Home e Markets dividem igualmente a linha abaixo de Search. Ao abrir uma dessas páginas fixada, as demais abas fixadas na pasta ou na lista geral continuam visíveis. Ao abrir uma página padrão sem pin ou sem dashboards fixados na visão atual, a barra exibe apenas a página escolhida.
- O botão direito em Home ou Markets abre um menu com ícone de pin para fixar ou desafixar. Também funciona na barra e com Shift+F10. As páginas fixadas aparecem junto com as abas de uma pasta ou de um dashboard.
- Folders fica acima de Dashboard. O `＋` abre o modo de edição com o campo para criar uma pasta. Nesse modo, clique no nome para renomear ou use o `×` para excluir.
- O `＋` de Dashboard cria um dashboard solto ou o coloca na pasta selecionada. Ao excluir uma pasta, seus dashboards ficam soltos e mantêm os pins da lista geral. Em caso de nome repetido, o dashboard transferido recebe um número.
- Escolher uma pasta filtra a lista e a barra mostra os dashboards fixados nela. Para voltar à lista completa, clique na pasta novamente ou use o botão de sair da pasta ao lado do título Dashboard.
- **Search** procura em todas as pastas e dashboards. Ao abrir um dashboard na lista geral, a barra mostra o dashboard aberto e os itens fixados nessa visão.
- Os dashboards usam ícones de pin. Alterar a fixação atualiza a barra imediatamente, preservando o dropdown, sua posição de rolagem e a página em uso. Desafixar a página atual não a fecha.
- Um dashboard em uma pasta pode ter um pin na pasta e outro na lista geral. As duas marcações são independentes.
- Clicar fora, pressionar Escape ou clicar em `×` fecha o dropdown. Escape em um formulário cancela primeiro a criação. O botão da marca também fecha o painel quando está aberto.
- Novos dashboards abrem sem pin. Nomes vazios ou repetidos no mesmo grupo não são aceitos.
- Pastas, dashboards, pins e a página ativa são salvos em `localStorage`, neste navegador e neste endereço. Não há sincronização com a conta original do Eagle.

## Escopo desta etapa

Home, Markets e dashboards possuem uma área de conteúdo vazia, pronta para as próximas etapas. Esta versão não implementa gráficos, dados financeiros, autenticação ou os demais módulos do Eagle original.

## Estrutura

- `src/workspace.ts`: modelo, navegação, fixação e validação dos dados salvos.
- `src/App.tsx`: barra, dropdown e formulários.
- `src/styles.css`: visual e adaptação a telas menores.
- `src/workspace.test.ts`: cenários de navegação, isolamento de pastas e persistência.
- `public/assets/`: águia, marca e fonte servidas localmente.
- `docs/requirements.md`: requisitos acordados para esta etapa.

## Referência visual

Conferida diretamente na sessão autenticada de `eagleterminal.com` em 27/11/2026. A barra original mede 42 px; o dropdown da watchlist mede 420 px. Esta versão usa 320 px.

As imagens da águia e da marca são os assets originais observados na página. O texto EAGLE permanece prateado; os destaques usam `--gold: #e0b669`, um tom representativo extraído dos pixels dourados da águia, que contém diversas tonalidades. A barra usa Roboto Condensed e o dropdown usa Arial, como a referência. Search tem 31 px, a linha de abas 25 px, cabeçalhos 20 px e linhas de dashboards 21 px. Folders reproduz os links de Quick Lists, com separadores `•` e sem ícones de pasta. Nenhum token, cookie, dado de conta ou código de API do Eagle original foi incorporado.
