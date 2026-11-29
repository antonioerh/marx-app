# Publicação manual: Vercel + Turso

O repositório usa dois projetos Vercel (mesmo Git, raízes diferentes). Nenhum
serviço precisa ser provisionado para os testes locais. Para um pitch acadêmico
não comercial, selecione somente Vercel Hobby e Turso Free, dentro dos limites
dos planos. Confirme os planos no painel antes de publicar.

## 1. Banco de demonstração

Crie no Turso um banco libSQL **novo e exclusivo para o pitch**. Copie sua URL
`libsql://...` e crie um token de acesso a esse banco. Não use o banco local nem
reutilize um banco normal. Gere uma senha aleatória provisória para o usuário
`teste` e compartilhe só com quem deve apresentar ou avaliar.

Na raiz do checkout, no PowerShell com Node 24:

```powershell
npm.cmd --prefix backend ci
$env:TURSO_DATABASE_URL = Read-Host 'URL libsql do banco de demo'
$env:TURSO_AUTH_TOKEN = Read-Host 'Token Turso' -MaskInput
$env:MARX_PITCH_DEMO = '1'
$env:MARX_PITCH_PASSWORD = Read-Host 'Senha temporária da conta teste' -MaskInput
npm.cmd --prefix backend run db:turso:init
Remove-Item Env:MARX_PITCH_PASSWORD, Env:TURSO_AUTH_TOKEN, Env:TURSO_DATABASE_URL, Env:MARX_PITCH_DEMO
```

A inicialização é idempotente: não reseta operações nem muda a senha de uma
conta existente. Para ensaiar antes da avaliação, use `npm.cmd run demo`
localmente ou um banco de ensaio, evitando gastar o saldo do banco da professora.
A conta publicada é uma conta compartilhável para o pitch, não é isolada por
visitante; envie a senha em privado, não no slide aberto, e retire o acesso
após o evento. Cadastro e exclusão ficam bloqueados nesse modo.

## 2. Projeto da API

- No próprio acesso da equipe, importe o repositório na Vercel. Use Root
  Directory `backend`, Express e Node.js **24.x**. Não configure saída estática.
- Adicione `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` e `MARX_PITCH_DEMO=1`. Não
  adicione `MARX_PITCH_PASSWORD` ao deploy, ao frontend, a logs ou ao Git.
- Configure `CORS_ORIGINS` com a origem HTTPS exata do frontend (sem barra final).
  Se a URL do frontend ainda não existir, publique a API primeiro e atualize
  essa variável depois, redeployando a API.
- Publique. Abra `https://<api>.vercel.app/health`; deve responder com
  `{"status":"ok"}`. Um 503 significa que a função não conseguiu abrir ou
  validar o banco. Confira URL, token e modo antes de tentar de novo.

## 3. Projeto do site

- Importe o mesmo repositório como projeto separado com Root Directory
  `frontend`, framework **TanStack Start** e Node.js **24.x**. Use o build
  padrão `npm run build` e deixe a saída controlada pelo Nitro/Vercel, sem
  configurar `dist`.
- Defina `VITE_API_URL=https://<api>.vercel.app` e
  `VITE_MARX_DEMO=true` antes de publicar. Variáveis `VITE_*` são públicas;
  só entra nelas configuração que o navegador pode receber.
- O link do slide é `https://<site>.vercel.app/login`. Use o domínio do deploy
  de produção e garanta acesso externo, sem exigir login na própria Vercel.

## 4. Conferir antes de colocar o link no slide

1. Abra o link em aba anônima. Confirme que aparece o login da aplicação, não
   uma tela de login da Vercel, e entre com `teste` e a senha privada.
2. Verifique saldo de R$ 1.000. A demo usa exemplos didáticos: 4 unidades de
   `DEMOALTA1` (R$ 100), 10 de `DEMOBAIXA1` (R$ 200) e 500 de `DEMOCDB1`
   (R$ 500). O CDB é um exemplo a valor fixo, sem juros/CDI ou impostos reais.
3. O saldo restante deve ser R$ 200 e o patrimônio R$ 1.000. Recarregue e
   confirme que as posições e operações persistiram. Use um banco de ensaio
   se quiser manter o saldo da conta de avaliação em R$ 1.000.
4. Se o browser mostrar erro de rede, confira origem em `CORS_ORIGINS` na API
   e a URL no **build** do frontend. Não coloque a URL da API no slide.

## Publicar sem modo pitch

Use outro banco Turso, inicialize sem `MARX_PITCH_DEMO`, não use
`VITE_MARX_DEMO` e configure `BRAPI_API_KEY` no **backend**, se necessária
para os tickers e limites desejados. Esse modo habilita cadastro e exclusão
pelo titular, usa preços da brapi e não carrega ativos fictícios. As operações
continuam simuladas. Sem histórico de patrimônio, o painel não exibe gráfico/
filtros de período; notificações sem fonte persistida também não aparecem.
