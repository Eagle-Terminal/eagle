# Monitor de APIs do Eagle

Selecione **API Monitor** logo abaixo de **Users** no menu lateral das configurações ou pelo menu do perfil. O link direto `/admin/monitor` abre a mesma tela. O Monitor aparece à direita da divisória, mantém a navegação do Eagle e fica fora do layout salvo. O acesso exige uma conta ativa de administrador ou proprietário. O Monitor combina respostas do uso normal com verificações agendadas das fontes sem confirmação recente. Abrir a tela e clicar em **Atualizar** consulta o registro do ambiente sem disparar buscas na Alpaca ou em outros provedores.

## O que a tela confirma

Cada linha corresponde a uma fonte ou serviço. A coluna **Status** informa o resultado da última observação da API. Cada etiqueta mostra o último resultado recebido pelo código do painel. Por exemplo, a Alpaca pode responder e a Watchlist receber só parte das linhas. Nesse caso os indicadores podem divergir.

- Clique no nome da fonte ou em **+N** para ver todos os painéis, a origem do sinal, o horário e, quando disponíveis, o código HTTP e a duração da rota. **+N** resume a situação mais grave entre os vínculos ocultos.
- Passe o mouse, use Tab ou toque em uma etiqueta ou no status da API para abrir o cartão de diagnóstico. Esc fecha o cartão. A consulta usa a última atualização do Monitor e não gera chamadas extras.
- Busque pelo nome da API, pelo tipo de dado ou pelo nome do painel. Os filtros de estado e a ordenação atuam sobre a fonte.
- Os horários são UTC. **Último sinal** indica quando houve uma observação. O horário do dado, quando conhecido, aparece na linha expandida. Um pedido histórico antigo não conta como atraso do mercado atual.
- Quando há uma confirmação recente, a linha expandida distingue **Uso do Eagle** de **Verificação automática**. O cache e as entregas dos painéis não adiam as verificações. Se nenhum dos dois caminhos tiver confirmado a origem recentemente, a linha usa a última observação da rota, sujeita aos prazos de validade.
- Só uma confirmação da origem pode deixar a API verde. Uma resposta bem-sucedida de origem desconhecida, por si só, fica **A verificar**. Uma verificação vencida durante o pregão não recupera validade com o fechamento. Durante uma pausa confirmada por HTTP 429, o cartão indica a partir de quando é possível tentar novamente.
- Em ações e cripto, uma resposta ao vivo com falha de atualização e barras anteriores indica defasagem. Um lote que combina ativos atualizados e falhas indica cobertura parcial. Se uma verificação direta positiva for anterior a uma rota de preços degradada sem origem confirmada, a linha fica parcial e o cartão distingue os dois resultados. Uma sessão fechada sem pedido de atualização não implica falha.
- **Operacional** indica uma resposta utilizável ou uma entrega observada. **Parcial** indica cobertura incompleta, conteúdo insuficiente ou uma resposta atendida apenas pelo cache sem confirmação da origem. **Atrasada** indica atraso detectado ou uso de uma cópia antiga. **Falha** indica erro identificado. **A verificar** indica falta de evidência recente ou que a rota não permite atribuir o problema ao provedor.
- A confirmação do painel indica que os dados chegaram ao componente ou ao fluxo que o abastece. Não verifica pixels, a exatidão financeira dos números nem todos os ativos. Os sinais são agregados por tipo de painel no ambiente, sem identificação da pessoa, do dashboard ou do ativo. Uma falha local em uma aba pode ser sucedida por um sucesso em outra.
- O catálogo em [catalog.ts](../src/monitor/catalog.ts) mapeia as ligações suportadas. Ele não ativa provedores nem preenche painéis que ainda não têm integração. Watchlist, Screener e Builder dependem das colunas, fórmulas e fontes solicitadas. Campos manuais e listas sem demanda real não comprovam entrega.

### Cores dos painéis

Verde indica entrega confirmada, amarelo indica entrega parcial, laranja indica dados desatualizados e vermelho indica falha. Cinza vazado indica ausência de registro no Monitor. Cinza preenchido indica que existe um sinal sem confirmação atual. Quando o sinal vence, o cartão mostra o prazo de validade e o estado anterior. No Chart de ações e criptomoedas, por exemplo, a confirmação vence após 10 minutos sem novo sinal. Um gráfico pode continuar visível depois disso.

Azul indica atraso previsto durante o mercado aberto, com medição dentro da tolerância da fonte. Se o atraso observado ultrapassar o previsto mais a tolerância, o painel fica laranja. Uma entrega parcial ou uma falha nunca fica azul. Os filtros continuam contando apenas as APIs.

Os vínculos de preços da Watchlist, Screener, Bubble Chart, Heat Map, Performance Chart, Grotection, My Indexes, Position Size e Builder valem 18 minutos. A janela acomoda a atualização de séries diárias a cada 15 minutos, o envio e uma nova tentativa. Manter a aba aberta não renova a entrega por si só.

A interface só exibe origem da entrega, integridade e comparação de atrasos quando há evidência específica do painel. O horário da entrega é estimado pelo relógio do servidor descontando o tempo na fila do navegador. Ainda pode incluir tempo de rede e de autenticação. O tempo de resposta da API, o início da vela e o uso de cache pela rota não comprovam o atraso ou a origem dos dados que chegaram ao painel.

### Calendários e ratings da FMP

A linha reúne resultados, agenda econômica e ratings. Expanda para conferir o estado e a evidência de cada rota. Quando as três têm o mesmo estado, a linha exibe esse estado. Quando divergem, a linha exibe **Parcial**. Assim, resultados disponíveis e duas recusas HTTP 402 aparecem como cobertura parcial. Se todas as rotas falharem, a linha exibe **Falha**. Sem evidências recentes nas três, exibe **A verificar**. Registros antigos que misturavam os três serviços não contam como confirmação individual.

O grupo consome até três consultas por ciclo horário se nenhuma rota tiver confirmação recente. As etiquetas dos painéis continuam independentes. Por exemplo, uma agenda econômica abastecida pela BEA pode funcionar mesmo com a rota equivalente da FMP indisponível.

## Ativação por ambiente

1. Use o [controle de acesso do Eagle](eagle-access.md) e aplique, em ordem, as migrações do projeto, incluindo [a do Monitor](../supabase/migrations/20261224235944_eagle_monitor.sql). Confira [readiness.sql](../supabase/tests/readiness.sql). Os testes de [access.sql](../supabase/tests/access.sql) usam uma base isolada vazia.
2. Configure `EAGLE_MONITOR_ENABLED=1` apenas no servidor que atende o site. Não use prefixo `VITE_`. A opção fica desligada por padrão. O modo local sem autenticação e a prévia exclusiva de acesso não habilitam o Monitor.
3. O coletor anota a origem dos campos que substitui a cada coleta. Uma consulta ao cache confirma a entrega pelo painel e fica **Parcial** na fonte. A resposta direta do coletor prevalece sobre a cópia salva no mesmo pedido, inclusive quando houve falha. Depois de 24 horas, a cópia identificada fica **Atrasada**. Para posições vendidas também se verifica se a data de referência passou de 45 dias.
4. Em arquivos antigos sem marca de origem, campos exclusivos permitem reconhecer FMP e Massive. A entrega fica **Parcial** quando falta a data da coleta. Um demonstrativo sem marca de origem nunca confirma SEC EDGAR. Os painéis registram o conjunto recebido, sem afirmar que cada campo entrou no cálculo de uma métrica específica.
5. Para homologar somente `/api/metric-inputs`, defina `EAGLE_STAGING_INPUTS_URL` e `EAGLE_STAGING_INPUTS_TOKEN` no servidor da prévia com `EAGLE_ACCESS_ENV=staging`. Com apenas uma das duas variáveis a rota falha sem encaminhar a credencial regular. As outras rotas mantêm seus serviços. O coletor com `EAGLE_METRIC_INPUTS_ONLY=1` exige um `EAGLE_METRICS_ACCESS_TOKEN` exclusivo, não precisa de credenciais do histórico e coleta sob demanda. `EAGLE_METRICS_DAILY_LIMIT` limita a quantidade de coletas por dia UTC (1 a 15) por diretório de dados. Se o disco for temporário, recriar a instância também reinicia o contador.
6. Abra a tela em uma aba autenticada. Em outra, abra um painel que consuma a fonte. Confira o sinal da rota e, após até um ciclo de envio e um de leitura em condições normais, a etiqueta do painel. Uma conta comum deve receber 403 ao ler `GET /api/monitor`. Sem sessão a resposta é 401.
7. Para pausar a coleta, remova a variável do servidor ou desative-a. As observações anteriores ficam na base. O Monitor não armazena chaves das APIs.

## Verificação automática opcional

Depois da migração do Monitor, aplique a [migração híbrida](../supabase/migrations/20261225030500_hybrid_monitor.sql) e em seguida a [separação das rotas da FMP](../supabase/migrations/20261226170000_monitor_fmp_feeds.sql). Aplique ambas antes de atualizar os serviços ou habilitar as verificações agendadas. Verifique [os testes SQL](../supabase/tests/hybrid_monitor.sql) em homologação. O agendador fica desligado por padrão. O site continua usando seu próprio acesso e a variável EAGLE_MONITOR_ENABLED. A rota pública do navegador não aceita pedidos de verificação.

1. O papel `eagle_monitor` nasce sem login. Para ativar o serviço, provisione um login e senha exclusivos nesse papel pelo mecanismo seguro do ambiente. Ele só precisa executar as funções de reserva e conclusão. O login do site `eagle_api` só lê a série pública de sentimento nesse esquema. A função administrativa continua exigindo uma sessão de administrador ou proprietário.
2. Configure `EAGLE_MONITOR_WORKER=1`, `EAGLE_MONITOR_PROJECT` com a referência do projeto e `EAGLE_MONITOR_DATABASE_URL` com a conexão PostgreSQL de `eagle_monitor` nos processos de histórico e métricas. Para o pooler, use o usuário `eagle_monitor.<ref>`. Use o banco postgres sem parâmetros na URL e TLS com validação de certificado. Se necessário, forneça a CA em `EAGLE_MONITOR_CA`. Mantenha essas variáveis fora do cliente.
3. O serviço de histórico usa as credenciais Alpaca e a fila de baixa prioridade. O de métricas usa FMP_API_KEY, MASSIVE_API_KEY e SEC_EDGAR_USER_AGENT. Os dois podem atender fontes públicas. Configure a URL e a chave publicável do Supabase do mesmo projeto em ao menos um processo para verificar Auth. Sem credencial, o processo não tenta aquela fonte.
4. Cada ciclo consulta o banco e aguarda um minuto após a conclusão. Os processos compartilham reservas de dois minutos. Uma resposta real posterior à reserva tem preferência sobre uma verificação em andamento. Há no máximo duas consultas em paralelo por processo. HTTP 429 respeita uma pausa entre 15 minutos e um dia, além do intervalo normal.
5. Cada fonte usa uma amostra de leitura. O teste de Auth consulta a configuração pública. O de persistência verifica a conexão SQL. As entregas reais verificam o caminho dos usuários. Uma falha no próprio banco pode impedir o registro de falhas. A linha de calendários e ratings da FMP usa três verificações independentes com os mesmos parâmetros e critérios de leitura dos painéis. Cada uma pode ser dispensada quando já existe resposta recente da origem. Uma resposta em cache ou da BEA não confirma a FMP.

| Fonte | Intervalo mínimo normal |
| --- | --- |
| Alpaca SIP | 5 min no pregão, 60 min fora |
| Alpaca Crypto, Auth e persistência | 5 min |
| Notícias e DEX | 15 min |
| FearGreedFlow | 30 min |
| Fed, BCE e cada uma das três rotas de pesquisa da FMP | 60 min |
| FMP fundamentos, posições vendidas, SEC e BEA | 6 h |
| COT e AAII | 12 h |
| Catálogo e fechamentos | 24 h, com revisão após a virada do fechamento disponível |

O [agendamento](../src/monitor/schedule.ts) usa o calendário do Eagle. A interface concede três minutos de tolerância por ciclo. Uma série verificada de até 400 leituras públicas do FearGreedFlow pode abastecer o painel por 33 minutos. Se ela não estiver disponível, o servidor tenta a origem e preserva o código de erro mesmo que devolva uma cópia. O navegador ainda pode obter o índice público. Esse sucesso do painel não altera a saúde do servidor.

Para pausar o agendamento, desative EAGLE_MONITOR_WORKER nos dois processos. As consultas normais e o histórico recente de sinais continuam disponíveis.

## Funcionamento e limites

- A página consulta `GET /api/monitor` a cada 15 segundos enquanto está visível. Se a leitura falhar, ela retira os indicadores antigos e avisa que o Monitor ficou indisponível. Uma interrupção total do próprio Eagle ou do Supabase pode impedir a consulta. Não há alertas fora do site.
- O servidor classifica as respostas de mercado depois de enviá-las. Reduz gravações idênticas por 15 segundos por instância. A latência inclui o processamento da rota e pode incluir espera na fila. O HTTP normalmente corresponde ao que a rota devolveu. Quando o coletor expõe um código específico, ele tem prioridade.
- Cada navegador com sessão ativa envia lotes em `POST /api/monitor` a cada 30 segundos quando há novidades. Envia fonte, painel, estado e os tempos na fila do último resultado e da última falha, quando existe. Uma recuperação preserva a falha anterior. O navegador tenta antecipar o envio ao ocultar ou fechar a aba. O fechamento abrupto ainda pode perder eventos.
- Falhas de transporte, 408, 429 e erros 5xx permitem uma repetição na mesma sessão. Um resultado novo substitui a tentativa anterior. Eventos com mais de 90 segundos na fila são descartados. O banco rejeita a troca de um estado mais recente por um evento de horário estimado anterior. Clientes antigos sem idade de fila continuam usando o horário de recebimento.
- Na publicação, aplicar primeiro a [migração de ordenação](../supabase/migrations/20261229173000_monitor_delivery_order.sql), depois o servidor e o cliente. A migração substitui as funções de gravação e leitura mantendo a tabela, os papéis e as assinaturas. Um servidor antigo rejeita os novos campos. Os tempos relativos não concedem permissões e um cliente não pode declarar horário absoluto, código HTTP ou estado de provedor.
- O esquema privado `eagle_checks` mantém a última confirmação direta de cada fonte separada do cache. O registro em `ops.monitor_signals` mantém uma linha por origem e vínculo, com a última observação e os horários do último sucesso e da última falha. As funções IAM conferem a sessão. Apenas usuários ativos enviam sinais e só administradores e proprietários ativos podem ler o conjunto. Não há histórico individual nem cálculo de disponibilidade mensal.
- Os prazos para voltar a **A verificar** ficam em [status.ts](../src/monitor/status.ts). São independentes dos limites de idade dos dados em [monitorClassify.mjs](../server/monitorClassify.mjs). No intraday, o limite atual é de 21 minutos para ações e 5 para cripto. Para COT e AAII são 21 dias, para sentimento e fechamento 7 dias e para posições vendidas 45 dias. São critérios de monitoramento do Eagle, sujeitos a ajuste.
- Os sinais de mercado distinguem ações e cripto por ativo na resposta. COT precisa do relatório solicitado para confirmar o painel. As notícias separam Fed, BCE e empresas. Na agenda econômica, a resposta da BEA não confirma uma entrega da FMP.

## Armazém de dados

Em `/admin/monitor`, abra **Armazém de dados**. A leitura ocorre ao abrir a aba, mudar de página ou acionar **Atualizar**. O Monitor deve estar habilitado com `EAGLE_MONITOR_ENABLED=1`. O servidor confere a sessão e a conta ativa com papel de administrador ou proprietário antes de ler o diagnóstico. A tela não oferece comandos de manutenção.

O navegador usa `GET /api/monitor` com `X-Eagle-Warehouse-Page` a partir de zero. O servidor consulta a origem configurada do histórico em `/stats/warehouse?offset=…`, com credencial de serviço e 50 instrumentos por página. A falha da consulta exibe indisponibilidade. Nenhuma credencial do histórico vai para o navegador.

- **Cobertura** considera a última consolidação por mercado e a janela de validação recente. São 2.017 séries diárias e 198 intradiárias prioritárias. Uma série em dia ainda pode precisar de aprofundamento. A lista indica as bases faltantes e os extremos do diário. O inventário usa leituras indexadas, cede a execução a cada 12 séries e pode ser reutilizado por cinco minutos. Pode haver alterações entre leituras.
- **Capacidade** inclui banco, WAL e SHM. O percentual também considera a ocupação do sistema de arquivos. A contagem por base mede velas ativas planejadas. Outras bases e revisões arquivadas ocupam espaço e ficam fora da contagem. Sem medição válida, a manutenção fica suspensa. O crescimento é estimado a partir das amostras disponíveis.
- **Fila** informa estado, tarefas, recuo, páginas, tentativas e sessões de bolsa e cripto. A duração inclui pausas. O tempo restante é uma estimativa. Horários em UTC. Capacidade, fila, tráfego global e cobertura pertencem ao serviço compartilhado, inclusive quando o Preview usa o mesmo banco.
- **Consultas do serviço** separam bloco inicial, faixa, antecipação, leitura restrita ao SQLite, sessão e cotações. O proxy informa o ambiente. Preview usa `staging`. Os outros grupos são `production`, `local`, `test` e `unknown`. Os contadores começam com o processo. P50, P75, P95 e máximo usam até 512 durações recentes por grupo e finalidade.
- **Interpretação** distingue acerto em memória, consulta compartilhada, resposta desatualizada e falha. A coluna SQLite exige sinal de leitura, resposta completa com barras e zero páginas externas, excluindo acertos em memória e consultas compartilhadas. Os contadores não permitem atribuir uma abertura a um usuário nem calcular créditos. O serviço não vê acertos locais do navegador ou do relay, o momento do desenho ou todos os motivos dos pedidos auxiliares.

Consulte o [guia do armazém](warehouse.md) para limites, operação local e recuperação.
