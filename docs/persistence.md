# Persistência privada · fase 3

O terminal continua gravando o workspace no navegador. Apenas a aparência global participa do piloto remoto. A ativação é individual por conta, projeto e origem do navegador em **Settings → Profile → Appearance sync**. Habilite em cada navegador que desejar vincular. O tema por dashboard continua local.

## Antes de ativar

- Salve os rascunhos do Builder e baixe uma cópia em **Profile → Local backup**. O JSON pode incluir informações pessoais e código privado em texto aberto. Guarde-o em local protegido.
- A cópia inclui os dados locais suportados, como workspace, scripts, recuperações de Save, biblioteca e preferências dos painéis. Não exporta as sessões de autenticação, o estado das abas, as chaves legadas sem proprietário ou a fila de sincronização.
- Para mudar de domínio, mantenha a origem antiga disponível. Restaure a cópia em um navegador novo com a mesma conta e o mesmo projeto, antes de habilitar a sincronização. Feche outras abas, confira o resumo, confirme e recarregue. Não abra arquivos de terceiros. O limite é 24 MiB por arquivo e vale também o espaço disponível no navegador.
- A restauração só preenche chaves ausentes, com uma exceção para a primeira navegação em um workspace comprovadamente inicial. Não publica scripts e não substitui chaves já usadas. Em falha a rotina tenta desfazer apenas as gravações desta importação. Preferências gravadas fora do bloqueio do workspace por outras abas ainda podem mudar durante a operação.

## Como a sincronização funciona

O cliente usa POST em `/api/access` com sessão autenticada. O servidor usa a identidade verificada da sessão. O campo `accountId` serve para recusar uma operação atrasada de outra identidade. O papel da API pode executar `persistence.sync(jsonb)` e não lê nem escreve a tabela diretamente. Uma mudança em um documento não dá acesso a outros usuários ou ao Team.

- `syncPull` recebe geração e cursor opcionais e retorna até oito documentos modificados por página, inclusive exclusões. Sem geração válida, o servidor recomeça pelo estado atual. A leitura não depende da retenção do histórico de eventos.
- `syncWrite` recebe uma chave, uma revisão esperada (inicialmente zero), geração, UUID do comando e um objeto JSON. O valor nulo representa uma exclusão e preserva a revisão. Cada gravação bem-sucedida avança o cursor da conta. Um reenvio idêntico usa o recibo existente. Não troque o UUID após uma resposta perdida.
- A fila local guarda a operação em trânsito e a edição mais recente. Uma alteração concorrente preserva as duas versões até escolha explícita. A comparação volta a acontecer dentro do bloqueio do workspace antes de aplicar um download. Um erro de armazenamento interrompe a sincronização e o aplicativo deixa de confirmar gravações que ficaram só em memória.
- O piloto agrupa edições por 1,2 s. Entre abas da mesma origem o Web Locks coordena o envio. Há consulta periódica em primeiro plano a cada minuto, retomada ao recuperar conectividade e espera progressiva após falhas. Pausar não apaga as cópias. A sessão de acesso ainda precisa estar válida e a aplicação pode bloquear o terminal se não conseguir revalidá-la.
- Cada valor admite 64 KiB na representação JSONB em texto. Há limites de 1.024 chaves e 8 MiB por conta, incluindo exclusões, com cobrança mínima de quatro bytes por chave. A escrita tem limite de 120 novos comandos bem-sucedidos por minuto por conta. O servidor pode responder 409, 413 ou 429. Os recibos expiram em 30 dias. A manutenção privada `ops.prune_sync` não foi agendada nesta fase.

## Validação e implantação

1. Aplique a migração `20261223070058_persistence_core.sql` depois das seis de acesso. Verifique `supabase/tests/readiness.sql` no destino antes de implantar o cliente. A revisão anterior do terminal ignora a nova estrutura.
2. Em homologação use `supabase/tests/persistence.sql` como proprietário das migrações. Os usuários temporários, documentos, testes de permissão e cotas são revertidos na mesma transação.
3. Somente no PostgreSQL local descartável e vazio com nome iniciado em `eagle_test`, use `node supabase/tests/persistence-concurrency.mjs` para disputar revisões e reenvios entre conexões reais.
4. Execute `npm test` e `npm run build` com configuração de homologação. Confira em dois navegadores autenticados a ativação, a edição, a pausa e a escolha em caso de conflito. Teste o backup em uma origem limpa antes da mudança de domínio.

## Próximos adaptadores

Acrescente uma chave estável, validação por tipo e uma projeção explícita para cada recurso. Preserve o contrato de propriedade e de revisão. Não envie um workspace completo, credenciais, séries de mercado nem rascunhos privados à Biblioteca. Para volumes maiores, separe o cache por registro em armazenamento transacional antes de sincronizar Journal, gráficos e scripts. Hoje o cache da fila usa uma chave de localStorage, cuja cota é compartilhada com o workspace e pode ser menor que a cota do servidor.
