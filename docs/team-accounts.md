# Contas e Team

O Team conectado usa Supabase Auth e PostgreSQL. O cadastro confirma o e-mail e o primeiro acesso pede o username do Eagle. A busca de usuário é pelo username, sem distinguir maiúsculas de minúsculas. Mensagens, convites e permissões são vinculados ao ID da conta, que permanece estável quando o username muda.

## Ativar a prévia

1. Use um projeto Supabase de testes. Aplique a migração `supabase/migrations/20261219000100_team_accounts.sql` nesse projeto. Preserve a confirmação de e-mail e a limitação de requisições do Auth.
2. Em **Authentication → URL Configuration**, autorize a URL da branch. A página inicial do Eagle recebe os links de confirmação e recuperação. Para testar com e-mails externos à organização, configure o SMTP do projeto antes de abrir o cadastro. [URLs do Auth](https://supabase.com/docs/guides/auth/redirect-urls) · [SMTP do Supabase](https://supabase.com/docs/guides/auth/auth-smtp)
3. Adicione `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` no Vercel, com escopo **Preview** e branch `codex/team-release`, e publique a prévia novamente. Os dois valores são públicos. A chave de serviço fica fora do navegador. [Variáveis por branch no Vercel](https://vercel.com/docs/environment-variables#preview-environment-variables) · [Chaves públicas do Supabase](https://supabase.com/docs/guides/database/secure-data)
4. Use dois perfis de navegador, com contas confirmadas distintas. Abra **Apps → Tools → Team**, procure o segundo username em **Messages**, envie uma mensagem e confira a caixa de conversas do destinatário. Crie uma equipe e teste o convite pelo mesmo username em **Members**. Verifique que um terceiro usuário não consegue abrir a conversa privada nem ver uma nota restrita.

Sem a configuração do Supabase, o terminal abre com o workspace local existente e o app Team mostra que a colaboração está indisponível. Com o serviço configurado, o terminal pede login e abre um workspace local por conta. O workspace anterior ao login continua salvo sob a chave original do navegador. Os projetos do Builder continuam no armazenamento local do navegador. Quando um usuário compartilha uma nota ou watchlist pelo Team, o servidor guarda uma cópia do conteúdo selecionado com a permissão concedida.

## Mudança para eagleterminal.com

No ambiente de produção, configure as mesmas variáveis com o projeto Supabase destinado à produção. Adicione `https://eagleterminal.com/` nas URLs autorizadas do Auth e defina o domínio como **Site URL**. Cada pessoa cria uma conta e confirma seu e-mail pelo mesmo fluxo. Se for necessário preservar as contas e conversas deste ambiente, mantenha o projeto Supabase que as contém. Ao trocar de domínio, os usuários entram novamente na conta e o Team recupera os dados compartilhados do servidor.

## Verificação do banco

O arquivo `supabase/tests/team_accounts.sql` executa em uma transação que é revertida no fim. Ele verifica confirmação de e-mail, unicidade de username, convites, identidade do autor, separação dos chats e liberação e revogação de notas. Execute em um banco de teste após a migração.

Para a prévia do Notebook em `codex/notebook-theses`, aplique também `supabase/migrations/20261221000100_team_theses.sql` e configure as variáveis de Preview para essa branch. A suíte SQL inclui a leitura do histórico de uma tese compartilhada e o registro de decisões por gestores. O Notebook compartilha uma cópia da versão salva. A equipe pode ajustar o acesso em **Team → Theses** e auditar no **Notebook → Team Reports**.
