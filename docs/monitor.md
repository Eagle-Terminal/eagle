# Monitor de APIs do Eagle

Abra **Settings → Users → API Monitor** ou acesse `/admin/monitor` com uma conta ativa de administrador ou proprietário. O Monitor acompanha o tráfego que o Eagle já recebe. Abrir a tela e clicar em **Atualizar** consulta o registro do ambiente sem disparar buscas na Alpaca ou em outros provedores.

## O que a tela confirma

Cada linha corresponde a uma fonte ou serviço. A coluna **Status** informa o resultado da última observação da API. Cada etiqueta mostra o último resultado recebido pelo código do painel. Por exemplo, a Alpaca pode responder e a Watchlist receber só parte das linhas. Nesse caso os indicadores podem divergir.

- Clique na linha para ver todos os painéis, a origem do sinal, o horário e, quando disponíveis, o código HTTP e a duração da rota. **+N** resume a situação mais grave entre os vínculos ocultos.
- Busque pelo nome da API, pelo tipo de dado ou pelo nome do painel. Os filtros de estado e a ordenação atuam sobre a fonte.
- Os horários são UTC. **Último sinal** indica quando houve uma observação. O horário do dado, quando conhecido, aparece na linha expandida. Um pedido histórico antigo não conta como atraso do mercado atual.
- **Operacional** indica uma resposta utilizável ou uma entrega observada. **Parcial** indica cobertura incompleta, conteúdo insuficiente ou uma resposta atendida apenas pelo cache sem confirmação da origem. **Atrasada** indica atraso detectado ou uso de uma cópia antiga. **Falha** indica erro identificado. **A verificar** indica falta de evidência recente ou que a rota não permite atribuir o problema ao provedor.
- A confirmação do painel indica que os dados chegaram ao componente ou ao fluxo que o abastece. Não verifica pixels, a exatidão financeira dos números nem todos os ativos. Os sinais são agregados por tipo de painel no ambiente, sem identificação da pessoa, do dashboard ou do ativo. Uma falha local em uma aba pode ser sucedida por um sucesso em outra.
- O catálogo em [catalog.ts](../src/monitor/catalog.ts) mapeia as ligações suportadas. Ele não ativa provedores nem preenche painéis que ainda não têm integração. Watchlist, Screener e Builder dependem das colunas, fórmulas e fontes solicitadas. Campos manuais e listas sem demanda real não comprovam entrega.

## Ativação por ambiente

1. Use o [controle de acesso do Eagle](eagle-access.md) e aplique, em ordem, as migrações do projeto, incluindo [a do Monitor](../supabase/migrations/20261224235944_eagle_monitor.sql). Confira [readiness.sql](../supabase/tests/readiness.sql). Os testes de [access.sql](../supabase/tests/access.sql) usam uma base isolada vazia.
2. Configure `EAGLE_MONITOR_ENABLED=1` apenas no servidor que atende o site. Não use prefixo `VITE_`. A opção fica desligada por padrão. O modo local sem autenticação e a prévia exclusiva de acesso não habilitam o Monitor.
3. O coletor anota a origem dos campos que substitui a cada coleta. Uma consulta ao cache confirma a entrega pelo painel e fica **Parcial** na fonte. A resposta direta do coletor prevalece sobre a cópia salva no mesmo pedido, inclusive quando houve falha. Depois de 24 horas, a cópia identificada fica **Atrasada**. Para posições vendidas também se verifica se a data de referência passou de 45 dias.
4. Em arquivos antigos sem marca de origem, campos exclusivos permitem reconhecer FMP e Massive. A entrega fica **Parcial** quando falta a data da coleta. Um demonstrativo sem marca de origem nunca confirma SEC EDGAR. Os painéis registram o conjunto recebido, sem afirmar que cada campo entrou no cálculo de uma métrica específica.
5. Para homologar somente `/api/metric-inputs`, defina `EAGLE_STAGING_INPUTS_URL` e `EAGLE_STAGING_INPUTS_TOKEN` no servidor da prévia com `EAGLE_ACCESS_ENV=staging`. Com apenas uma das duas variáveis a rota falha sem encaminhar a credencial regular. As outras rotas mantêm seus serviços. O coletor com `EAGLE_METRIC_INPUTS_ONLY=1` exige um `EAGLE_METRICS_ACCESS_TOKEN` exclusivo, não precisa de credenciais do histórico e coleta sob demanda. `EAGLE_METRICS_DAILY_LIMIT` limita a quantidade de coletas por dia UTC (1 a 15) por diretório de dados. Se o disco for temporário, recriar a instância também reinicia o contador.
6. Abra a tela em uma aba autenticada. Em outra, abra um painel que consuma a fonte. Confira o sinal da rota e, após até um ciclo de envio e um de leitura em condições normais, a etiqueta do painel. Uma conta comum deve receber 403 ao ler `GET /api/monitor`. Sem sessão a resposta é 401.
7. Para pausar a coleta, remova a variável do servidor ou desative-a. As observações anteriores ficam na base. O Monitor não armazena chaves das APIs.

## Funcionamento e limites

- A página consulta `GET /api/monitor` a cada 15 segundos enquanto está visível. Se a leitura falhar, ela retira os indicadores antigos e avisa que o Monitor ficou indisponível. Uma interrupção total do próprio Eagle ou do Supabase pode impedir a consulta. Não há sonda externa nem alertas fora do site.
- O servidor classifica as respostas de mercado depois de enviá-las. Reduz gravações idênticas por 15 segundos por instância. A latência inclui o processamento da rota e pode incluir espera na fila. O HTTP normalmente corresponde ao que a rota devolveu. Quando o coletor expõe um código específico, ele tem prioridade.
- Cada navegador com sessão ativa envia lotes em `POST /api/monitor` a cada 30 segundos quando há novidades. Envia apenas fonte, painel e estado. Mantém a pior ocorrência por vínculo no lote. Uma aba fechada antes do envio pode perder a última observação. Dados enviados por clientes são indicativos, não autorizam operações nem alteram o registro da fonte.
- O registro em `ops.monitor_signals` mantém uma linha por origem e vínculo, com a última observação e os horários do último sucesso e da última falha. As funções IAM conferem a sessão. Apenas usuários ativos enviam sinais e só administradores e proprietários ativos podem ler o conjunto. Não há histórico individual nem cálculo de disponibilidade mensal.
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
