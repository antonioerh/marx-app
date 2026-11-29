const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { ensureAuthSchema } = require("./auth");
const { createApp } = require("./server");
const { buildPositions, ensureAssetCatalog, listAssets } = require("./wallet");

function database() {
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  db.exec(readFileSync(join(__dirname, "db", "schema.sql"), "utf8"));
  db.exec(readFileSync(join(__dirname, "db", "001-users.sql"), "utf8"));
  ensureAuthSchema(db);
  ensureAssetCatalog(db);
  return db;
}

async function startServer(t, db) {
  const fetchImpl = async (url) => Response.json({ results: url.searchParams.get("symbols").split(",").map((symbol) => {
    const asset = db.prepare("SELECT name, reference_price_cents FROM assets WHERE ticker = ?").get(symbol);
    return { symbol, data: { shortName: asset?.name, regularMarketPrice: asset?.reference_price_cents == null ? null : Number(asset.reference_price_cents) / 100, regularMarketChangePercent: -1.5 } };
  }) });
  const server = createApp({ token: "", corsOrigins: [], database: db, fetchImpl, exposePitchCatalog: true }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return async (path, { token, body } = {}) => {
    const response = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json() };
  };
}

test("catálogo é idempotente e não sobrescreve preços existentes", (t) => {
  const db = database();
  t.after(() => db.close());
  db.prepare("UPDATE assets SET reference_price_cents = 9999 WHERE ticker = 'ATIVOA'").run();
  ensureAssetCatalog(db);
  const assets = listAssets(db);
  assert.equal(assets.length, 5);
  assert.deepEqual(assets[0], { ticker: "ATIVOA", name: "Ativo A (fictício)", referencePriceCents: 9999 });
});

test("posições usam custo médio e vendas não mudam o preço médio", () => {
  const positions = buildPositions([
    { ticker: "X", side: "BUY", quantity: 10, unit_price_cents: 100, total_value_cents: 1000 },
    { ticker: "X", side: "BUY", quantity: 10, unit_price_cents: 200, total_value_cents: 2000 },
    { ticker: "X", side: "SELL", quantity: 5, unit_price_cents: 300, total_value_cents: 1500 },
    { ticker: "Y", side: "BUY", quantity: 2, unit_price_cents: 50, total_value_cents: 100 },
    { ticker: "Y", side: "SELL", quantity: 2, unit_price_cents: 60, total_value_cents: 120 },
  ]);
  assert.deepEqual(positions.get("X"), { quantity: 15, costCents: 2250 });
  assert.deepEqual(positions.get("Y"), { quantity: 0, costCents: 0 });
});

test("carteira reflete compra e venda feitas pela API", async (t) => {
  const db = database();
  t.after(() => db.close());
  const api = await startServer(t, db);

  assert.equal((await api("/api/assets")).status, 401);
  assert.equal((await api("/api/wallet")).status, 401);

  const { token } = (await api("/api/auth/register", { body: { username: "caio", password: "senha-segura" } })).body;
  assert.equal((await api("/api/assets", { token })).body.assets.length, 5);
  const empty = await api("/api/wallet", { token });
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.totals, { positionsValueCents: 0, equityCents: 1_000_000, returnFraction: 0 });
  assert.deepEqual(empty.body.positions, []);

  assert.equal((await api("/api/operations/buy", { token, body: { ticker: "ATIVOA", quantity: 10 } })).status, 201);
  assert.equal((await api("/api/operations/sell", { token, body: { ticker: "ATIVOA", quantity: 4 } })).status, 201);
  // Preço de referência sobe depois das operações: a carteira mostra o ganho.
  db.prepare("UPDATE assets SET reference_price_cents = 3000 WHERE ticker = 'ATIVOA'").run();

  const { body } = await api("/api/wallet", { token });
  assert.equal(body.wallet.cashBalanceCents, 1_000_000 - 24_000 + 9_600);
  assert.deepEqual(body.positions, [{
    ticker: "ATIVOA",
    name: "Ativo A (fictício)",
    quantity: 6,
    averagePriceCents: 2400,
    referencePriceCents: 3000,
    costCents: 14_400,
    marketValueCents: 18_000,
    returnFraction: 0.25,
    dailyChangeFraction: -0.015,
  }]);
  assert.equal(body.totals.equityCents, 985_600 + 18_000);

  db.prepare("UPDATE assets SET reference_price_cents = NULL WHERE ticker = 'ATIVOA'").run();
  const missingPrice = (await api("/api/wallet", { token })).body;
  assert.equal(missingPrice.positions[0].returnFraction, null);
  assert.equal(missingPrice.positions[0].dailyChangeFraction, null);
  assert.equal(missingPrice.totals.returnFraction, null);
  assert.equal(missingPrice.positions[0].marketValueCents, 14_400);

  const other = (await api("/api/auth/register", { body: { username: "duda", password: "senha-segura" } })).body;
  assert.deepEqual((await api("/api/wallet", { token: other.token })).body.positions, [], "cada usuário vê só a própria carteira");
});
