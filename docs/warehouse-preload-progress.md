# EAGLE · Preparação do armazém para a carga inicial — progresso

Branch `fix/eagle-warehouse-preload`, worktree `Eagle-warehouse-preload`, base `0324853` (origin/main em 28/12/2026).
Nada de produção: sem carga real, sem páginas reais da Alpaca, sem push, PR ou deploy.

## Decisões de projeto

1. **Cobertura.** O teto de uma sessão de bolsa é o fim do pós-mercado (20h, ou 17h no fechamento antecipado). Vale a qualquer hora, também depois da meia-noite. Nunca se declara além do que a consulta pediu. O gráfico aceita a série coberta até o pós-mercado, sem página extra; o trecho das 20h às 24h é completado na renovação seguinte.
2. **Cobertura antiga.** Tabela aditiva marca como "a confirmar" o trecho intradiário de bolsa desde 07/12/2026 às 20h. Barras e trechos não mudam, o gráfico não é afetado e só o armazém consulta de novo.
3. **Identidade.** Registro com evidências (`server/instrumentIdentity.mjs`) define a data da listagem atual. O banco preserva as barras anteriores no lugar e deixa de servi-las. Casos não registrados (lacuna longa ou sequência longa de velas de preenchimento) param a ampliação daquele ativo e viram pendência.
4. **Modos.** `initial` é uma autorização com identificador e fim registrado; `recurring` só executa fases recorrentes.
5. **Falhas.** Problema do armazém vira estado exibido no Monitor, nunca encerra o processo.
6. **Páginas.** Bloco interrompido pela cota grava o que já recebeu; a fase de profundidade usa a mesma página para trazer o histórico completo.

## Fatos confirmados

- SIP opera 23x5 desde 06/12/2026 (21h–4h, pausa 20h–21h): alerta UTP 2026-24 e página "NMS Exchanges 23/5 Overnight" da Alpaca. Nas barras auditadas não há nenhuma entre 20h e 21h desde então. O feed continua sendo o SIP; BOATS e overnight são feeds separados e não são usados.
- A Alpaca identifica séries pelo ticker e mapeia por `asof` (padrão: hoje). A equipe da Alpaca admite falhas no mapeamento (fórum, caso Q).
- Nas 2.017 séries diárias: 9 lacunas longas e 10 sequências de 79 ou mais velas planas sem volume. A maior sequência legítima (BH.A) tem 9.

## Etapas

- [x] Worktree, dependências, leitura e linha de base
- [x] Cobertura `aa0dedb` · [x] Identidade `f657f2f` · [x] Modos `a665002` · [x] Isolamento `462fdb5` · [x] Monitor `7b09c07` · [x] Páginas `46bc81e`
- [x] Suíte completa (1.596, 0 falhas), build, inventário · [x] Simulação · [x] Relatórios
- [ ] Revisão independente do Codex · [ ] Backup, publicação e carga, só com autorização do proprietário


## Após a revisão do Codex

- [x] Primeira noite da janela `7b1b8c7` · [x] Migração fragmentada `342433d` · [x] Diagnóstico do Monitor `5b91f36`
- [x] Testes independentes 3 de 3 · [x] Suíte (1.602, 0 falhas), build e inventário · [x] Estimativas · [x] [Relatório final](warehouse-preload-final.md)
- [x] Segunda revisão do Codex: `7b1b8c7` e `342433d` aprovados, registro de carga a corrigir
- [x] Integridade do registro `6b3dbc0` · [x] Verificações externas 7 de 7 e 3 de 3 · [x] Suíte (1.608, 0 falhas), build e inventário
- [ ] Revisão final do Codex
