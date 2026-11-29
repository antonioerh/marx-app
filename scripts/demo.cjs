const { randomBytes } = require("node:crypto");
const { spawn, spawnSync } = require("node:child_process");
const { mkdtempSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { once } = require("node:events");
const { openDatabase } = require("../backend/db/connection");
const { createApp } = require("../backend/server");
const { executeOperation } = require("../backend/operations");

// Local-only preset: never imported or enabled by the regular server.
const host = "127.0.0.1";
const frontPort = Number(process.env.MARX_DEMO_FRONTEND_PORT || 5174);
const backPort = Number(process.env.MARX_DEMO_BACKEND_PORT || 3001);
if ([frontPort, backPort].some((port) => !Number.isInteger(port) || port < 1024 || port > 65535) || frontPort === backPort) {
  throw new Error("Escolha duas portas locais distintas entre 1024 e 65535.");
}
const examples = {
  DEMOALTA1: { name: "Exemplo em alta", buyPriceCents: 2_000, priceCents: 2_500, dailyPercent: 2 },
  DEMOBAIXA1: { name: "Exemplo em baixa", buyPriceCents: 2_400, priceCents: 2_000, dailyPercent: -1.5 },
  DEMOCDB1: { name: "CDB didático (sem juros)", priceCents: 100, dailyPercent: null },
};

async function main() {
  const root = join(__dirname, "..");
  const work = mkdtempSync(join(tmpdir(), "marx-demo-"));
  const dbPath = join(work, "pitch.sqlite");
  const init = spawnSync(process.execPath, [join(root, "backend", "db", "init.js")], {
    env: { ...process.env, DATABASE_PATH: dbPath },
    stdio: "inherit",
  });
  if (init.status !== 0) throw new Error("Could not initialize the isolated demo database.");
  const database = openDatabase(dbPath);
  const app = createApp({
    database, token: "", exposePitchCatalog: true, allowDeletion: false, baseUrl: "https://brapi.dev/api/",
    fetchImpl: async (url) => Response.json({
      results: url.searchParams.get("symbols").split(",").flatMap((symbol) => {
        if (!Object.hasOwn(examples, symbol)) return [];
        const data = examples[symbol];
        return [{ symbol, data: {
          shortName: data.name,
          regularMarketPrice: data.priceCents / 100,
          regularMarketChangePercent: data.dailyPercent,
        } }];
      }),
    }),
  });
  const server = app.listen(backPort, host);
  let frontend;
  let stopping = false;
  function stop() {
    if (stopping) return;
    stopping = true;
    frontend?.kill();
    server.close(() => database.close());
  }
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    await once(server, "listening");
    const base = "http://" + host + ":" + backPort;
    const username = "teste";
    const password = process.env.MARX_DEMO_PASSWORD || "Demo-" + randomBytes(8).toString("hex") + "!";
    const registration = await fetch(base + "/api/auth/register", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (!registration.ok) throw new Error("Could not create the demo account.");
    const { user } = await registration.json();
    database.prepare("UPDATE wallets SET initial_cash_cents = ?, cash_balance_cents = ? WHERE id = (SELECT wallet_id FROM users WHERE id = ?)")
      .run(100_000, 100_000, user.id);
    const addAsset = database.prepare("INSERT INTO assets (ticker, name, reference_price_cents) VALUES (?, ?, ?)");
    for (const [ticker, item] of Object.entries(examples)) {
      addAsset.run(ticker, item.name, item.priceCents);
      if (process.env.MARX_DEMO_SHOWCASE === "1" && item.buyPriceCents) {
        executeOperation(database, user.id, { ticker, quantity: 10 }, "BUY",
          { quote: { name: item.name, priceCents: item.buyPriceCents } });
      }
    }
    frontend = spawn(process.execPath, [
      join(root, "frontend", "node_modules", "vite", "bin", "vite.js"),
      "dev", "--host", host, "--port", String(frontPort), "--strictPort",
    ], {
      cwd: join(root, "frontend"),
      env: { ...process.env, VITE_API_URL: base, VITE_MARX_DEMO: "true" },
      stdio: "inherit",
    });
    frontend.once("error", (error) => { console.error(error.message); process.exitCode = 1; stop(); });
    frontend.once("exit", (code) => { if (!stopping) process.exitCode = code || 1; stop(); });
    console.log("DEMO LOCAL: http://" + host + ":" + frontPort + "/login");
    console.log("Usuario: " + username + " | Senha: " + password);
    console.log(process.env.MARX_DEMO_SHOWCASE === "1"
      ? "Capital inicial R$ 1.000; saldo R$ 560; patrimonio R$ 1.010; retorno +1%."
      : "Saldo inicial R$ 1.000; conta sem operacoes.");
  } catch (error) {
    stop();
    throw error;
  }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
