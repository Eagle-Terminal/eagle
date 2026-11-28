# Etapa 1 — barra e dropdown

## Visual

- Manter a águia e a marca EAGLE da referência.
- Colocar uma seta pequena e cinza apontada para baixo, junto ao último E, com a ponta dentro da linha de base de EAGLE. A águia, a marca e a seta abrem o mesmo dropdown.
- Exibir Alertas e o espaço da foto de perfil no lado direito da barra. Em dashboards criados pelo usuário, exibir ADD APPS à esquerda de Alertas e no centro da área vazia. Nesta etapa, esses controles são visuais.
- Exibir os nomes dos dashboards em maiúsculas na barra.
- Exibir por padrão uma divisória após EAGLE. O menu de cada divisória permite escolher linha ou bolinha e excluí-la. O menu do botão direito da marca recoloca a divisória inicial.
- Manter o estilo do dropdown de watchlists: fundo preto, texto compacto, divisórias finas e cabeçalhos coloridos. Reduzir sua largura.
- Substituir o laranja dos destaques pelo dourado da águia.

## Estrutura do dropdown

1. Campo Search.
2. Folders e `＋` para entrar ou sair do modo de edição. A edição permite criar, renomear com um clique no nome e excluir com `×`.
3. Dashboard e `＋` para criar na pasta selecionada ou sem pasta.
4. Home aparece na lista geral como dashboard fixo.
5. Markets, Research, Calendars e Journal aparecem como pastas fixas.

## Navegação

- Home pode ser aberto e fixado na barra. Home e as quatro pastas fixas são protegidos contra renomeação e exclusão.
- Uma pasta selecionada filtra a lista e só exibe seus dashboards com pin na barra. Um segundo clique ou o botão de sair da pasta volta à lista completa.
- Os pins da pasta e da lista geral são independentes. Excluir uma pasta deixa seus dashboards soltos e preserva os pins da lista geral. Se um nome já existe entre os dashboards soltos, o item transferido recebe um número.
- Search procura por pastas e dashboards.
- Folders usa links de texto com separadores, como Quick Lists, sem ícones de pasta.
- O painel permanece aberto ao selecionar a pasta ou alterar pins.
- Ao abrir um dashboard fora de uma pasta, a barra mostra o dashboard aberto e todos os dashboards fixados na lista geral.
- Atualizações em tempo real, sem recarregar a página nem desmontar o dropdown.
- Clicar em qualquer área fora fecha o dropdown.

## Decisões iniciais de implementação

- Home começa sem pin, assim como os dashboards criados pelo usuário.
- O pin controla a fixação na barra; removê-lo não fecha a página em uso.
- Persistir a configuração no navegador. Autenticação e sincronização ficam para outra etapa.
- Conteúdo interno das páginas e dashboards fica para etapas posteriores.
