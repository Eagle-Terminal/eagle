# Contas e Team

O Team conectado usa Supabase Auth e PostgreSQL. O cadastro confirma o e-mail e o primeiro acesso pede o username do Eagle. A busca de usuário é pelo username, sem distinguir maiúsculas de minúsculas. Mensagens, convites e permissões são vinculados ao ID da conta, que permanece estável quando o username muda.

## Ativar a prévia

1. Use um projeto Supabase de testes. Aplique, nesta ordem, `supabase/migrations/20261219000100_team_accounts.sql` e `supabase/migrations/20261221000100_team_theses.sql`. Preserve a confirmação de e-mail e a limitação de requisições do Auth.
2. Em **Authentication → URL Configuration**, autorize a URL da branch. A página inicial do Eagle recebe os links de confirmação e recuperação. Para testar com e-mails externos à organização, configure o SMTP do projeto antes de abrir o cadastro. [URLs do Auth](https://supabase.com/docs/guides/auth/redirect-urls) · [SMTP do Supabase](https://supabase.com/docs/guides/auth/auth-smtp)
3. Adicione `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` no Vercel, com escopo **Preview** para a branch a publicar, e gere outro deploy. Os dois valores são públicos. A chave de serviço fica fora do navegador. [Variáveis por branch no Vercel](https://vercel.com/docs/environment-variables#preview-environment-variables) · [Chaves públicas do Supabase](https://supabase.com/docs/guides/database/secure-data)
4. Use dois perfis de navegador, com contas confirmadas distintas. Abra **Apps → Tools → Team**, procure o segundo username em **Messages**, envie uma mensagem e confira a caixa de conversas do destinatário. Crie uma equipe e teste o convite pelo mesmo username em **Members**. Verifique que um terceiro usuário não consegue abrir a conversa privada nem ver uma nota restrita.

Sem a configuração do Supabase, o terminal abre com o workspace local existente e o app Team mostra que a colaboração está indisponível. Com o serviço configurado, o terminal pede login e abre um workspace local por conta. O workspace anterior ao login continua salvo sob a chave original do navegador. Os projetos do Builder continuam no armazenamento local do navegador. Quando um usuário compartilha uma nota ou watchlist pelo Team, o servidor guarda uma cópia do conteúdo selecionado com a permissão concedida.

## Produção

Aplique as duas migrações e autorize `https://eagle-gamma-ten.vercel.app/` no Auth do projeto Supabase de produção antes de configurar as variáveis no escopo **Production** do Vercel. A configuração coloca o terminal no modo de contas. O workspace salvo antes do login continua no próprio navegador e cada conta usa seu workspace separado. Ao mudar para `https://eagleterminal.com/`, adicione o novo endereço às URLs autorizadas do Auth e defina-o como **Site URL**. O mesmo projeto Supabase preserva as contas, conversas e teses compartilhadas quando muda o domínio.

## Verificação do banco

O arquivo `supabase/tests/team_accounts.sql` executa em uma transação que é revertida no fim. Ele verifica confirmação de e-mail, unicidade de username, convites, identidade do autor, separação dos chats e liberação e revogação de notas. Execute em um banco de teste após a migração.

O Notebook compartilha uma cópia da versão salva. Gestores podem ajustar o acesso em **Team → Theses** e registrar decisões no **Notebook → Thesis Reports → Team Reports → Audit**. O autor pode ler as revisões da equipe. A suíte SQL cobre leitura por gestores e autores, recusa de auditoria por analistas e isolamento de contas que não pertencem à equipe.
