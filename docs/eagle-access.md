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
6. Na prévia isolada, confirme HTTP 401 sem sessão, HTTP 403 para dados com conta pendente e sucesso para uma conta aprovada. Valide o cadastro, a confirmação de e-mail, o Google, a saída e a recuperação de senha com as URLs de retorno do ambiente. Teste os serviços de mercado com a sessão autorizada.
7. Após aprovação, gere outro build com a configuração exclusiva de produção. Confira a recusa anônima e o acesso autorizado antes de mudar o tráfego. Não reutilize o bundle de homologação.

### Login por nome de usuário

O usuário com acesso ativo pode entrar com o e-mail ou com o nome de usuário do Team, com ou sem @. As duas opções usam a mesma senha do Supabase. O endereço de e-mail continua obrigatório no cadastro e na recuperação de senha. Usuários que só usavam Google podem definir uma senha pelo fluxo de recuperação antes de usar o nome de usuário.

Aplique a migração de login por nome de usuário antes do novo build e confira o item username_signin.server_only no readiness.sql. A consulta que relaciona o nome ao e-mail fica restrita ao servidor. O PostgreSQL limita as tentativas por rede e por minuto antes da verificação de senha. O Supabase continua emitindo as sessões, e a API aplica as mesmas regras de aprovação, suspensão e revogação.

## Primeiro proprietário

1. Confirme o projeto, as URLs de retorno do Auth e a entrega de e-mail.
2. Abra o Eagle, crie a conta do proprietário pela tela de cadastro, confirme o e-mail e entre uma vez. A conta fica pendente.
3. Como operador do projeto, confira em `auth.users` o UUID e o endereço confirmado. Execute `iam.bootstrap_owner(uuid)`. A função exige e-mail confirmado e conta pendente, e só funciona enquanto não houver proprietário. Nem a ordem de cadastro nem os metadados do usuário atribuem privilégios.
4. O proprietário aprova os demais em **Users** e pode promover outro membro ativo a proprietário.

Faça isso antes de divulgar o endereço. O arquivo `supabase/tests/access.sql` exige ambiente de testes vazio e usa uma transação revertida ao final.

## Cadastro e aprovação

Qualquer pessoa pode criar uma conta por e-mail e senha ou pelo Google. O cadastro não dá acesso ao terminal.

1. A pessoa informa somente o e-mail. O Auth cria a identidade e envia a confirmação. Sem endereço confirmado, o banco não reconhece a sessão e a conta não aparece em **Users**.
2. No primeiro login confirmado, a API executa `register` e cria a conta como `pending`. O comando antigo `acceptInvite` tem o mesmo efeito e existe apenas para o cliente publicado antes desta versão.
3. Proprietário ou administrador decide em **Users**. A tela de espera verifica o acesso a cada minuto, ao voltar à janela e pelo botão **Check approval status**. A aprovação abre o terminal sem novo login.

### Posse do e-mail

A senha só é escolhida depois de abrir o link recebido. O gatilho `eagle_email_ownership` apaga, no momento da confirmação, qualquer senha definida antes. Assim, quem cadastrar o e-mail de outra pessoa, inclusive chamando o Auth diretamente, não mantém acesso. O banco também recusa sessões anteriores à confirmação e impede trocar o e-mail de uma identidade existente. Contas já confirmadas não mudam.

- O link mostra o endereço e só substitui a sessão salva no navegador depois que a senha é definida.
- Se o link for aberto e a senha não for concluída, use **Forgot password**.
- Uma conta criada pelo painel ou pela API administrativa já confirmada também perde a senha inicial. Defina-a em uma atualização posterior ou pela recuperação.

 O retorno do Google usa PKCE e só é aceito na aba que iniciou o processo.

| Estado | Acesso | Volta atrás? |
|---|---|---|
| `pending` | Nenhum | Aprovar ou rejeitar |
| `active` | Conforme o papel | Suspender ou revogar |
| `suspended` | Bloqueado na próxima requisição | Sim. Após reativar, exige novo login |
| `revoked` | Bloqueado na próxima requisição | Não. Rejeitar um pedido também leva a este estado |

### Configuração do Supabase Auth

Configure cada projeto separadamente, sempre **depois** de aplicar a migração `20261224200000_open_registration.sql`.

- **Sign In / Providers → Email:** cadastro habilitado e **Confirm email** ligado. Com a confirmação desligada, o Auth marca qualquer endereço como confirmado.
- **URL Configuration:** Site URL e Redirect URLs com a origem exata do ambiente seguida de `/`. Não use curingas em produção.
- **Google:** no Google Cloud, crie um cliente OAuth do tipo Web com a URI de redirecionamento `https://<ref>.supabase.co/auth/v1/callback` e apenas os escopos `openid`, `email` e `profile`. Informe Client ID e Client Secret no provedor Google do Supabase. O segredo não entra no repositório, na Vercel nem em variável `VITE_`.
- **SMTP:** o remetente padrão do Supabase serve apenas para testes e tem limite baixo. Produção precisa de SMTP próprio com SPF, DKIM e DMARC.
- **Rate Limits e senha:** revise os limites de cadastro e envio, e defina o tamanho mínimo da senha em pelo menos 8 caracteres.

### Ordem de publicação

1. Aplique a migração. O cliente anterior continua funcionando.
2. Execute `supabase/tests/readiness.sql`.
3. Publique o novo cliente e a API.
4. Habilite o cadastro e o Google no Auth.

Para interromper novos cadastros, desligue o cadastro no Auth. Isso não afeta as contas existentes. Não recrie os gatilhos de convite: eles bloqueariam as identidades sem `invited_at`.

## Membros e privacidade

- A página **Users**, no menu do perfil, aparece para proprietários e administradores. Lista e-mail, nome de usuário, data de cadastro, estado e papel. Esconder a página é apenas apresentação: o banco autoriza cada comando.
- Apenas proprietários alteram papéis. Administradores gerenciam membros comuns. Nenhum operador altera a própria conta pelo menu. Rebaixar outro proprietário exige que o solicitante continue proprietário ativo.
- Suspender bloqueia a próxima requisição. O navegador também revalida ao voltar à janela, ao receber uma mudança de sessão e a cada minuto quando visível. Ao reativar, sessões antigas permanecem bloqueadas e o usuário precisa fazer login novamente. Revogar é definitivo no fluxo da aplicação. Suspensão não apaga a identidade Auth ou a cópia local de arquivos já entregues.
- Ao voltar à aba, a verificação no servidor ocorre com o dashboard visível se a conta e o token aprovados ainda estão válidos e coincidem com a sessão salva. O aviso repetido de login do Supabase pode aproveitar a consulta em andamento. Se a identidade estiver em dúvida, o token mudar ou houver expiração, o terminal oculta o conteúdo até confirmar o acesso. A sessão salva sozinha nunca libera o terminal.
- O perfil permite alterar a senha com nova verificação e sincroniza nome e país. Telefone, contato, foto, gráficos, dashboards, Journal, scripts e biblioteca continuam armazenados no navegador na fase 2. Para as opções introduzidas depois, veja [persistência privada](persistence.md). O campo de contato não troca o endereço de login.
- O armazenamento do terminal fica separado por projeto e UUID. A sessão compartilhada é consultada antes da validação e de novo após carregar o aplicativo, antes de escolher o armazenamento. Se o usuário ou token mudou, o navegador descarta a resposta. Trocar de titular depois da abertura força um recarregamento. Essa separação lógica não impede acesso por quem controla o perfil do navegador. O login não importa dados de chaves antigas.
- Se a revalidação falhar temporariamente, o terminal oculta o conteúdo, interrompe o acesso à API e bloqueia a leitura e a gravação de dados locais. Use **Retry** para verificar a sessão novamente. Os rascunhos em memória podem ser retomados na mesma aba após confirmar a mesma conta. Fechar ou recarregar a aba, sair ou perder a autorização pode descartar esses rascunhos.
- A saída usa o [escopo local do Supabase Auth](https://supabase.com/docs/reference/javascript/auth-signout). Se a sessão sumir deste navegador e o servidor não confirmar o encerramento, o Eagle permanece bloqueado e exibe um aviso. **Return to sign in** reabre a tela de acesso. Se nem a remoção local puder ser confirmada, use **Retry sign out**. Não deixe a máquina compartilhada sem confirmar a saída.

## Banco, API e sincronização

As migrações estão em `supabase/migrations`. A primeira cria as tabelas e as regras de acesso. A segunda exige um convite do Auth e uma sessão nova ao reativar uma conta. A terceira confere o prazo do convite, verifica novamente as sessões após esperas por bloqueios, amplia a auditoria e detecta lacunas na sincronização. As três seguintes vinculam Team, teses e catálogo ao mesmo controle de sessão. A migração `20261222112410_journal_collaborators.sql` libera o compartilhamento de dashboards do Journal por link. As demais implementam o [núcleo de persistência](persistence.md), a sincronização de workspace, Journal e Builder, a integração da Biblioteca Pública, o cadastro com aprovação manual, o monitoramento e o login por nome de usuário. Aplique todas em ordem em bases novas. Em bases com IAM instalado, confira as versões e aplique apenas as pendentes. Veja [permissões do Team](team-accounts.md). O SQL histórico da biblioteca está em `docs` para consulta. Não o aplique ao projeto novo.

- `iam.accounts`, `iam.invites`, `iam.profiles` e `iam.files` guardam acesso, convites, perfil e metadados de arquivos. A fase 2 não habilita uploads remotos.
- `ops.audit_events` registra decisões sem corpo de comandos. Novos eventos de criação, cancelamento e aceitação de convites incluem `invite_id`. As mudanças via `setRole` registram `role_before` e `role_after`. `ops.sync_heads`, `ops.changes` e `ops.receipts` separam posição da conta, lotes e comprovantes de reenvio.
- O navegador não recebe acesso direto às tabelas de IAM. O login restrito do servidor usa as funções explicitamente permitidas em `readiness.sql`. A função de identidade cruza conta e sessão atuais com os registros do Auth.
- Mantenha `READ COMMITTED` na transação da API. Após aguardar os bloqueios administrativos ou da conta, `iam.command` consulta a sessão de novo em uma instrução separada. Isso permite observar uma reativação já confirmada e recusar sessões anteriores ao corte com `PT401`. Uma sessão invalidada durante a gravação também causa a reversão do comando e do recibo.
- O navegador envia um Bearer para a mesma origem. A API valida o token, o projeto, a expiração e o papel. Para a rota de acesso, também consulta o Auth. A identidade é local à transação de banco. Toda rota de dados do terminal valida o acesso antes de encaminhar pedidos. As respostas privadas não usam cache público.
- `GET /api/access` retorna conta, perfil permitido e cursor de sincronização. `POST /api/access` recebe comandos. Ao repetir o mesmo comando preserve `commandId` e o mesmo corpo. Uma nova edição precisa de novo ID. Perfil exige `generation` e `expectedRev`. Em conflito, a interface preserva o texto e solicita confirmação após ler a revisão atual.
- `changes` usa geração e cursor. Quando há lacuna, inclusive a falta de um lote intermediário, geração desconhecida ou mais de 100 lotes, o retorno contém `reset: true`, o estado atual e uma lista vazia de lotes. Substitua a cópia sincronizada pelo estado devolvido. A rotina de manutenção privada `ops.prune_sync(uuid)` avança o piso e remove lotes antigos e recibos vencidos. Ela não foi agendada. O prazo inicial é de 30 dias. Trate a retenção de convites, auditoria, backups e dados de contas encerradas antes do lançamento.

## Continuidade de acesso e do Team

Aplique `20261226190000_team_continuity.sql` antes de publicar a API e o cliente desta versão. Verifique `team.continuity` em `readiness.sql`. A migração mantém as cópias do Journal e as URLs válidas. A suspensão, a revogação ou a perda da função de gestor inutilizam o link anterior. Após reativar a conta, um gestor precisa selecionar novamente o layout e os dados para publicar uma nova URL.

Quando o dono da equipe e todos os gestores tiverem sido revogados, um proprietário do Eagle poderá confirmar em Users a transferência para outro membro ativo da própria equipe. Não pode escolher a si mesmo. A decisão fica registrada em `ops.audit_events` e mantém o papel global do sucessor. Uma suspensão temporária não autoriza a transferência. Sem sucessor elegível, a equipe continua salva. Em caso de conflito, releia a lista antes de confirmar outra vez.

O formulário aguarda 60 segundos entre pedidos bem-sucedidos para o mesmo endereço e finalidade. A espera vale enquanto o formulário estiver aberto. Os limites do serviço de autenticação continuam valendo.

## Testes locais de acesso

1. Execute `node --import ./test/register-tsx.mjs --test src/access/session.test.tsx src/accountStorage.test.tsx` para conferir troca de sessão, retorno pelo histórico, queda de rede, recuperação do perfil e saída parcial com respostas simuladas.
2. Em uma base PostgreSQL local descartável, vazia, com Auth e todas as migrações, execute `supabase/tests/access.sql`, `supabase/tests/registration.sql`, `supabase/tests/email_ownership.sql`, `supabase/tests/team_accounts.sql`, `supabase/tests/team_continuity.sql`, `supabase/tests/hybrid_monitor.sql`, `supabase/tests/persistence.sql`, `supabase/tests/workspace.sql`, `supabase/tests/journal.sql` e `supabase/tests/builder.sql` como proprietário das migrações. A transação finaliza com `rollback`. Ela cobre, entre outros casos, o cadastro aberto, a auditoria, a reativação de uma conta e um lote intermediário ausente.
3. Na mesma base vazia, defina `PGDATABASE` com um nome iniciado por `eagle_test`, `PGPORT` com a porta local e `PGUSER` com o proprietário das migrações (padrão `postgres`). Execute `node supabase/tests/access-concurrency.mjs`. O script conecta a `127.0.0.1`, confirma dados temporários para duas conexões e remove os registros de teste ao terminar. Aguarda a comprovação do bloqueio com `pg_blocking_pids` antes de liberar cada transação. Cobre gravação do perfil, comando administrativo e revogação da sessão durante a espera pela conta de destino. Descarte a base após o teste. O script `supabase/tests/open-registration-upgrade.mjs` confere, em uma base só com o Auth e sem nenhuma migração do Eagle, que a migração de cadastro aberto preserva contas, papéis, convites e dados sincronizados.

Os testes locais simulam os registros do Auth. A entrega dos e-mails e o processamento do link precisam ser verificados em homologação.

## Critérios para liberação

Execute `npm test`, `npm run build` e a suíte SQL em base de teste isolada. Valide login com as configurações definitivas de e-mail, recusa de token inválido, troca de usuário no mesmo navegador, acesso ao mercado, concorrência de edições e bloqueio após suspensão. Confira que as funções da Vercel recebem a configuração correta e que APIs privadas recusam chamadas anônimas. Verifique a recuperação de acesso do proprietário antes de alterar o domínio. Não reaproveite contas do laboratório.

Para recuar, preserve o projeto novo, os dados e os segredos. Retire a implantação de teste do tráfego. Uma versão sem autenticação não deve ser oferecida como substituta a usuários de um ambiente privado.
