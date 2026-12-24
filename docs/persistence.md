# Persistência privada · fases 3 e 4

O terminal continua gravando o workspace no navegador. Em **Settings → Profile**, ative **Appearance sync** para tema global, escala da interface e sons. Ative **Workspace sync** para sincronizar a organização e os estudos do terminal. As duas opções começam desligadas e são independentes por navegador, origem, projeto e conta. Pausar conserva os dados locais e remotos.

## Antes de ativar

- Salve os rascunhos do Builder e baixe uma cópia em **Profile → Local backup**. O JSON pode incluir informações pessoais e código privado em texto aberto. Guarde-o em local protegido.
- A cópia inclui os dados locais suportados, como workspace, scripts, recuperações de Save, biblioteca e preferências dos painéis. Não exporta as sessões de autenticação, o estado das abas, as chaves legadas sem proprietário ou a fila de sincronização.
- Para mudar de domínio, mantenha a origem antiga disponível. Restaure a cópia em um navegador novo com a mesma conta e o mesmo projeto, antes de habilitar a sincronização. Feche outras abas, confira o resumo, confirme e recarregue. Não abra arquivos de terceiros. O limite é 24 MiB por arquivo e vale também o espaço disponível no navegador.
- A restauração só preenche chaves ausentes, com uma exceção para a primeira navegação em um workspace comprovadamente inicial. Não publica scripts e não substitui chaves já usadas. Em falha a rotina tenta desfazer apenas as gravações desta importação. Preferências gravadas fora do bloqueio do workspace por outras abas ainda podem mudar durante a operação.

## Workspace sync

- Entram pastas, dashboards, posições dos painéis nativos, tema por dashboard, barra de ferramentas, favoritos de gráficos, indicadores nativos, desenhos, escalas, modelos, listas, colunas, filtros, índices personalizados, preferências de métricas e definições de alertas. O alerta continua sendo executado pelo terminal aberto.
- Permanecem locais os scripts e as instalações do Builder, as preferências de Add Apps, métricas privadas, Journal, estratégias, posições, notas, históricos das listas e disparos de alertas. Cotações e caches de mercado ficam fora da sincronização. Um painel privado existente no navegador permanece nele. Um navegador novo recebe o layout nativo.
- No primeiro uso, uma cópia inicial sem personalizações recebe o conteúdo da conta. Se ambas as cópias já têm alterações, escolha explicitamente qual manter. Se não existir cópia remota, o navegador cria a primeira. Perder a chave de armazenamento local não solicita uma exclusão remota.
- Depois da primeira sincronização, o cliente compara o último estado confirmado, a versão local e as mudanças remotas. Dashboards e pastas criados independentemente são combinados quando a ordem dos itens existentes foi preservada e os nomes no mesmo grupo continuam únicos.
- Se dois navegadores renomearem o mesmo dashboard, escolha qual edição manter. As demais mudanças compatíveis são combinadas. O Eagle verifica os dois resultados antes de pedir a decisão. Quando há dependências incompatíveis, como excluir um dashboard em um navegador e editar seu gráfico no outro, a escolha já abrange o workspace inteiro. Uma nova revisão ou edição local pode exigir nova confirmação.
- Se uma atualização removeria um item privado dependente, o cliente bloqueia a substituição. Mova o item ou escolha explicitamente repor a versão completa do navegador na conta.
- Antes de aplicar uma mudança recebida, o IndexedDB guarda uma cópia local de recuperação. **Download previous workspace** combina essa cópia com os scripts e as demais preferências atuais. Há um único ponto de recuperação, substituído antes da próxima aplicação remota. Ele não substitui um arquivo de backup externo.
- O navegador requer IndexedDB e Web Locks. A sincronização agrupa edições por 1,5 s, consulta em primeiro plano a cada minuto e pode ser solicitada em **Sync workspace now**. O bloqueio por conta coordena abas. Uma verificação do valor salvo dentro do bloqueio de gravação evita substituir edições feitas durante a consulta. O estado local e o comando em trânsito sobrevivem a falhas de conexão. O histórico de desfazer da aba reinicia após uma substituição.
- O cabeçalho `X-Eagle-Sync: workspace` identifica as ações autenticadas em `/api/access`. A função `persistence.workspace(jsonb)` usa a mesma sessão e o mesmo bloqueio por proprietário do núcleo de persistência. A ação `workspacePull` retorna as últimas versões dos documentos alterados desde a revisão solicitada. A ação `workspaceWrite` aplica um lote atômico, com geração da conta, revisão esperada e recibo idempotente. Exclusões mantêm a chave com valor nulo. O limite do workspace é de 4.096 chaves e 3 MiB por conta, incluindo exclusões e a reserva do protocolo. O teto de 120 gravações bem-sucedidas por minuto é compartilhado com a aparência.

## Appearance sync

O cliente usa POST em `/api/access` com sessão autenticada. O servidor usa a identidade verificada da sessão. O campo `accountId` serve para recusar uma operação atrasada de outra identidade. O papel da API pode executar `persistence.sync(jsonb)` e não lê nem escreve a tabela diretamente. Uma mudança em um documento não dá acesso a outros usuários ou ao Team.

- `syncPull` recebe geração e cursor opcionais e retorna até oito documentos modificados por página, inclusive exclusões. Sem geração válida, o servidor recomeça pelo estado atual. A leitura não depende da retenção do histórico de eventos.
- `syncWrite` recebe uma chave, uma revisão esperada (inicialmente zero), geração, UUID do comando e um objeto JSON. O valor nulo representa uma exclusão e preserva a revisão. Cada gravação bem-sucedida avança o cursor da conta. Um reenvio idêntico usa o recibo existente. Não troque o UUID após uma resposta perdida.
- A fila local guarda a operação em trânsito e a edição mais recente. Uma alteração concorrente preserva as duas versões até escolha explícita. A comparação volta a acontecer dentro do bloqueio do workspace antes de aplicar um download. Um erro de armazenamento interrompe a sincronização e o aplicativo deixa de confirmar gravações que ficaram só em memória.
- O piloto agrupa edições por 1,2 s. Entre abas da mesma origem o Web Locks coordena o envio. Há consulta periódica em primeiro plano a cada minuto, retomada ao recuperar conectividade e espera progressiva após falhas. Pausar não apaga as cópias. A sessão de acesso ainda precisa estar válida e a aplicação pode bloquear o terminal se não conseguir revalidá-la.
- Cada valor admite 64 KiB na representação JSONB em texto. Há limites de 1.024 chaves e 8 MiB por conta, incluindo exclusões, com cobrança mínima de quatro bytes por chave. A escrita tem limite de 120 novos comandos bem-sucedidos por minuto por conta. O servidor pode responder 409, 413 ou 429. Os recibos expiram em 30 dias. A manutenção privada `ops.prune_sync` não foi agendada nesta fase.

## Validação e implantação

1. Depois das seis migrações de acesso, aplique `20261223070058_persistence_core.sql` e `20261223073056_workspace_sync.sql`. Verifique `supabase/tests/readiness.sql` no destino antes de implantar o cliente. A revisão anterior do terminal ignora a nova estrutura.
2. Em homologação execute `supabase/tests/persistence.sql` e `supabase/tests/workspace.sql` como proprietário das migrações. Cada teste reverte usuários temporários, documentos, testes de permissão e cotas na própria transação.
3. Somente no PostgreSQL local descartável e vazio com nome iniciado em `eagle_test`, use `node supabase/tests/persistence-concurrency.mjs` para disputar revisões e reenvios entre conexões reais.
4. Execute `npm test` e `npm run build` com configuração de homologação. Confira em dois navegadores autenticados a ativação, a edição, a pausa e a escolha em caso de conflito. Teste o backup em uma origem limpa antes da mudança de domínio.

## Próximos adaptadores

Acrescente uma chave estável, validação por tipo e uma projeção explícita para cada recurso. Preserve o contrato de propriedade e de revisão. Não envie um workspace completo, credenciais, séries de mercado nem rascunhos privados à Biblioteca. A fila de aparência usa localStorage. A réplica de workspace usa IndexedDB por registro. O espaço disponível no navegador pode ser menor que a cota do servidor.
