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
- Home e Markets dividem igualmente a linha abaixo de Search. Seus bookmarks controlam a presença na barra, logo após o `＋`.
- Folders tem um `＋` para criar pastas. A seção Dashboard permite criar dashboards dentro da pasta selecionada.
- Uma pasta fica ativa por vez. Selecionar outra substitui a pasta e seus dashboards na barra; a página muda imediatamente para o primeiro dashboard com bookmark, ou para a pasta quando nenhum estiver marcado.
- O dropdown mostra todos os dashboards da pasta, inclusive os que não têm bookmark. Um dashboard sem bookmark pode ser aberto pelo dropdown.
- Alterar bookmarks atualiza a barra imediatamente, preservando o dropdown, sua posição de rolagem e a página em uso. Desafixar a página atual não a fecha.
- Clicar fora, pressionar Escape ou clicar em `×` fecha o dropdown. Escape em um formulário cancela primeiro a criação. O botão `＋` também alterna o painel.
- Novos dashboards começam com bookmark. Nomes vazios ou repetidos na mesma pasta não são aceitos.
- Pastas, dashboards, bookmarks e a página ativa são salvos em `localStorage`, neste navegador e neste endereço. Não há sincronização com a conta original do Eagle.

## Escopo desta etapa

Home, Markets e dashboards possuem uma área de conteúdo vazia, pronta para as próximas etapas. Esta versão não implementa gráficos, dados financeiros, autenticação ou os demais módulos do Eagle original.

## Estrutura

- `src/workspace.ts`: modelo, navegação, bookmarks e validação dos dados salvos.
- `src/App.tsx`: barra, dropdown e formulários.
- `src/styles.css`: visual e adaptação a telas menores.
- `src/workspace.test.ts`: cenários de navegação, isolamento de pastas e persistência.
- `public/assets/`: águia, marca e fonte servidas localmente.
- `docs/requirements.md`: requisitos acordados para esta etapa.

## Referência visual

Conferida diretamente na sessão autenticada de `eagleterminal.com` em 27/11/2026. A barra original mede 42 px; o dropdown da watchlist mede 420 px. Esta versão usa 320 px.

As imagens da águia e da marca são os assets originais observados na página. O texto EAGLE permanece prateado; os destaques usam `--gold: #e0b669`, um tom representativo extraído dos pixels dourados da águia, que contém diversas tonalidades. A barra usa Roboto Condensed e o dropdown usa Arial, como a referência. Nenhum token, cookie, dado de conta ou código de API do Eagle original foi incorporado.
