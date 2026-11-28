# Banco local do Marx App (SQLite)

O banco roda num arquivo local, sem servidor, senha ou mensalidade. O backend
usa as tabelas para simular operações e manter o histórico. O login da interface
ainda não está conectado ao backend; até essa integração, as rotas financeiras
respondem 401 sem um middleware que identifique o usuário.

## Criar uma cópia

Com Node.js 24, na raiz do repo:

```powershell
node backend/db/init.js
```

Cria `backend/db/marx-local.sqlite` vazio por padrão; `--empty` é equivalente.
O inicializador não insere dados de demonstração nem altera arquivos existentes.
Se apontar um esquema incompleto, preserve o arquivo para recuperação ou backup
antes de tirá-lo desse caminho e criar um banco novo. Os arquivos SQLite ficam
fora do Git; compartilhem os scripts, não o arquivo de banco.

Também dá para criar um arquivo novo no DBeaver: escolha SQLite, informe um
caminho novo e execute `schema.sql` e depois `001-users.sql` como scripts SQL.
Para inspecionar o banco criado pelo Node, escolha SQLite e aponte para
`backend/db/marx-local.sqlite` no campo **Path**.

## O que está salvo

- `wallets`: saldo inicial e saldo disponível.
- `assets`: ativos e seus preços de referência, que podem estar ausentes.
- `operations`: compras e vendas, com tipo, ativo, quantidade, preço unitário,
  valor total e data, vinculadas à carteira.

Valores monetários são inteiros em **centavos**. As posições podem ser obtidas
do histórico; o banco não salva percentuais ou totais calculados pelo dashboard.
O total da operação fica salvo em centavos. Na primeira inicialização do backend,
bancos existentes recebem essa coluna e o total das operações antigas é calculado
como quantidade vezes preço unitário. Cada nova operação e a atualização do saldo
são gravadas na mesma transação.

A carteira de referência fica em `test-fixtures/seed-portfolio.sql`. Apenas os
testes carregam esse arquivo em um SQLite temporário.

## Usuário local de teste

O arquivo `001-users.sql` cria a tabela `users` (ou rode o inicializador para
um banco novo). Usuários têm um hash de senha, não senha em texto. O usuário
local de teste não é distribuído no seed nem nos arquivos versionados.
Ter um usuário no banco não equivale a ter autenticação: o Express ainda precisa
verificar a senha e criar uma sessão quando o login for implementado. O middleware
de autenticação deve preencher `req.user.id` ou `req.session.userId`; esse ID é
resolvido para a carteira no banco, sem aceitar `wallet_id` enviado pelo cliente.

## Rotas financeiras

- `POST /api/operations/buy` e `POST /api/operations/sell` recebem
  `{ "ticker": "ATIVOA", "quantity": 2 }`. A quantidade deve ser um inteiro
  positivo e o preço vem de `assets.reference_price_cents`.
- `GET /api/operations` lista somente as operações da carteira autenticada, da
  mais recente para a mais antiga.
- Respostas de compra e venda incluem a movimentação, o saldo em centavos e a
  posição atual do ativo. Saldo ou posição insuficiente retorna 409; entradas
  inválidas retornam 400; sem usuário autenticado retorna 401.
