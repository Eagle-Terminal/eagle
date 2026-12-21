# Acesso ao Eagle · fase 2

O destino é o projeto `eagle-core` (`fbslneizynkxartimtdw`, São Paulo). A versão do cliente e a API aceitam apenas esse projeto. O banco, as identidades, o domínio e as implantações do Eagle antigo permanecem independentes. Nunca restaure dados de produção em outro ambiente para testar o login.

## Ambiente

A instalação de desenvolvimento usa Node 24, `npm ci` e `npm run dev`. O Vite lê `.env.local` na raiz do worktree. Para testar o bundle protegido no servidor Node, execute `npm run build` e depois `node --env-file=.env.local server/web.mjs`. Os arquivos de ambiente ficam fora do Git.

| Variável | Destino | Conteúdo |
|---|---|---|
| `VITE_EAGLE_SUPABASE_URL` | Navegador e servidor | `https://fbslneizynkxartimtdw.supabase.co` |
| `VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY` | Navegador e servidor | Chave publicável do projeto novo |
| `EAGLE_DATABASE_URL` | Somente servidor | URL PostgreSQL do login restrito `eagle_api`. No pooler use o usuário `eagle_api.fbslneizynkxartimtdw`, o host indicado em Connect e a porta 6543 |
| `EAGLE_DATABASE_CA` | Somente servidor | CA do banco em PEM. Pode conter quebras de linha representadas por `\n`. Manter verificação de certificado e hostname |

O login PostgreSQL nasce sem senha na migração. Provisione uma senha exclusiva por ambiente no gerenciador de segredos. A aplicação não precisa de credencial de proprietário do banco nem de chave administrativa do Auth. Ao rotacionar, atualize as instâncias e recicle o pool. Nunca coloque uma credencial privada numa variável com prefixo `VITE_`.

A ausência **de todas** as variáveis conserva a versão local anterior. Configuração parcial bloqueia o build ou o acesso. O artefato protegido inclui o marcador `eagle-access.required` para o servidor Node. Na Vercel, o build exige configuração de acesso e a função retorna HTTP 503 se faltarem todas as variáveis. Configure o mesmo ambiente para build e funções antes de fazer o merge. Verifique o bloqueio de requisições anônimas antes de expor a implantação. Não publique o ambiente de desenvolvimento como terminal privado.

## Primeiro proprietário

1. Confirme o projeto, a URL de retorno do Auth, as URLs permitidas e a entrega de e-mail. Em desenvolvimento, a origem da página deve coincidir com a origem aprovada para o link. Use o fluxo de convite por e-mail do Supabase, com redirecionamento para a raiz do Eagle. A interface trata os fragmentos de convite e recuperação e os retira da URL.
2. Como operador do projeto novo, execute a função privada `iam.bootstrap_invite(email)` com o endereço previamente autorizado. A reserva inicial vale 24 horas. O gatilho em `auth.users` exige uma reserva válida e, ao concluir a transação, o registro de convite do Auth. O cadastro comum não cria identidade, mesmo com endereço reservado. Um novo bootstrap antes de haver conta cancela a reserva anterior.
3. No painel do Supabase Auth, envie o convite ao mesmo endereço. O destinatário define a senha pelo link e abre o Eagle. O aplicativo valida a sessão e aceita a reserva, criando uma conta pendente.
4. Confira o UUID, o endereço confirmado e o destinatário da reserva. Execute `iam.bootstrap_owner(uuid)` com esse UUID como operador. A função confere o vínculo, requer uma conta pendente e só funciona enquanto não houver proprietário. Nenhum privilégio é atribuído pela ordem de cadastro ou por metadados editáveis.
5. O primeiro proprietário pode aprovar os demais membros e dar a outro membro ativo o papel de proprietário. A troca de papel requer confirmação explícita.

Não crie uma conta de exemplo para preencher a base. O arquivo `supabase/tests/access.sql` exige ambiente de testes vazio e usa uma transação revertida ao final.

## Membros e privacidade

- Em Settings → Profile → Member access, o proprietário ou administrador reserva um endereço por sete dias. O operador envia o convite pelo Supabase Auth. A reserva isolada não envia e-mails. Se a entrega falhar, confira a reserva e o estado do Auth antes de repetir. Cancele a reserva para impedir aceitação.
- Após o primeiro acesso, o membro fica pendente até aprovação. Apenas proprietários alteram papéis. Administradores gerenciam membros comuns. Nenhum operador altera a própria conta pelo menu. Rebaixar outro proprietário exige que o solicitante continue proprietário ativo.
- Suspender bloqueia a próxima requisição. O navegador também revalida ao voltar à janela, ao receber uma mudança de sessão e a cada minuto quando visível. Ao reativar, sessões antigas permanecem bloqueadas e o usuário precisa fazer login novamente. Revogar é definitivo no fluxo da aplicação. Suspensão não apaga a identidade Auth ou a cópia local de arquivos já entregues.
- O perfil permite alterar a senha com nova verificação e sincroniza nome e país. Telefone, contato, foto, gráficos, dashboards, Journal, scripts e biblioteca continuam armazenados no navegador nesta etapa. O campo de contato não troca o endereço de login.
- O armazenamento do terminal fica separado por projeto e UUID. A saída bloqueia a gravação, limpa a interface e troca de conta exige recarregar o documento. Essa separação lógica não impede acesso por quem controla o perfil do navegador. O login não importa dados de chaves antigas.

## Banco, API e sincronização

As duas migrações da fase 2 estão em `supabase/migrations`. A primeira cria as tabelas e as regras de acesso. A segunda exige um convite do Auth e uma sessão nova ao reativar uma conta. O SQL histórico da biblioteca está em `docs` para consulta. Não o aplique ao projeto novo.

- `iam.accounts`, `iam.invites`, `iam.profiles` e `iam.files` guardam acesso, convites, perfil e metadados de arquivos. A fase 2 não habilita uploads remotos.
- `ops.audit_events` registra decisões sem corpo de comandos. `ops.sync_heads`, `ops.changes` e `ops.receipts` separam posição da conta, lotes e comprovantes de reenvio.
- Todas as oito tabelas têm RLS. Os papéis da Data API não recebem acesso aos esquemas. O login restrito só pode chamar `iam.access_state()`, `iam.can_access()` e `iam.command(jsonb)` dentro desses esquemas. O executor interno é um papel sem login e sem bypass de RLS. A função de identidade cruza conta e sessão atuais com os registros do Auth.
- O navegador envia um Bearer para a mesma origem. A API valida o token, o projeto, a expiração e o papel. Para a rota de acesso, também consulta o Auth. A identidade é local à transação de banco. Toda rota de dados do terminal valida o acesso antes de encaminhar pedidos. As respostas privadas não usam cache público.
- `GET /api/access` retorna conta, perfil permitido e cursor de sincronização. `POST /api/access` recebe comandos. Ao repetir o mesmo comando preserve `commandId` e o mesmo corpo. Uma nova edição precisa de novo ID. Perfil exige `generation` e `expectedRev`. Em conflito, a interface preserva o texto e solicita confirmação após ler a revisão atual.
- `changes` usa geração e cursor. Quando há lacuna, geração desconhecida ou mais de 100 lotes, o retorno contém `reset` e o estado atual. A rotina de manutenção privada `ops.prune_sync(uuid)` avança o piso e remove lotes antigos e recibos vencidos. Ela não foi agendada. O prazo inicial é de 30 dias. Trate a retenção de convites, auditoria, backups e dados de contas encerradas antes do lançamento.

## Critérios para liberação

Execute `npm test`, `npm run build` e a suíte SQL em base de teste isolada. Valide login com as configurações definitivas de e-mail, recusa de token inválido, troca de usuário no mesmo navegador, acesso ao mercado, concorrência de edições e bloqueio após suspensão. Confira que as funções da Vercel recebem a configuração correta e que APIs privadas recusam chamadas anônimas. Verifique a recuperação de acesso do proprietário antes de alterar o domínio. Não reaproveite contas do laboratório.

Para recuar, preserve o projeto novo, os dados e os segredos. Retire a implantação de teste do tráfego. Uma versão sem autenticação não deve ser oferecida como substituta a usuários de um ambiente privado.
