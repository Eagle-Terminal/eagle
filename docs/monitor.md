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

1. Use o [controle de acesso do Eagle](eagle-access.md) e aplique, em ordem, as migrações do projeto, incluindo [a do Monitor](../supabase/migrations/20261224220000_eagle_monitor.sql). Confira [readiness.sql](../supabase/tests/readiness.sql). Os testes de [access.sql](../supabase/tests/access.sql) usam uma base isolada vazia.
2. Configure `EAGLE_MONITOR_ENABLED=1` apenas no servidor que atende o site. Não use prefixo `VITE_`. A opção fica desligada por padrão. O modo local sem autenticação e a prévia exclusiva de acesso não habilitam o Monitor.
3. Para distinguir FMP, Massive e SEC EDGAR em uma mesma resposta, o serviço de métricas também precisa da versão com o registro da origem dos campos. A partir da próxima coleta normal ele inclui as informações de origem. Arquivos anteriores sem identificação não comprovam que a SEC respondeu. Não há migração de dados de mercado nem coleta retroativa.
4. Abra a tela em uma aba autenticada. Em outra, abra um painel que consuma a fonte. Confira o sinal da rota e, após até um ciclo de envio e um de leitura em condições normais, a etiqueta do painel. Uma conta comum deve receber 403 ao ler `GET /api/monitor`. Sem sessão a resposta é 401.
5. Para pausar a coleta, remova a variável do servidor ou desative-a. As observações anteriores ficam na base. O Monitor não armazena chaves das APIs.

## Funcionamento e limites

- A página consulta `GET /api/monitor` a cada 15 segundos enquanto está visível. Se a leitura falhar, ela retira os indicadores antigos e avisa que o Monitor ficou indisponível. Uma interrupção total do próprio Eagle ou do Supabase pode impedir a consulta. Não há sonda externa nem alertas fora do site.
- O servidor classifica as respostas de mercado depois de enviá-las. Reduz gravações idênticas por 15 segundos por instância. A latência inclui o processamento da rota e pode incluir espera na fila. O HTTP normalmente corresponde ao que a rota devolveu. Quando o coletor expõe um código específico, ele tem prioridade.
- Cada navegador com sessão ativa envia lotes em `POST /api/monitor` a cada 30 segundos quando há novidades. Envia apenas fonte, painel e estado. Mantém a pior ocorrência por vínculo no lote. Uma aba fechada antes do envio pode perder a última observação. Dados enviados por clientes são indicativos, não autorizam operações nem alteram o registro da fonte.
- O registro em `ops.monitor_signals` mantém uma linha por origem e vínculo, com a última observação e os horários do último sucesso e da última falha. As funções IAM conferem a sessão. Apenas usuários ativos enviam sinais e só administradores e proprietários ativos podem ler o conjunto. Não há histórico individual nem cálculo de disponibilidade mensal.
- Os prazos para voltar a **A verificar** ficam em [status.ts](../src/monitor/status.ts). São independentes dos limites de idade dos dados em [monitorClassify.mjs](../server/monitorClassify.mjs). No intraday, o limite atual é de 21 minutos para ações e 5 para cripto. Para COT e AAII são 21 dias, para sentimento e fechamento 7 dias e para posições vendidas 45 dias. São critérios de monitoramento do Eagle, sujeitos a ajuste.
- Os sinais de mercado distinguem ações e cripto por ativo na resposta. COT precisa do relatório solicitado para confirmar o painel. As notícias separam Fed, BCE e empresas. Na agenda econômica, a resposta da BEA não confirma uma entrega da FMP.
