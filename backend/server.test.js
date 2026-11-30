const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { createApp, parseSymbols } = require("./server");

function financialDatabase() {
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  db.exec(readFileSync(join(__dirname, "db", "schema.sql"), "utf8"));
  db.exec(readFileSync(join(__dirname, "db", "001-users.sql"), "utf8"));
  db.prepare("INSERT INTO wallets VALUES (?, ?, ?, ?)").run("wallet-alice", "Alice", 10_000, 10_000);
  db.prepare("INSERT INTO wallets VALUES (?, ?, ?, ?)").run("wallet-bob", "Bob", 4_000, 4_000);
  db.prepare("INSERT INTO users (id, username, password_hash, wallet_id) VALUES (?, ?, ?, ?)")
    .run("alice", "alice", "test-hash", "wallet-alice");
  db.prepare("INSERT INTO users (id, username, password_hash, wallet_id) VALUES (?, ?, ?, ?)")
    .run("bob", "bob", "test-hash", "wallet-bob");
  db.prepare("INSERT INTO assets VALUES (?, ?, ?)").run("ATIVOA", "Ativo A", 1_250);
  return db;
}

async function localUrl(t, options = {}) {
  const fetchImpl = async () => Response.json({ results: [{ symbol: "ATIVOA", data: { regularMarketPrice: 12.5 } }] });
  const server = createApp({ baseUrl: "https://brapi.dev/api/", token: "", corsOrigins: [], fetchImpl, ...options }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  return `http://127.0.0.1:${server.address().port}`;
}

test("normaliza tickers e elimina duplicados", () => {
  assert.deepEqual(parseSymbols(" petr4,VALE3,petr4,^bvsp,../../etc "), ["PETR4", "VALE3", "^BVSP"]);
});

test("cotação é obtida no servidor e falha não executa operação", async (t) => {
  const database = financialDatabase();
  t.after(() => database.close());
  let price = 20;
  const url = await localUrl(t, {
    database,
    authenticate: (req, _res, next) => { req.user = { id: "alice" }; next(); },
    fetchImpl: async () => Response.json({ results: price === null ? [] : [{ symbol: "PETR4", data: { regularMarketPrice: price } }] }),
  });
  const lookup = await fetch(url + "/api/assets/quote?ticker=PETR4");
  assert.equal((await lookup.json()).referencePriceCents, 2000);
  price = 21;
  const trade = await fetch(url + "/api/operations/buy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ticker: "PETR4", quantity: 2 }) });
  assert.equal(trade.status, 201);
  assert.equal((await trade.json()).operation.totalValueCents, 4200);
  price = null;
  const failed = await fetch(url + "/api/operations/buy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ticker: "PETR4", quantity: 1 }) });
  assert.equal(failed.status, 409);
  const wallet = await (await fetch(url + "/api/wallet")).json();
  assert.equal(wallet.positions[0].returnFraction, null);
  assert.equal(wallet.wallet.cashBalanceCents, 5800);
});

test("rotas de compra e venda atualizam saldo, posição e histórico autenticados", async (t) => {
  const database = financialDatabase();
  t.after(() => database.close());
  const authenticate = (req, _res, next) => {
    req.user = { id: req.header("x-test-user") || "alice" };
    next();
  };
  let timestamp = Date.parse("2026-11-28T12:00:00.000Z");
  const now = () => new Date(timestamp += 1_000);
  const url = await localUrl(t, { database, authenticate, now });

  const purchase = await fetch(url + "/api/operations/buy", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticker: "ativoa", quantity: 4 }),
  });
  assert.equal(purchase.status, 201);
  const purchased = await purchase.json();
  assert.equal(purchased.balanceCents, 5_000);
  assert.equal(purchased.positionQuantity, 4);
  assert.equal(purchased.operation.totalValueCents, 5_000);

  const sale = await fetch(url + "/api/operations/sell", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticker: "ATIVOA", quantity: 1 }),
  });
  assert.equal(sale.status, 201);
  const sold = await sale.json();
  assert.equal(sold.balanceCents, 6_250);
  assert.equal(sold.positionQuantity, 3);

  const history = await fetch(url + "/api/operations");
  assert.equal(history.status, 200);
  const { operations } = await history.json();
  assert.equal(operations.length, 2);
  assert.equal(operations[0].type, "SELL");
  assert.equal(operations[1].type, "BUY");

  const bobHistory = await fetch(url + "/api/operations", { headers: { "x-test-user": "bob" } });
  assert.deepEqual((await bobHistory.json()).operations, []);
});

test("rotas recusam operações inválidas e não autenticadas sem movimentação parcial", async (t) => {
  const database = financialDatabase();
  t.after(() => database.close());
  const url = await localUrl(t, {
    database,
    authenticate: (req, _res, next) => { req.user = { id: "alice" }; next(); },
  });

  for (const body of [
    { ticker: "ATIVOA", quantity: 0 },
    { ticker: "ATIVOA", quantity: 1.5 },
    { ticker: "ATIVOA", quantity: 9 },
  ]) {
    const response = await fetch(url + "/api/operations/buy", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    assert.ok([400, 409].includes(response.status));
  }
  const unavailableSale = await fetch(url + "/api/operations/sell", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticker: "ATIVOA", quantity: 1 }),
  });
  assert.equal(unavailableSale.status, 409);
  assert.equal(database.prepare("SELECT cash_balance_cents FROM wallets WHERE id = 'wallet-alice'").get().cash_balance_cents, 10_000);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM operations").get().count, 0);

  const noAuthUrl = await localUrl(t, { database });
  const unauthenticated = await fetch(noAuthUrl + "/api/operations");
  assert.equal(unauthenticated.status, 401);
});

test("as três rotas usam os caminhos e parâmetros v2; a chave nunca aparece na resposta", async (t) => {
  const calls = [];
  const body = { results: [{ symbol: "PETR4", data: { regularMarketPrice: 42 } }] };
  const url = await localUrl(t, {
    token: "test-key-not-real",
    fetchImpl: async (upstream, options) => {
      calls.push([upstream.pathname, Object.fromEntries(upstream.searchParams), options.headers.Authorization, options.redirect]);
      return Response.json(body);
    },
  });
  for (const route of ["/api/quotes?symbols=petr4,VALE3,petr4", "/api/history/petr4", "/api/dividends?symbols=PETR4&startDate=2026-01-01&endDate=2026-02-28"]) {
    const response = await fetch(url + route);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), body);
  }
  assert.deepEqual(calls, [
    ["/api/v2/stocks/quote", { symbols: "PETR4,VALE3" }, "Bearer test-key-not-real", "error"],
    ["/api/v2/stocks/historical", { symbols: "PETR4", range: "1mo", interval: "1d" }, "Bearer test-key-not-real", "error"],
    ["/api/v2/stocks/dividends", { symbols: "PETR4", startDate: "2026-01-01", endDate: "2026-02-28" }, "Bearer test-key-not-real", "error"],
  ]);
});

test("rejeita entrada inválida sem consultar o provedor", async (t) => {
  let calls = 0;
  const url = await localUrl(t, { fetchImpl: async () => { calls++; return Response.json({ results: [] }); } });
  for (const route of ["/api/quotes", "/api/quotes?symbols=PETR4,foo/bar", "/api/history/PETR4,VALE3",
    "/api/history/PETR4?range=invalid", "/api/dividends?symbols=PETR4&startDate=2026-02-30",
    "/api/dividends?symbols=PETR4&startDate=2026-03-01&endDate=2026-02-28"]) {
    assert.equal((await fetch(url + route)).status, 400, route);
  }
  assert.equal(calls, 0);
});

test("trata limite, erro de credencial, resposta inválida e timeout", async (t) => {
  const outputs = [
    () => Response.json({ message: "detail-to-hide" }, { status: 429 }),
    () => Response.json({ message: "detail-to-hide" }, { status: 401 }),
    () => new Response("not-json"),
    () => Response.json({ unexpected: true }),
    () => { throw new DOMException("detail-to-hide", "TimeoutError"); },
    () => { throw new TypeError("detail-to-hide"); },
  ];
  const url = await localUrl(t, { fetchImpl: async () => outputs.shift()() });
  for (const expected of [429, 502, 502, 502, 504, 503]) {
    const response = await fetch(url + "/api/quotes?symbols=PETR4");
    assert.equal(response.status, expected);
    const { error } = await response.json();
    assert.ok(error);
    assert.doesNotMatch(error, /detail-to-hide/);
  }
});

test("não envia a chave a um host alternativo nem libera CORS para qualquer site", async (t) => {
  const url = await localUrl(t, {
    baseUrl: "https://example.test/api", token: "test-key-not-real",
    fetchImpl: async (_url, { headers }) => {
      assert.equal(headers.Authorization, undefined);
      return Response.json({ results: [] });
    },
  });
  for (const origin of ["http://localhost:5173", "https://unrelated.example"]) {
    const response = await fetch(url + "/api/quotes?symbols=PETR4", { headers: { Origin: origin } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin.includes("localhost") ? origin : null);
  }
});

test("timeout após receber os cabeçalhos também retorna 504", async (t) => {
  const url = await localUrl(t, {
    fetchImpl: async () => ({
      ok: true,
      json: async () => { throw new DOMException("network detail", "AbortError"); },
    }),
  });
  const response = await fetch(url + "/api/quotes?symbols=PETR4");
  assert.equal(response.status, 504);
  assert.doesNotMatch((await response.json()).error, /network detail/);
});
