# Marx App

## Carteira e publicação

O saldo, custos e valores são armazenados em centavos. O custo médio é calculado
pelas compras persistidas; uma venda parcial retira custo pelo preço médio vigente.
O retorno das posições divide o resultado não realizado pelo custo de aquisição;
o retorno da carteira divide a diferença entre patrimônio e saldo inicial pelo saldo
inicial. A alocação usa o patrimônio estimado (saldo mais posições) como base.
Sem preço de referência, o custo é usado apenas como estimativa patrimonial e os
retornos dependentes do preço ficam indisponíveis. A variação diária do ativo vem
separada, da cotação da brapi, e compara com o fechamento anterior. Não há histórico
de rentabilidade da carteira.

O catálogo fictício não é carregado na inicialização normal. Os ativos já gravados
não são apagados. A negociação é simulada: o usuário consulta um ticker e o backend
consulta novamente a brapi no momento da execução. A carteira consulta preços ao
carregar; se o provedor falhar, usa custo como estimativa e não calcula retorno.
O preço informado antes da confirmação é estimativo e pode mudar na execução.

Para Vercel/Hobby com Turso/Free, veja [publicação manual](DEPLOY.md).
Para um servidor Node tradicional com volume, defina `DATABASE_PATH` para um arquivo em volume persistente,
execute `npm run db:init` com essa mesma variável e mantenha-a no runtime. O
diretório pai deve existir. Configure `VITE_API_URL` com a URL HTTPS da API antes
do build e `CORS_ORIGINS` com a origem exata do frontend quando forem diferentes.
Após reiniciar, confirme que o mesmo arquivo de banco continua montado.

## Demonstração local para o pitch

Após instalar as dependências, rode `npm run demo` e abra
http://127.0.0.1:5174/login. Use o usuário `teste` e a senha exibida no terminal.
O demo usa um SQLite temporário separado, não chama a brapi e só escuta no
computador local. Reiniciar esse comando cria uma nova conta e restaura o cenário.

A carteira abre vazia, com R$ 1.000 disponíveis para operações simuladas. O
catálogo traz dois exemplos de ações e um CDB didático a R$ 1 por unidade;
ele não calcula CDI, juros ou impostos. Para ensaiar com posições prontas,
defina `MARX_DEMO_SHOWCASE=1` antes de rodar o comando. Nesse cenário o
saldo é R$ 560 e há duas posições de exemplo, com +25% e -16,67%
de retorno. O patrimônio é R$ 1.010 (+1%). A variação diária aparece separada.
Não use o comando de demonstração para publicar a aplicação.

## Rodar o projeto localmente

Com Node.js 24+, na raiz do repositório:

```powershell
npm run setup  # instala as dependências do backend e do frontend
npm run dev    # inicializa o SQLite, se necessário, e sobe os dois servidores
npm run test   # roda os testes do backend e do frontend
```

No PowerShell, use `npm.cmd` no lugar de `npm` se a política de execução
bloquear o script do npm. Use Ctrl+C para parar os dois servidores.

- Frontend: http://127.0.0.1:5173/ e protótipo em http://127.0.0.1:5173/login.
- API: http://127.0.0.1:3000/health, ou a porta configurada no seu `.env`.
- Banco: `backend/db/marx-local.sqlite`, vazio por padrão. `npm run db:init` cria o banco sem iniciar servidores. O app não popula o banco com dados de demonstração. Um banco existente não é alterado.

`npm run dev:frontend`, `npm run dev:backend` e `npm run build` também
estão disponíveis. Para usar outra porta no frontend, defina `FRONTEND_PORT`.
Ao iniciar somente o backend pela primeira vez, execute `npm run db:init` antes.
O frontend e a API sobem juntos. Crie uma conta em http://127.0.0.1:5173/cadastro.

## Operações simuladas

O backend oferece `POST /api/operations/buy`, `POST /api/operations/sell` e
`GET /api/operations`. Compra e venda recebem `{ "ticker": "PETR4",
"quantity": 2 }`; a quantidade é inteira e o preço de execução é consultado na
brapi no momento da operação. Saldo e operações são gravados na mesma
transação SQLite, e o histórico é filtrado pela carteira do usuário autenticado.

As rotas financeiras exigem `Authorization: Bearer <token>` (veja "Autenticação");
o middleware preenche `req.user.id` e a carteira é resolvida no banco. Não envie o ID
da carteira no corpo da requisição.

Também há `GET /api/assets` (autenticado), catálogo didático exclusivamente no modo pitch,
`GET /api/assets/quote?ticker=PETR4` (autenticado), para consultar um ativo,
e `GET /api/wallet` (autenticado), com saldo, posições pelo custo médio e totais em
centavos. `backend/db/002-assets.sql` é um catálogo fictício para testes; não é
aplicado ao abrir o banco normal.

A área Perfil oferece exclusão da própria conta com confirmação da senha. A
API usa o usuário da sessão e remove a carteira, as operações e todas as sessões
na mesma transação. A conta compartilhada de pitch é protegida contra exclusão.

No frontend, o dashboard (`/`) busca `/api/wallet` e `/api/operations` e converte a
resposta com `lib/dashboard-adapter.ts`. O painel "Comprar ou vender" fica nas abas
Início e Carteira; após cada operação, saldo, posições e transações são recarregados.
O gráfico de histórico continua vazio porque o backend ainda não guarda preços ao longo
do tempo.

## Backend de cotações (brapi)

Use o backend Node.js 22 ou mais recente. Na raiz do repositório:

```powershell
npm.cmd --prefix backend ci
npm.cmd --prefix backend test
npm.cmd --prefix backend start
```

O servidor local escuta em `http://127.0.0.1:3000` por padrão. Use `PORT` para outra porta, `HOST` se precisar escutar em outro endereço, e `CORS_ORIGINS` (origens exatas separadas por vírgula) para autorizar uma interface hospedada fora do localhost. Antes de expor as rotas na internet, proteja o acesso para evitar consumo indevido da cota da brapi.

```powershell
Invoke-RestMethod http://127.0.0.1:3000/health
Invoke-RestMethod 'http://127.0.0.1:3000/api/quotes?symbols=PETR4,VALE3'
Invoke-RestMethod 'http://127.0.0.1:3000/api/history/PETR4?range=1mo&interval=1d'
Invoke-RestMethod 'http://127.0.0.1:3000/api/dividends?symbols=PETR4'
```

A resposta preserva o formato da API v2, como `results[0].data.regularMarketPrice` para o preço. O histórico usa `1mo` e `1d` se omitidos. Dividendos aceitam `startDate` e `endDate` no formato AAAA-MM-DD. Os ativos, as janelas e o número de tickers disponíveis numa chamada dependem do plano da brapi.

Os tickers públicos de teste funcionam sem chave. Para outros ativos, defina `BRAPI_API_KEY` no arquivo `.env` da raiz (use `.env.example` como referência) ou na variável de ambiente do processo. O nome legado `API_KEY` também é aceito. A chave é lida somente pelo backend. Não inclua a chave no frontend, no Git ou em mensagens. Se usar o script de diagnóstico Python separado, forneça a chave pela variável de ambiente, não pelo código.

Referência: [documentação da brapi](https://brapi.dev/docs). As rotas de cotações
continuam independentes do SQLite.

## Comunicação entre frontend e API

- **URL da API:** `frontend/.env` com `VITE_API_URL` (modelo em `frontend/.env.example`).
  Sem o arquivo, o frontend usa `http://127.0.0.1:3000`. O Vite só lê o `.env` ao iniciar:
  reinicie o `npm run dev` depois de alterar. Variáveis `VITE_` vão para o navegador, então
  nunca coloque chaves nelas (a `BRAPI_API_KEY` fica no `.env` da raiz, lido só pelo backend).
- **Cliente HTTP:** `frontend/src/lib/api/client.ts` é o único lugar que chama `fetch`.
  `request<T>(path, { method, body })` envia JSON, inclui o token da sessão e devolve o corpo.
- **Erros:** toda falha vira `ApiError` (`status` + `message`). O `message` vem do
  `{ "error": "..." }` do backend; sem resposta (backend desligado), o `status` é `0`.
  Use `errorMessage(error)` para exibir na tela. Consultas com erro 4xx não são repetidas.
- **Funções por recurso:** `frontend/src/lib/api/*.ts` (`health`, `auth`, `wallet`).
  Componentes chamam essas funções via React Query, nunca a URL direto.
- **CORS:** o backend já aceita qualquer porta de `localhost`/`127.0.0.1`. Para outra origem,
  defina `CORS_ORIGINS` no `.env` da raiz.

## Autenticação

- **Rotas:** `POST /api/auth/register` e `POST /api/auth/login` recebem
  `{ "username": "...", "password": "..." }` e devolvem `{ token, user }`.
  `GET /api/auth/me` e `POST /api/auth/logout` exigem `Authorization: Bearer <token>`.
- **Regras:** usuário com 3 a 32 caracteres (letras, números, `.`, `-`, `_`), sem diferenciar
  maiúsculas; senha com pelo menos 8 caracteres. Cada conta nova ganha uma carteira simulada
  com R$ 10.000,00.
- **Segurança:** senhas salvas com `scrypt` e sal; o token é salvo no banco apenas como hash
  SHA-256 e expira em 7 dias. O middleware preenche `req.user.id`, usado pelas rotas de
  operações. Login errado sempre responde "Usuário ou senha inválidos.".
- **Frontend:** `/login` e `/cadastro` usam `hooks/use-auth.ts`; o token fica no
  `localStorage` (`lib/api/session.ts`). O dashboard (`/`) é protegido por `RequireAuth`:
  sem sessão redireciona para `/login`, e um token expirado é descartado automaticamente.

## Integração com o backend

- Dashboard: adapte a resposta da API ao tipo `DashboardData` e passe os dados ao `DashboardScreen`. Sem dados, o painel exibe estados vazios. Retornos são frações: `0.05` significa 5%. O backend deve devolver só os dados da sessão autorizada.
- Login: a rota `/login` passa ao `LoginScreen` a função `authenticate`, que autentica na API e confirma a sessão antes de navegar. Sem `authenticate` (testes), a entrada fica desabilitada.
- Contas novas recebem saldo simulado; bancos antigos podem conter ativos fictícios persistidos.
