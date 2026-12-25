# Contas e Team

O Team usa a sessão do Eagle. A aprovação no IAM precede a escolha de username. A busca ignora diferenças entre maiúsculas e minúsculas. Mensagens, convites e permissões pertencem ao ID da conta e sobrevivem à troca de nome. A função de um membro no Team não concede privilégios administrativos no Eagle.

## Configuração

1. Siga o [roteiro de acesso](eagle-access.md). O navegador usa apenas a configuração pública `VITE_EAGLE_SUPABASE_*` do ambiente. Remova as antigas variáveis de login `VITE_SUPABASE_*`. Nunca compartilhe credenciais entre Preview e Production.
2. Aplique as migrações em ordem. As versões de Team e de teses dependem do IAM. Foram renumeradas antes de entrar em homologação. Se uma base de testes tiver as antigas versões `20261219000100` ou `20261221000100`, pare e reconcilie o histórico e as permissões antes de qualquer implantação. Não execute as duas versões sobre as mesmas tabelas.
3. Deixe `iam`, `ops`, `eagle_team`, `eagle_private` e `eagle_rpc` fora dos esquemas expostos pela Data API. As funções públicas delegam às implementações privadas que conferem a sessão do Auth, a conta ativa e as permissões da equipe.
4. Em dois perfis de navegador com contas aprovadas, abra **Apps → Tools → Team**, procure o outro username e teste mensagens e convites. Confirme que uma terceira conta não consegue abrir a conversa privada nem ver uma nota restrita. Suspenda uma das contas de teste e repita as chamadas com a sessão anterior.

## Armazenamento

Somente o desenvolvimento local sem configuração de acesso permite abrir o terminal sem login. Nesse modo a colaboração fica indisponível. Workspaces e projetos do Builder ficam no navegador com chaves por projeto e usuário. O Eagle preserva as chaves locais antigas sem importar seu conteúdo para uma conta. A separação por chave não criptografa o armazenamento. Ao compartilhar uma nota ou watchlist, o Team guarda uma cópia com a permissão concedida.

## Verificação do banco

O arquivo `supabase/tests/team_accounts.sql` executa em uma transação que é revertida no fim. Ele verifica confirmação de e-mail, unicidade de username, convites, identidade do autor, separação dos chats e liberação e revogação de notas. Execute em um banco de teste após a migração.

O Notebook compartilha uma cópia da versão salva. Gestores podem ajustar o acesso em **Team → Theses** e registrar decisões no **Notebook → Thesis Reports → Team Reports → Audit**. O autor pode ler as revisões da equipe. A suíte SQL cobre leitura por gestores e autores, recusa de auditoria por analistas e isolamento de contas que não pertencem à equipe.

## Dashboards de clientes

A migração `20261222112410_journal_collaborators.sql` adiciona **Team → Collaborators**. O gestor escolhe um layout e os dados do Journal que quer publicar. O visitante abre uma cópia somente leitura pelo link e pode ajustar a disposição dos apps do Journal na sessão dele. O gestor pode atualizar a cópia ou revogar o link.

Mantenha `eagle_guest` fora dos esquemas expostos pela Data API. A RPC pública aceita o identificador do link e devolve apenas a cópia correspondente. A suíte Team verifica a leitura sem login, a restrição de publicação a gestores e a revogação. A migração precisa estar aplicada no banco do mesmo ambiente do deploy.
