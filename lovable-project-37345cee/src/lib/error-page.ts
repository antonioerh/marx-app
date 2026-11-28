/** HTML estático de fallback quando a renderização no servidor falha. */
export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Erro — MARX</title>
    <style>
      :root { color-scheme: light dark; }
      body {
        margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
        font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
        background: #0b0b0c; color: #f4f4f5; padding: 16px;
      }
      @media (prefers-color-scheme: light) { body { background: #ffffff; color: #18181b; } }
      main { max-width: 28rem; text-align: center; }
      h1 { font-size: 1.25rem; margin: 0 0 .5rem; }
      p { margin: 0 0 1.5rem; opacity: .7; font-size: .875rem; }
      a { display: inline-block; padding: .5rem 1rem; border-radius: .375rem;
          background: currentColor; text-decoration: none; }
      a span { color: #0b0b0c; }
      @media (prefers-color-scheme: light) { a span { color: #ffffff; } }
    </style>
  </head>
  <body>
    <main>
      <h1>Esta página não carregou</h1>
      <p>Algo deu errado do nosso lado. Tente recarregar ou volte para o início.</p>
      <a href="/"><span>Voltar ao início</span></a>
    </main>
  </body>
</html>`;
}
