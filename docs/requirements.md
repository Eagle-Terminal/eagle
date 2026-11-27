# Etapa 1 — barra e dropdown

## Visual

- Manter a águia e a marca EAGLE da referência.
- Posicionar o `＋` imediatamente após EAGLE, usando o desenho tipográfico do botão Add field to header do gráfico em Markets. O símbolo é um pouco maior que HOME.
- Remover os demais itens e todos os controles do lado direito da barra original.
- Manter o estilo do dropdown de watchlists: fundo preto, texto compacto, divisórias finas e cabeçalhos coloridos. Reduzir sua largura.
- Substituir o laranja dos destaques pelo dourado da águia.

## Estrutura do dropdown

1. Search e botão de fechar.
2. Home e Markets lado a lado, ocupando metade da largura cada, sem ícones visíveis. Fixação pelo menu do botão direito, com ícone de pin.
3. Folders e `＋` para entrar ou sair do modo de edição. A edição permite criar, renomear com um clique no nome e excluir com `×`.
4. Dashboard e `＋` para criar na pasta selecionada ou sem pasta.

## Navegação

- Home e Markets sempre estão disponíveis no dropdown. Ao abrir uma delas fixada, as outras abas fixadas da visão atual permanecem na barra. Ao abrir uma página padrão sem pin ou sem dashboards fixados na visão atual, só a página escolhida aparece.
- O menu de botão direito em cada página padrão permite fixar ou desafixar, também pela barra superior. Todos os ícones de fixação usam pin.
- Home e Markets, quando visíveis, ficam imediatamente após o `＋`, antes dos dashboards.
- Uma pasta selecionada filtra a lista e só exibe seus dashboards com pin na barra. Um segundo clique ou o botão de sair da pasta volta à lista completa.
- Os pins da pasta e da lista geral são independentes. Excluir uma pasta deixa seus dashboards soltos e preserva os pins da lista geral. Se um nome já existe entre os dashboards soltos, o item transferido recebe um número.
- Search procura globalmente por pastas e por dashboards.
- Folders usa links de texto com separadores, como Quick Lists, sem ícones de pasta.
- O painel permanece aberto ao selecionar a pasta ou alterar pins.
- Ao abrir um dashboard fora de uma pasta, a barra mostra o dashboard aberto e todos os dashboards fixados na lista geral. O contorno do botão `＋` aparece ao passar o mouse.
- Atualizações em tempo real, sem recarregar a página nem desmontar o dropdown.
- Clicar em qualquer área fora fecha o dropdown.

## Decisões iniciais de implementação

- Home e Markets começam com pin. Novos dashboards abrem sem pin.
- O pin controla a fixação na barra; removê-lo não fecha a página em uso.
- Persistir a configuração no navegador. Autenticação e sincronização ficam para outra etapa.
- Conteúdo interno das páginas e dashboards fica para etapas posteriores.
