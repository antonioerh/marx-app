const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { once } = require("node:events");
const Database = require("libsql");
const { initializeTurso, assertDatabaseMode } = require("./turso");
const { createApp } = require("../server");
const { pitchQuotes } = require("../pitch");

test("libSQL: demo começa com R$ 1.000, grava operações e preserva a conta no próximo boot", async (t) => {
  const file = join(mkdtempSync(join(tmpdir(), "marx-libsql-")), "demo.sqlite");
  const db = new Database(file);
  const password = "senha-teste-local-123";
  assert.equal(await initializeTurso(db, { pitch: true, password }), "created");
  assertDatabaseMode(db, true);
  assert.throws(() => assertDatabaseMode(db, false), /modo/);
  const app = createApp({ database: db, token: "", fetchImpl: pitchQuotes, exposePitchCatalog: true, allowRegistration: false, allowDeletion: false });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });
  const base = "http://127.0.0.1:" + server.address().port;
  async function api(path, { method = "GET", body, token } = {}) {
    return fetch(base + path, { method, body: body && JSON.stringify(body), headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: "Bearer " + token } : {}),
    } });
  }
  assert.equal((await api("/api/wallet")).status, 401);
  assert.equal((await api("/api/auth/register", { method: "POST", body: { username: "outro", password } })).status, 403);
  const login = await api("/api/auth/login", { method: "POST", body: { username: "teste", password } });
  assert.equal(login.status, 200);
  const { token } = await login.json();
  const before = await (await api("/api/wallet", { token })).json();
  assert.equal(before.wallet.cashBalanceCents, 100_000);
  assert.deepEqual(before.positions, []);
  for (const [ticker, quantity] of [["DEMOALTA1", 4], ["DEMOBAIXA1", 10], ["DEMOCDB1", 500]]) {
    assert.equal((await api("/api/operations/buy", { method: "POST", token, body: { ticker, quantity } })).status, 201);
  }
  const overdrawn = await api("/api/operations/buy", { method: "POST", token, body: { ticker: "DEMOCDB1", quantity: 999 } });
  assert.equal(overdrawn.status, 409);
  const wallet = await (await api("/api/wallet", { token })).json();
  assert.equal(wallet.wallet.cashBalanceCents, 20_000);
  assert.equal(wallet.totals.equityCents, 100_000);
  assert.equal(wallet.positions.length, 3);
  assert.equal((await api("/api/auth/me", { token, method: "DELETE", body: { password } })).status, 403);
  assert.equal(await initializeTurso(db, { pitch: true }), "verified");
  const otherConnection = new Database(file);
  try {
    assert.equal(otherConnection.prepare("SELECT cash_balance_cents FROM wallets").get().cash_balance_cents, 20_000);
    assert.equal(otherConnection.prepare("SELECT COUNT(*) AS n FROM operations").get().n, 3);
  } finally { otherConnection.close(); }
});

test("inicialização se recusa a converter um banco normal em banco de demonstração", async () => {
  const db = new Database(":memory:");
  try {
    await initializeTurso(db);
    assertDatabaseMode(db, false);
    await assert.rejects(initializeTurso(db, { pitch: true, password: "demo-teste-123" }), /banco novo/);
    assertDatabaseMode(db, false);
  } finally { db.close(); }
});
