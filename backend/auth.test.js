const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { INITIAL_CASH_CENTS, ensureAuthSchema, hashPassword, verifyPassword } = require("./auth");
const { createApp } = require("./server");

function emptyDatabase() {
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  db.exec(readFileSync(join(__dirname, "db", "schema.sql"), "utf8"));
  db.exec(readFileSync(join(__dirname, "db", "001-users.sql"), "utf8"));
  ensureAuthSchema(db);
  db.prepare("INSERT INTO assets VALUES (?, ?, ?)").run("ATIVOA", "Ativo A", 1_250);
  return db;
}

async function startServer(t, options) {
  const fetchImpl = async () => Response.json({ results: [{ symbol: "ATIVOA", data: { regularMarketPrice: 12.5 } }] });
  const server = createApp({ token: "", corsOrigins: [], fetchImpl, ...options }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, { token, body, method = body ? "POST" : "GET" } = {}) =>
    fetch(base + path, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
}

test("hash de senha usa sal e confere só a senha correta", async () => {
  const first = await hashPassword("senha-segura");
  const second = await hashPassword("senha-segura");
  assert.notEqual(first, second);
  assert.ok(first.startsWith("scrypt$"));
  assert.equal(await verifyPassword("senha-segura", first), true);
  assert.equal(await verifyPassword("outra-senha", first), false);
  assert.equal(await verifyPassword("senha-segura", "test-hash"), false);
});

test("cadastro cria usuário, carteira e sessão; login, me e logout funcionam", async (t) => {
  const db = emptyDatabase();
  t.after(() => db.close());
  const api = await startServer(t, { database: db });

  const created = await api("/api/auth/register", { body: { username: " ana ", password: "senha-segura" } });
  assert.equal(created.status, 201);
  const { token, user } = await created.json();
  assert.equal(user.username, "ana");
  assert.ok(token.length >= 40);

  const stored = db.prepare("SELECT password_hash, wallet_id FROM users WHERE id = ?").get(user.id);
  assert.notEqual(stored.password_hash, "senha-segura");
  const wallet = db.prepare("SELECT * FROM wallets WHERE id = ?").get(stored.wallet_id);
  assert.equal(wallet.cash_balance_cents, INITIAL_CASH_CENTS);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE token_hash = ?").get(token).n, 0, "token não é salvo em texto");

  const me = await api("/api/auth/me", { token });
  assert.equal(me.status, 200);
  assert.deepEqual(await me.json(), { user });

  const duplicate = await api("/api/auth/register", { body: { username: "ANA", password: "outra-senha" } });
  assert.equal(duplicate.status, 409);

  const wrong = await api("/api/auth/login", { body: { username: "ana", password: "errada-123" } });
  assert.equal(wrong.status, 401);
  assert.deepEqual(await wrong.json(), { error: "Usuário ou senha inválidos." });
  const unknown = await api("/api/auth/login", { body: { username: "ninguem", password: "errada-123" } });
  assert.deepEqual(await unknown.json(), { error: "Usuário ou senha inválidos." });

  const login = await api("/api/auth/login", { body: { username: "Ana", password: "senha-segura" } });
  assert.equal(login.status, 200);
  const second = await login.json();
  assert.notEqual(second.token, token);

  const buy = await api("/api/operations/buy", { token: second.token, body: { ticker: "ATIVOA", quantity: 2 } });
  assert.equal(buy.status, 201);
  assert.equal((await buy.json()).balanceCents, INITIAL_CASH_CENTS - 2_500);

  const logout = await api("/api/auth/logout", { token: second.token, method: "POST" });
  assert.equal(logout.status, 204);
  assert.equal((await api("/api/auth/me", { token: second.token })).status, 401);
  assert.equal((await api("/api/auth/me", { token })).status, 200, "outras sessões continuam válidas");
});

test("valida entradas e recusa token ausente, inválido ou expirado", async (t) => {
  const db = emptyDatabase();
  t.after(() => db.close());
  let current = new Date("2026-11-28T12:00:00Z");
  const api = await startServer(t, { database: db, now: () => current });

  for (const body of [
    { username: "ab", password: "senha-segura" },
    { username: "nome com espaço", password: "senha-segura" },
    { username: "ana", password: "curta" },
    { username: "ana" },
  ]) {
    assert.equal((await api("/api/auth/register", { body })).status, 400, JSON.stringify(body));
  }

  assert.equal((await api("/api/auth/me")).status, 401);
  assert.equal((await api("/api/auth/me", { token: "x".repeat(43) })).status, 401);
  assert.equal((await api("/api/operations")).status, 401);

  const { token } = await (await api("/api/auth/register", { body: { username: "bia", password: "senha-segura" } })).json();
  assert.equal((await api("/api/auth/me", { token })).status, 200);
  current = new Date("2026-12-06T12:00:00Z");
  const expired = await api("/api/auth/me", { token });
  assert.equal(expired.status, 401);
  assert.deepEqual(await expired.json(), { error: "Sessão expirada. Entre novamente." });
});

test("exclusão só aceita senha e sessão do titular e elimina a conta e todas as sessões", async (t) => {
  const db = emptyDatabase();
  t.after(() => db.close());
  const api = await startServer(t, { database: db });
  const password = "senha-segura";
  const first = await (await api("/api/auth/register", { body: { username: "primeiro", password } })).json();
  const second = await (await api("/api/auth/register", { body: { username: "segundo", password: "senha-segunda" } })).json();
  const anotherSession = await (await api("/api/auth/login", { body: { username: "primeiro", password } })).json();
  const { wallet_id: ownWallet } = db.prepare("SELECT wallet_id FROM users WHERE id = ?").get(first.user.id);
  assert.equal((await api("/api/auth/me", { method: "DELETE", body: { password } })).status, 401);
  assert.equal((await api("/api/auth/me", { token: first.token, method: "DELETE", body: { password: "senha-segunda", userId: second.user.id } })).status, 403);
  assert.equal((await api("/api/operations/buy", { token: first.token, body: { ticker: "ATIVOA", quantity: 1 } })).status, 201);
  const isolated = await (await api("/api/wallet?userId=" + first.user.id, { token: second.token })).json();
  assert.deepEqual(isolated.positions, []);
  const ownMe = await api("/api/auth/me", { token: first.token });
  assert.equal(ownMe.headers.get("cache-control"), "no-store");
  assert.deepEqual(Object.keys((await ownMe.json()).user).sort(), ["id", "username"]);
  assert.equal((await api("/api/auth/me", { token: first.token, method: "DELETE", body: { password, userId: second.user.id } })).status, 204);
  assert.equal((await api("/api/wallet", { token: first.token })).status, 401);
  assert.equal((await api("/api/auth/me", { token: anotherSession.token })).status, 401);
  assert.equal((await api("/api/auth/login", { body: { username: "primeiro", password } })).status, 401);
  assert.equal((await api("/api/auth/me", { token: second.token })).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM wallets WHERE id = ?").get(ownWallet).n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM operations WHERE wallet_id = ?").get(ownWallet).n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?").get(first.user.id).n, 0);
});
