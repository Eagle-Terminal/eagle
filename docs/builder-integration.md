# Builder e execução dos painéis

## Code e Visual

O formato executável de um painel é o JSX do Eagle. A interface do Builder, a
prévia da biblioteca e o dashboard usam `ProgramFrame` e o mesmo worker QuickJS.
O código do autor não é avaliado no contexto JavaScript da página.

Um perfil novo abre com um editor em branco. Cada tipo oferece seu próprio
espaço de prévia. O guia do SDK descreve as funções disponíveis. Salvar ou
publicar exige código válido. Os projetos, as abas e as instalações anteriores
permanecem no navegador. A atualização não cria conteúdo nem apaga arquivos
do usuário.

A edição Visual fica reservada para uma etapa futura. Ela preserva a fonte
do autor. Uma composição visual futura deve gerar o mesmo formato aceito
pela validação, pela prévia, pelo Save e pelo Publish.

## Save e uso no Eagle

Save mantém o script privado neste navegador. O Builder usa o mesmo
`eagle.builder.v1` da versão anterior. A gravação do projeto e das
referências do workspace passa pelo mesmo bloqueio. Uma alteração conflitante
em outra aba interrompe o salvamento. Abas sem edição local recebem a versão
mais recente ao reabrir o Builder. A publicação continua separada.

| Tipo | Onde encontrar | Comportamento |
| --- | --- | --- |
| Panel | Add Apps, na categoria escolhida | O mesmo ID atualiza as instâncias existentes. Remover de Add Apps preserva My Scripts. Salvar novamente reinstala o painel. |
| Indicator | Gráfico → Indicators → Saved indicators | O gráfico guarda o ID do projeto e as configurações por instância. Favoritos, padrões e templates acompanham o projeto. |
| Metric | Screener e colunas da watchlist → Saved metrics | A fórmula e suas dependências ficam disponíveis no dashboard ativo. Mudanças atualizam também os dashboards já vinculados. |

- O Builder valida JSX editado em um worker descartável antes de instalar o
  painel. Essa validação usa séries vazias e os scripts precisam lidar com
  a ausência de cotações. Um painel antigo salvo como texto só passa a executar após um Save
  validado. Renomear ou trocar a categoria preserva esse estado.
- Quando a validação de uma edição falha, o projeto instalado permanece
  intacto. O Builder tenta manter um rascunho local separado até o próximo
  salvamento, descarte ou exclusão. Sem espaço no navegador, copie o código.
- O Save verifica a declaração e os parâmetros Pine. O gráfico executa o
  indicador com os dados do ativo carregado e os intervalos disponíveis ou
  derivados desse histórico. Consultas sem dados mostram erro. Cada série
  aceita até 50 mil barras e cada execução tem limite de cinco segundos.
- O Screener rejeita nomes em conflito, referências desconhecidas e ciclos.
  Renomear uma métrica atualiza fórmulas, colunas e filtros vinculados.
  Remova as referências antes de excluir uma métrica em uso.
  O limite de 20 níveis considera também as fórmulas que usam a métrica
  editada. Campos homônimos em outros dashboards mantêm seus vínculos.
- No gráfico, uma vela em formação usa a cobertura da sessão recebida
  pelo Eagle. Um sinal com `barstate.isconfirmed` aguarda o fechamento.
  A prévia usa o calendário e a cobertura disponíveis no gráfico oficial.
  A frequência das atualizações depende do serviço de histórico existente.

## Biblioteca Pública

Nesta etapa, a Biblioteca funciona em um único perfil local, na mesma
origem do navegador. As publicações e as ações do usuário ficam em
`eagle.library.v1`. Um perfil novo começa com uma biblioteca vazia.
Uma instalação antiga cuja publicação já não existe pode ser removida em
**Installed**. A remoção preserva os scripts privados.

1. Use **Save** para guardar um projeto privado em **My scripts** e na
   **Public Library → Saved**. A lista **Explore** também mostra os salvos
   sem publicação. Para compartilhar o código atual, use **Publish**.
   O primeiro clique cria uma publicação de código aberto com o nome e a
   categoria do projeto. Atualizações preservam o acesso e os metadados
   da publicação existente.
2. Em **My publications**, use **Edit original** para atualizar a mesma
   publicação, inclusive em modo protegido. O Builder preserva a edição em
   andamento, depois prioriza o original privado. Na ausência dos dois,
   recupera a versão publicada mais recente. **Open in Builder** cria
   uma cópia independente dos itens de código aberto, com um novo ID.
   Instalar usa a versão publicada e não cria uma entrada em My Scripts.
3. Use **Add to Apps**, **Add indicator** ou **Add to Screener**. O nome
   local recebe um sufixo em caso de conflito. Para usar a mesma métrica
   em outro dashboard, abra a Biblioteca a partir dele e repita a ação.
   Uma métrica publicada deve usar campos nativos. Incorpore as fórmulas
   de dependências privadas antes de publicar.
4. No script original, use **Publish** para enviar uma nova revisão.
   A versão inicial é 1.0.0. Cada atualização incrementa o último número.
   **Update** aplica a revisão nas instalações vinculadas e preserva nomes,
   categorias e IDs. A remoção de uma métrica exige retirar referências em uso.

Excluir um script privado preserva as versões publicadas. Comentários,
favoritos, autores seguidos e instalações persistem após recarregar a página.
O histórico guarda uma única cópia de cada miniatura idêntica por publicação.
Imagens diferentes continuam sujeitas à cota do navegador. Uma falha de gravação do
workspace reverte o registro de instalação. O navegador mantém a fonte local
para executar a prévia e o dashboard. **Protected source** oculta o código
e bloqueia a cópia na interface, mas não garante sigilo no cliente.

### Próxima integração com Supabase e PostgreSQL

- `src/builder/library/libraryStore.ts` define os tipos de leitura e os
  comandos do repositório. `useLibrary.ts` conecta o adaptador local
  `localLibrary.ts` ao AppStudio. `src/dashboard/libraryInstall.ts` aplica
  uma instalação ao workspace. O adaptador remoto deverá usar a sessão
  autenticada como identidade e separar os dados por usuário.
- A proposta histórica `docs/20261220000100_public_library.sql` permanece fora das migrações. Não aplicar ao Eagle novo. Foi
  substituída por `supabase/migrations/20261222112408_public_library.sql`,
  que exige sessão válida e conta ativa para o catálogo. A função
  `library_publish` grava metadados e código na mesma transação e recebe
  a revisão esperada, zero para publicação inicial. A revisão 1 corresponde
  à versão 1.0.0. `library_my_projects` devolve somente os vínculos do
  autor. `library_counts` agrega instalações e favoritos sem expor as listas.
- Antes do uso online, implementar o adaptador autenticado, buscar o perfil
  público do autor, validar os conteúdos no serviço e configurar o Storage
  para miniaturas no caminho `<user_uuid>/<image_id>.webp` ou JPEG/PNG.
  Sincronizar por ID e revisão, incluindo as instalações do usuário e os
  vínculos do workspace. Solicitar uma publicação explícita para cada
  conteúdo local que o autor quiser disponibilizar online.
- A leitura de `library_sources` é limitada por políticas de linha ao
  próprio autor ou a versões abertas. O caminho remoto de execução de
  versões protegidas precisa de um serviço isolado que devolva apenas os
  resultados. O adaptador local atual envia código aos workers do navegador
  e não deve ser usado para distribuir fontes protegidas entre usuários.

## Dados e vínculos

- A prévia usa o ativo do dashboard ou a seleção explícita do usuário.
  O painel e o indicador consultam o histórico do gráfico oficial nos
  períodos disponíveis. Sem ativo ou histórico, a interface orienta a
  seleção ou informa a indisponibilidade. Um painel independente de preços
  pode executar com séries vazias.
- Dentro de `Panel`, chamadas de `eagle.history` e `eagle.get` para símbolos
  explícitos podem carregar históricos mesmo sem ativo selecionado. Uma
  lista fixa pode usar `//@controls none`. O Builder registra as consultas
  executadas, inclusive em laços. Uma série pode começar vazia. Trate
  `[]` e `null` a cada renderização e alinhe retornos pela data comum.
  Quando o lote chega, o painel é recalculado com o mesmo `state`.
- O Eagle usa o catálogo, o calendário e o cache do gráfico oficial.
  Séries adicionais usam barras fechadas, com atualização conforme a
  validade do cache. Consultas de `security` e `securityLowerTF` são
  alinhadas às barras do gráfico. O limite é de 128 pares de ativo e
  período, com até 5.000 barras por série e até 120.000 barras pedidas
  pelo painel. A maior janela de cada série conta uma vez. A seleção de
  barras de origem para agrupar períodos usa até 12.500 por série e
  120.000 no total. O tamanho real das páginas do serviço pode ser maior.
  As cargas de históricos suplementares e as páginas de cotações dividem
  três vagas por aba. O gráfico nativo tem prioridade no serviço.
- Uma lista explícita de símbolos em `eagle.scan` ou `eagle.query` segue
  o intervalo do painel, como `eagle.get`. Ler `bars` no código não muda
  esse intervalo. Use `eagle.quotes` para pedir o fechamento diário
  mesmo em um painel intradiário. Os universos nomeados do painel local
  usam a consulta diária. Para as listas que precisam de históricos
  individuais, valem os limites de séries e barras acima.
- Para rankings diários, `eagle.quotes` recebe até 5.000 ativos e 32
  campos de mercado, com um orçamento de 120.000 pares de ativo e campo.
  O limite de cada página de resultados é de 500 linhas. Solicitar o preço
  de todos e dois indicadores para um deles consome 5.002 valores. O
  cliente agrupa as colunas de cada ativo em lotes de até 100 símbolos.
  Uma resposta válida pode servir a outro painel que pede menos colunas.
  A Watchlist, o Screener e a prévia de métricas compartilham a fila e o
  cache dessas projeções para campos diários compatíveis. Se a página
  ainda estiver na fila, os consumidores podem juntar as colunas de cada
  ativo. Depois do envio, pedem apenas as colunas que faltam. A união de
  valores exige a mesma sessão e revisão. O gráfico e os painéis que
  precisam de barras continuam com acesso ao histórico.
  Ajustes do histórico diário invalidam os valores da revisão anterior.
- As médias simples aceitam períodos inteiros de 1 a 750. Por exemplo,
  `MA9`, `SMA9` e `sma9` usam a mesma coluna no lote. Em uma tabela com
  preço e campos financeiros, o perfil continua separado. Uma empresa
  sem dados financeiros pode ter preço válido e EPS ausente. As métricas
  que dependem do fechamento, como capitalização calculada a partir da
  quantidade de ações, aguardam um preço válido. O valor informado
  diretamente pela fonte tem precedência.
- Uma série incompleta pode continuar visível no gráfico e nos estudos.
  Seu último preço não deve entrar como fechamento atual na classificação.
  Ao expirar uma página durante a leitura, o cliente tenta renová-la uma
  vez, preservando as linhas válidas. Se continuar vencida, a cobertura
  fica parcial até a próxima tentativa.
- Os cálculos diários usam sessões encerradas. O RSI14 e a EMA20 das
  cotações usam até 750 barras. Métricas do catálogo como a distância
  para a EMA200 usam até 1.600. Uma consulta extensa com cache vazio
  pode aguardar várias janelas de cota do serviço. Use a cobertura da
  resposta para distinguir ativos ausentes de ativos que não passaram
  pelo filtro. Uma série sem o último fechamento fica fora das cotações
  atuais. O cliente preserva o prazo das linhas válidas e repete apenas
  os símbolos pendentes no prazo de recuperação informado pelo serviço.
  A lista filtrada usa os resultados disponíveis no
  dashboard e pode ficar incompleta enquanto as regras são avaliadas.
- `change` no SDK é a variação em unidades de preço. Para a variação
  percentual da Watchlist, peça `changePct` ou `PCT_D`. Os cálculos
  explícitos em Pine continuam com a semântica da linguagem.
- O código do painel não recebe URLs nem credenciais. O histórico é
  solicitado pelo Eagle apenas para ativos e períodos do catálogo.
  CSV continua isolado. Se faltar uma série, as demais permanecem
  disponíveis e a interface informa as limitações. `eagle.universe()`
  reflete o conjunto carregado. O universo semanal usa as séries
  disponíveis. Um campo no Registry descreve uma capacidade, sem
  garantir cobertura para cada ativo. O SDK não escolhe outro ticker.
- A prévia de métricas usa a watchlist do dashboard ou o ativo escolhido,
  o histórico e o catálogo de campos do Eagle. A consulta de fundamentos
  depende da fórmula e das suas dependências.
- O grupo de cor compartilha o ticker com o gráfico nativo. O intervalo,
  os filtros e as regras de alerta ficam no escopo dos painéis do SDK.
  Eventos são transitórios. As prévias são isoladas em memória.
- O pool compartilha cálculos entre painéis compatíveis. Se um worker
  compartilhado travar, o painel vizinho reinicia isolado e recupera as
  preferências salvas. Eventos pendentes e estado temporário são descartados.

## Ensaio local com 5.000 ativos

Use o Node 24 e execute cada cenário em seu próprio processo. O ensaio
estende o catálogo apenas na memória do processo de teste, simula a fonte
de barras e usa a paginação e os limites normais do serviço. Não requer
chaves de API. Mede uma sessão encerrada, sem latência de rede real.

```sh
node --import ./test/register-tsx.mjs test/builderScale.mjs
node --import ./test/register-tsx.mjs test/builderScale.mjs --full
```

O primeiro cenário pede preço para todos e SMA200 e RSI14 para um ativo.
O segundo pede preço, SMA50, SMA200 e RSI14 para todos com um gráfico
aberto em paralelo. Ambos conferem dois consumidores, o filtro e a
ordenação, os acertos de cache e as páginas da fonte. O cenário completo
pode levar mais de dois minutos devido à cota compartilhada.

## Retorno à versão anterior

O formato v4 de `eagle.workspace.v1` mantém os estudos do Builder nas
configurações do gráfico e dos templates, com a posição de cada estudo.
Painéis JSX acima de 10 mil caracteres guardam a fonte em `builderSource`.
Esses campos opcionais permitem que a versão anterior leia o restante do
workspace. O Builder restaura e valida os campos ao carregar a versão nova.

1. Faça uma cópia privada das chaves `eagle.workspace.v1`, `eagle.builder.v1`
   e `eagle.library.v1` na mesma origem. Preserve separadamente eventuais
   rascunhos que estejam apenas nas abas do editor.
2. Para um workspace anterior à estabilização, abra a versão corrigida e
   salve uma alteração no dashboard antes de reverter. A leitura sozinha
   preserva o registro original. Verifique a gravação e teste a cópia
   com a versão de destino antes da troca.
3. Na versão antiga, mantenha intactos os projetos e gráficos do Builder.
   A versão antiga não executa esses estudos e pode descartar campos que
   desconhece ao substituir um gráfico, template ou aplicativo.
4. Ao retornar à integração, confira o código, a ordem dos indicadores e
   as versões instaladas. Guarde uma cópia das alterações feitas no intervalo
   antes de restaurar um backup.

## Verificação local com Node 24

| Comando | Cobertura |
| --- | --- |
| `npm run registry:check` | Compara os 1.004 campos gerados com o catálogo nativo. |
| `npm test` | Executa os testes do aplicativo, incluindo abertura vazia, SDK, Biblioteca, workspace e gráfico. |
| `npm run build` | Confere os tipos e gera o pacote de produção. |

Os ensaios com dados artificiais, as sondas e o validador de permissões de
PostgreSQL ficam em um ambiente de laboratório separado. Ao testar uma nova
revisão, use o código e a migração da candidata, mantenha as entradas de
teste em diretório temporário e verifique a instalação com um perfil vazio.
