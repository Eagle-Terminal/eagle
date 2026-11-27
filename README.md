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

- O `＋` após EAGLE abre o dropdown de organização.
- Home e Markets dividem igualmente a linha abaixo de Search, sem ícones ao lado. Clicar abre a página e a mostra na barra, mesmo sem fixação. Ao abrir outra página, a anterior sem pin sai da barra.
- O botão direito em Home ou Markets abre um menu com ícone de pin para fixar ou desafixar. Também funciona na barra e com Shift+F10. Páginas fixadas permanecem ao trocar de página.
- Folders tem um `＋` para criar pastas. A seção Dashboard permite criar dashboards dentro da pasta selecionada.
- Uma pasta fica ativa por vez. Selecionar outra substitui a pasta e seus dashboards na barra; a página muda imediatamente para o primeiro dashboard com pin, ou para a pasta quando nenhum estiver fixado. Clicar novamente na pasta ativa a desseleciona, remove suas abas da barra e volta à última página padrão utilizada.
- O dropdown mostra todos os dashboards da pasta, inclusive os que não têm pin. Um dashboard sem pin pode ser aberto pelo dropdown.
- Os dashboards usam ícones de pin. Alterar a fixação atualiza a barra imediatamente, preservando o dropdown, sua posição de rolagem e a página em uso. Desafixar a página atual não a fecha.
- Clicar fora, pressionar Escape ou clicar em `×` fecha o dropdown. Escape em um formulário cancela primeiro a criação. O botão `＋` também alterna o painel.
- Novos dashboards começam com pin. Nomes vazios ou repetidos na mesma pasta não são aceitos.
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
