# Acesso ao Eagle · fase 2

Produção usa exclusivamente o projeto `eagle-core` (`fbslneizynkxartimtdw`, São Paulo). Homologação usa `eagle-staging` (`cuprdnyatjwaneeaibye`, São Paulo). Tanto o navegador quanto a API recusam `eagle-core`, `eagle-terminal` e `Lab` como destinos de homologação. Mantenha separados os usuários, bancos, domínios e segredos de cada ambiente. Nunca restaure dados de produção em outro ambiente para testar o login.

## Ambiente

Use Node 24 e `npm ci`. Somente `npm run dev` em modo `development` no próprio computador permite abrir o terminal sem login, se nenhuma variável de acesso estiver configurada. O modo `local` só é válido nessas condições. Não exponha o servidor de desenvolvimento por proxy ou túnel.

Para testar o acesso privado, configure todas as variáveis obrigatórias no processo ou no `.env.local` da raiz do worktree. Em um arquivo já configurado, acrescente `EAGLE_ACCESS_ENV` com o ambiente correto. O processo tem precedência. Os arquivos de ambiente ficam fora do Git. O servidor Node não os carrega automaticamente. Para testar o bundle com esse arquivo, execute `npm run build` e depois `node --env-file=.env.local server/web.mjs`.

| Variável | Destino | Conteúdo |
|---|---|---|
| `EAGLE_ACCESS_ENV` | Navegador e servidor | `production` em produção ou `staging` em homologação e Preview |
| `EAGLE_STAGING_PROJECT_REF` | Navegador e servidor | Obrigatória apenas em homologação. Referência de 20 caracteres do único projeto autorizado, conferida pelo operador. Remova a variável em produção |
| `VITE_EAGLE_SUPABASE_URL` | Navegador e servidor | `https://<ref>.supabase.co` do projeto autorizado para o ambiente |
| `VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY` | Navegador e servidor | Chave `sb_publishable_` do mesmo projeto |
| `EAGLE_DATABASE_URL` | Somente servidor | URL PostgreSQL da base `postgres`. Conexão direta com `eagle_api` em `db.<ref>.supabase.co` ou pooler de São Paulo com `eagle_api.<ref>` no host indicado em Connect, porta 6543 |
| `EAGLE_DATABASE_CA` | Somente servidor | CA do banco em PEM, se necessária. Aceita quebras de linha representadas por `\n`. Mantenha a verificação de certificado e hostname |

O login PostgreSQL nasce sem senha na migração. Provisione uma senha exclusiva por ambiente no gerenciador de segredos. A aplicação não precisa de credencial de proprietário do banco nem de chave administrativa do Auth. Ao rotacionar, atualize as instâncias e recicle o pool. Nunca coloque uma credencial privada numa variável com prefixo `VITE_`.

O build valida o destino do banco no processo do servidor. O Node lê os arquivos de ambiente sem expandir referências a outras variáveis. O carregador automático do Vite fica desativado. Apenas os quatro campos públicos acima entram no cliente. Depois de alterar os arquivos de ambiente, reinicie o Vite.

O build exige configuração válida e gera o marcador `eagle-access.required`. Tanto o servidor Node quanto a função da Vercel recusam as APIs com HTTP 503 quando a configuração de acesso está ausente ou inválida, mesmo sem marcador ou sem `VERCEL`.

### Preview privada de contas

Somente em homologação, `EAGLE_ACCESS_PREVIEW_ONLY=1` permite validar identidade e colaboração sem acesso ao mercado. Configure a variável apenas em Preview na branch de integração. Remova as variáveis de mercado desse escopo, incluindo histórico, métricas e provedores. O build rejeita credenciais misturadas e recusa esta opção em produção. A API preserva o acesso a contas e responde 503 nas rotas de mercado para membros aprovados. Os bloqueios de sessão ausente (401) e conta pendente (403) continuam valendo. A validação completa dos serviços de mercado exige uma segunda prévia com essa variável removida e as credenciais de teste configuradas.

### Homologação e publicação

1. Prepare um Supabase de homologação vazio, aplique as migrações e configure Auth e o login restrito. Confira a referência no projeto antes de definir a permissão de homologação.
2. Na Vercel, separe as variáveis de Preview por branch e as de Production. Configure o mesmo destino no build e nas funções. Habilite as variáveis de sistema. O comando de build em [vercel.json](../vercel.json) exige `VERCEL_ENV=preview` para homologação e `VERCEL_ENV=production` para produção. Se presente, `VERCEL_TARGET_ENV` também precisa concordar. As funções estão configuradas para `gru1`.
3. Configure os [serviços de mercado](../server/README.md#conectar-o-site-ao-histórico) em cada ambiente. Use origens HTTPS distintas em `EAGLE_HISTORY_REMOTE_URL` e `EAGLE_METRICS_REMOTE_URL` e credenciais Bearer exclusivas, com pelo menos 32 caracteres, em `EAGLE_HISTORY_TOKEN` e `EAGLE_METRICS_REMOTE_TOKEN`. Mantenha os quatro valores fora do cliente.
4. Com as variáveis no processo, execute `node scripts/verify-release-environment.mjs staging` ou `node scripts/verify-release-environment.mjs production`. A verificação é local, sem ler arquivos de ambiente nem testar as credenciais na rede. Na Vercel, o argumento `vercel` escolhe o destino pela plataforma antes de iniciar o build.
5. Execute [readiness.sql](../supabase/tests/readiness.sql) como proprietário das migrações no projeto escolhido. A consulta é somente leitura. Investigue qualquer `fail` ou `review`. O estado `pending` em `bootstrap.owner` é esperado antes de provisionar o primeiro proprietário. Repita após a ativação e exija todos os itens em `ok` antes de liberar o acesso.
6. Na prévia isolada, confirme HTTP 401 sem sessão, HTTP 403 para dados com conta pendente e sucesso para uma conta aprovada. Valide o convite por e-mail, a saída e a recuperação de senha com as URLs de retorno do ambiente. Teste os serviços de mercado com a sessão autorizada.
7. Após aprovação, gere outro build com a configuração exclusiva de produção. Confira a recusa anônima e o acesso autorizado antes de mudar o tráfego. Não reutilize o bundle de homologação.

## Primeiro proprietário

1. Confirme o projeto, a URL de retorno do Auth, as URLs permitidas e a entrega de e-mail. Em desenvolvimento, a origem da página deve coincidir com a origem aprovada para o link. Use o fluxo de convite por e-mail do Supabase, com redirecionamento para a raiz do Eagle. A interface trata os fragmentos de convite e recuperação e os retira da URL.
2. Como operador do projeto novo, execute a função privada `iam.bootstrap_invite(email)` com o endereço previamente autorizado. A reserva inicial vale 24 horas. O gatilho em `auth.users` exige uma reserva válida e, ao concluir a transação, o registro de convite do Auth. O cadastro comum não cria identidade, mesmo com endereço reservado. Um novo bootstrap antes de haver conta cancela a reserva anterior.
3. Após confirmar a criação da reserva, envie o convite ao mesmo endereço pelo painel do Supabase Auth. O destinatário define a senha pelo link e abre o Eagle. O aplicativo valida a sessão e aceita a reserva, criando uma conta pendente. Confira se o horário `auth.users.invited_at` está dentro da validade da reserva.
4. Confira o UUID, o endereço confirmado e o destinatário da reserva. Execute `iam.bootstrap_owner(uuid)` com esse UUID como operador. A função confere o vínculo, requer uma conta pendente e só funciona enquanto não houver proprietário. Nenhum privilégio é atribuído pela ordem de cadastro ou por metadados editáveis.
5. O primeiro proprietário pode aprovar os demais membros e dar a outro membro ativo o papel de proprietário. A troca de papel requer confirmação explícita.

Não crie uma conta de exemplo para preencher a base. O arquivo `supabase/tests/access.sql` exige ambiente de testes vazio e usa uma transação revertida ao final.

## Membros e privacidade

- Em Settings → Profile → Member access, o proprietário ou administrador reserva um endereço por sete dias. O operador envia o convite pelo Supabase Auth. A reserva isolada não envia e-mails. Se a entrega falhar, confira a reserva e o estado do Auth antes de repetir. Cancele a reserva para impedir aceitação.
- Uma reserva cancelada ou vencida exige nova reserva e convite do Auth emitido dentro do novo prazo. O vínculo usa o endereço confirmado e o horário da emissão. Um convite anterior ao início da nova reserva é recusado. Se o Auth não permitir novo convite para uma identidade já criada, interrompa o processo e confira essa identidade com o operador. Não edite os horários no banco para liberar acesso.
- Após o primeiro acesso, o membro fica pendente até aprovação. Apenas proprietários alteram papéis. Administradores gerenciam membros comuns. Nenhum operador altera a própria conta pelo menu. Rebaixar outro proprietário exige que o solicitante continue proprietário ativo.
- Suspender bloqueia a próxima requisição. O navegador também revalida ao voltar à janela, ao receber uma mudança de sessão e a cada minuto quando visível. Ao reativar, sessões antigas permanecem bloqueadas e o usuário precisa fazer login novamente. Revogar é definitivo no fluxo da aplicação. Suspensão não apaga a identidade Auth ou a cópia local de arquivos já entregues.
- O perfil permite alterar a senha com nova verificação e sincroniza nome e país. Telefone, contato, foto, gráficos, dashboards, Journal, scripts e biblioteca continuam armazenados no navegador na fase 2. Para as opções introduzidas depois, veja [persistência privada](persistence.md). O campo de contato não troca o endereço de login.
- O armazenamento do terminal fica separado por projeto e UUID. A sessão compartilhada é consultada antes da validação e de novo após carregar o aplicativo, antes de escolher o armazenamento. Se o usuário ou token mudou, o navegador descarta a resposta. Trocar de titular depois da abertura força um recarregamento. Essa separação lógica não impede acesso por quem controla o perfil do navegador. O login não importa dados de chaves antigas.
- Se a revalidação falhar temporariamente, o terminal oculta o conteúdo, interrompe o acesso à API e bloqueia a leitura e a gravação de dados locais. Use **Retry** para verificar a sessão novamente. Os rascunhos em memória podem ser retomados na mesma aba após confirmar a mesma conta. Fechar ou recarregar a aba, sair ou perder a autorização pode descartar esses rascunhos.
- A saída usa o [escopo local do Supabase Auth](https://supabase.com/docs/reference/javascript/auth-signout). Se a sessão sumir deste navegador e o servidor não confirmar o encerramento, o Eagle permanece bloqueado e exibe um aviso. **Return to sign in** reabre a tela de acesso. Se nem a remoção local puder ser confirmada, use **Retry sign out**. Não deixe a máquina compartilhada sem confirmar a saída.

## Banco, API e sincronização

As dez migrações estão em `supabase/migrations`. A primeira cria as tabelas e as regras de acesso. A segunda exige um convite do Auth e uma sessão nova ao reativar uma conta. A terceira confere o prazo do convite, verifica novamente as sessões após esperas por bloqueios, amplia a auditoria e detecta lacunas na sincronização. As três seguintes vinculam Team, teses e catálogo ao mesmo controle de sessão. A sétima cria o [núcleo de persistência](persistence.md). A oitava cria os documentos de workspace. A nona cria os registros privados do Journal. A décima cria os registros privados do Builder e integra a Biblioteca Pública. Aplique as dez em ordem em bases novas. Em bases com IAM instalado, confira as versões e aplique apenas as pendentes. Veja [permissões do Team](team-accounts.md). O SQL histórico da biblioteca está em `docs` para consulta. Não o aplique ao projeto novo.

- `iam.accounts`, `iam.invites`, `iam.profiles` e `iam.files` guardam acesso, convites, perfil e metadados de arquivos. A fase 2 não habilita uploads remotos.
- `ops.audit_events` registra decisões sem corpo de comandos. Novos eventos de criação, cancelamento e aceitação de convites incluem `invite_id`. As mudanças via `setRole` registram `role_before` e `role_after`. `ops.sync_heads`, `ops.changes` e `ops.receipts` separam posição da conta, lotes e comprovantes de reenvio.
- Todas as oito tabelas têm RLS. Os papéis da Data API não recebem acesso aos esquemas. O login restrito só pode chamar `iam.access_state()`, `iam.can_access()` e `iam.command(jsonb)` dentro desses esquemas. O executor interno é um papel sem login e sem bypass de RLS. A função de identidade cruza conta e sessão atuais com os registros do Auth.
- Mantenha `READ COMMITTED` na transação da API. Após aguardar os bloqueios administrativos ou da conta, `iam.command` consulta a sessão de novo em uma instrução separada. Isso permite observar uma reativação já confirmada e recusar sessões anteriores ao corte com `PT401`. Uma sessão invalidada durante a gravação também causa a reversão do comando e do recibo.
- O navegador envia um Bearer para a mesma origem. A API valida o token, o projeto, a expiração e o papel. Para a rota de acesso, também consulta o Auth. A identidade é local à transação de banco. Toda rota de dados do terminal valida o acesso antes de encaminhar pedidos. As respostas privadas não usam cache público.
- `GET /api/access` retorna conta, perfil permitido e cursor de sincronização. `POST /api/access` recebe comandos. Ao repetir o mesmo comando preserve `commandId` e o mesmo corpo. Uma nova edição precisa de novo ID. Perfil exige `generation` e `expectedRev`. Em conflito, a interface preserva o texto e solicita confirmação após ler a revisão atual.
- `changes` usa geração e cursor. Quando há lacuna, inclusive a falta de um lote intermediário, geração desconhecida ou mais de 100 lotes, o retorno contém `reset: true`, o estado atual e uma lista vazia de lotes. Substitua a cópia sincronizada pelo estado devolvido. A rotina de manutenção privada `ops.prune_sync(uuid)` avança o piso e remove lotes antigos e recibos vencidos. Ela não foi agendada. O prazo inicial é de 30 dias. Trate a retenção de convites, auditoria, backups e dados de contas encerradas antes do lançamento.

## Testes locais de acesso

1. Execute `node --import ./test/register-tsx.mjs --test src/access/session.test.tsx src/accountStorage.test.tsx` para conferir troca de sessão, retorno pelo histórico, queda de rede, recuperação do perfil e saída parcial com respostas simuladas.
2. Em uma base PostgreSQL local descartável, vazia, com Auth e as dez migrações, execute `supabase/tests/access.sql`, `supabase/tests/team_accounts.sql`, `supabase/tests/persistence.sql`, `supabase/tests/workspace.sql`, `supabase/tests/journal.sql` e `supabase/tests/builder.sql` como proprietário das migrações. A transação finaliza com `rollback`. Ela cobre, entre outros casos, a troca de reserva de convite, a auditoria, a reativação de uma conta e um lote intermediário ausente.
3. Na mesma base vazia, defina `PGDATABASE` com um nome iniciado por `eagle_test`, `PGPORT` com a porta local e `PGUSER` com o proprietário das migrações (padrão `postgres`). Execute `node supabase/tests/access-concurrency.mjs`. O script conecta a `127.0.0.1`, confirma dados temporários para duas conexões e remove os registros de teste ao terminar. Aguarda a comprovação do bloqueio com `pg_blocking_pids` antes de liberar cada transação. Cobre gravação do perfil, comando administrativo e revogação da sessão durante a espera pela conta de destino. Descarte a base após o teste.

Os testes locais simulam os registros do Auth. A entrega dos e-mails e o processamento do link precisam ser verificados em homologação.

## Critérios para liberação

Execute `npm test`, `npm run build` e a suíte SQL em base de teste isolada. Valide login com as configurações definitivas de e-mail, recusa de token inválido, troca de usuário no mesmo navegador, acesso ao mercado, concorrência de edições e bloqueio após suspensão. Confira que as funções da Vercel recebem a configuração correta e que APIs privadas recusam chamadas anônimas. Verifique a recuperação de acesso do proprietário antes de alterar o domínio. Não reaproveite contas do laboratório.

Para recuar, preserve o projeto novo, os dados e os segredos. Retire a implantação de teste do tráfego. Uma versão sem autenticação não deve ser oferecida como substituta a usuários de um ambiente privado.
