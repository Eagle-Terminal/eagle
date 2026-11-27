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
3. Folders e `＋` para criar pastas.
4. Dashboard e `＋` para criar dashboards na pasta selecionada.

## Navegação

- Home e Markets são padrão e sempre estão disponíveis no dropdown. Aparecem na barra quando selecionados ou fixados. A página anterior sem pin sai da barra ao abrir outra página.
- O menu de botão direito em cada página padrão permite fixar ou desafixar, também pela barra superior. Todos os ícones de fixação usam pin.
- Os padrões marcados ficam imediatamente após o `＋`, antes da pasta ativa e dos dashboards.
- Uma pasta ativa por vez. Clicar em uma pasta no dropdown já atualiza a barra e a página ao fundo.
- Um segundo clique na pasta ativa a desseleciona e retira suas abas da barra, preservando todos os dados.
- Folders usa links de texto com separadores, como Quick Lists, sem ícones de pasta.
- O painel permanece aberto ao selecionar a pasta ou alterar pins.
- Todos os dashboards da pasta aparecem no dropdown. Só os que têm pin aparecem na barra.
- Atualizações em tempo real, sem recarregar a página nem desmontar o dropdown.
- Clicar em qualquer área fora fecha o dropdown.

## Decisões iniciais de implementação

- Home e Markets começam com pin; novos dashboards também.
- Ao mudar de pasta, abrir o primeiro dashboard com pin. Se não houver, mostrar a pasta com a área de conteúdo vazia.
- O pin controla a fixação na barra; removê-lo não fecha a página em uso.
- Persistir a configuração no navegador. Autenticação e sincronização ficam para outra etapa.
- Conteúdo interno das páginas e dashboards fica para etapas posteriores.
