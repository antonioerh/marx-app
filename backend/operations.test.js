const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { migrateDatabase } = require("./db/migrate");
const { executeOperation, listOperations } = require("./operations");

const schema = readFileSync(join(__dirname, "db", "schema.sql"), "utf8");
const users = readFileSync(join(__dirname, "db", "001-users.sql"), "utf8");

function makeDatabase({ aliceBalance = 10_000, bobBalance = 7_000 } = {}) {
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  db.exec(schema);
  db.exec(users);
  db.prepare("INSERT INTO wallets VALUES (?, ?, ?, ?)").run("wallet-alice", "Alice", aliceBalance, aliceBalance);
  db.prepare("INSERT INTO wallets VALUES (?, ?, ?, ?)").run("wallet-bob", "Bob", bobBalance, bobBalance);
  db.prepare("INSERT INTO users (id, username, password_hash, wallet_id) VALUES (?, ?, ?, ?)")
    .run("alice", "alice", "test-hash", "wallet-alice");
  db.prepare("INSERT INTO users (id, username, password_hash, wallet_id) VALUES (?, ?, ?, ?)")
    .run("bob", "bob", "test-hash", "wallet-bob");
  db.prepare("INSERT INTO assets VALUES (?, ?, ?)").run("ATIVOA", "Ativo A", 1_250);
  db.prepare("INSERT INTO assets VALUES (?, ?, ?)").run("SEMPRECO", "Sem preço", null);
  return db;
}

function walletBalance(db, walletId = "wallet-alice") {
  return db.prepare("SELECT cash_balance_cents FROM wallets WHERE id = ?").get(walletId).cash_balance_cents;
}

function operationCount(db, walletId = "wallet-alice") {
  return db.prepare("SELECT COUNT(*) AS count FROM operations WHERE wallet_id = ?").get(walletId).count;
}

test("compra debita o saldo, aumenta a posição e grava o valor total", (t) => {
  const db = makeDatabase();
  t.after(() => db.close());

  const result = executeOperation(db, "alice", { ticker: "ativoa", quantity: 3 }, "BUY", {
    id: "buy-1",
    now: () => new Date("2026-11-28T12:00:00.000Z"),
  });

  assert.equal(result.balanceCents, 6_250);
  assert.equal(result.positionQuantity, 3);
  assert.deepEqual(result.operation, {
    id: "buy-1",
    type: "BUY",
    asset: "ATIVOA",
    quantity: 3,
    unitPriceCents: 1_250,
    totalValueCents: 3_750,
    institution: "XP",
    executedAt: "2026-11-28T12:00:00.000Z",
  });
  assert.equal(walletBalance(db), 6_250);
  assert.equal(operationCount(db), 1);
});

test("compra sem saldo suficiente não altera saldo nem histórico", (t) => {
  const db = makeDatabase({ aliceBalance: 2_000 });
  t.after(() => db.close());

  assert.throws(() => executeOperation(db, "alice", { ticker: "ATIVOA", quantity: 2 }, "BUY"), { status: 409 });
  assert.equal(walletBalance(db), 2_000);
  assert.equal(operationCount(db), 0);
});

test("venda credita o saldo e reduz a posição", (t) => {
  const db = makeDatabase({ aliceBalance: 5_000 });
  t.after(() => db.close());
  db.prepare(`
    INSERT INTO operations (id, wallet_id, ticker, side, quantity, unit_price_cents, total_value_cents, executed_at)
    VALUES (?, ?, ?, 'BUY', ?, ?, ?, ?)
  `).run("buy-existing", "wallet-alice", "ATIVOA", 5, 1_000, 5_000, "2026-11-27T12:00:00.000Z");

  const result = executeOperation(db, "alice", { ticker: "ATIVOA", quantity: 2 }, "SELL", {
    id: "sell-1",
    now: () => new Date("2026-11-28T12:00:00.000Z"),
  });

  assert.equal(result.balanceCents, 7_500);
  assert.equal(result.positionQuantity, 3);
  assert.equal(result.operation.type, "SELL");
  assert.equal(result.operation.totalValueCents, 2_500);
  assert.equal(operationCount(db), 2);
});

test("venda de quantidade indisponível não altera saldo nem histórico", (t) => {
  const db = makeDatabase();
  t.after(() => db.close());

  assert.throws(() => executeOperation(db, "alice", { ticker: "ATIVOA", quantity: 1 }, "SELL"), { status: 409 });
  assert.equal(walletBalance(db), 10_000);
  assert.equal(operationCount(db), 0);
});

test("valida ticker, quantidade, ativo e preço sem alterações parciais", (t) => {
  const db = makeDatabase();
  t.after(() => db.close());
  const invalidInputs = [
    { ticker: "ATIVOA", quantity: 0 },
    { ticker: "ATIVOA", quantity: -1 },
    { ticker: "ATIVOA", quantity: 1.5 },
    { ticker: "../../db", quantity: 1 },
    { ticker: "ATIVOA", quantity: "1" },
  ];

  for (const input of invalidInputs) {
    assert.throws(() => executeOperation(db, "alice", input, "BUY"), { status: 400 });
  }
  assert.throws(() => executeOperation(db, "alice", { ticker: "INEXISTENTE", quantity: 1 }, "BUY"), { status: 404 });
  assert.throws(() => executeOperation(db, "alice", { ticker: "SEMPRECO", quantity: 1 }, "BUY"), { status: 409 });
  assert.equal(walletBalance(db), 10_000);
  assert.equal(operationCount(db), 0);
});

test("histórico é isolado por usuário e ordenado do mais recente ao mais antigo", (t) => {
  const db = makeDatabase();
  t.after(() => db.close());
  executeOperation(db, "alice", { ticker: "ATIVOA", quantity: 1 }, "BUY", {
    id: "alice-old", now: () => new Date("2026-11-27T12:00:00.000Z"),
  });
  executeOperation(db, "alice", { ticker: "ATIVOA", quantity: 1 }, "BUY", {
    id: "alice-new", now: () => new Date("2026-11-28T12:00:00.000Z"),
  });
  executeOperation(db, "bob", { ticker: "ATIVOA", quantity: 1 }, "BUY", {
    id: "bob-only", now: () => new Date("2026-11-29T12:00:00.000Z"),
  });

  assert.deepEqual(listOperations(db, "alice").map(({ id }) => id), ["alice-new", "alice-old"]);
  assert.deepEqual(listOperations(db, "bob").map(({ id }) => id), ["bob-only"]);
});

test("operações e valores totais continuam disponíveis após reabrir o SQLite", (t) => {
  const directory = mkdtempSync(join(__dirname, ".operations-test-"));
  const databasePath = join(directory, "test.sqlite");
  let db;
  try {
    db = new DatabaseSync(databasePath, { enableForeignKeyConstraints: true });
    db.exec(schema);
    db.exec(users);
    db.prepare("INSERT INTO wallets VALUES (?, ?, ?, ?)").run("wallet-alice", "Alice", 10_000, 10_000);
    db.prepare("INSERT INTO users (id, username, password_hash, wallet_id) VALUES (?, ?, ?, ?)")
      .run("alice", "alice", "test-hash", "wallet-alice");
    db.prepare("INSERT INTO assets VALUES (?, ?, ?)").run("ATIVOA", "Ativo A", 1_250);
    executeOperation(db, "alice", { ticker: "ATIVOA", quantity: 2 }, "BUY", { id: "persistent-buy" });
    db.close();

    db = new DatabaseSync(databasePath, { enableForeignKeyConstraints: true });
    migrateDatabase(db);
    assert.equal(walletBalance(db), 7_500);
    assert.equal(listOperations(db, "alice")[0].totalValueCents, 2_500);
  } finally {
    db?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("migração preenche o valor total das operações existentes sem apagá-las", (t) => {
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  t.after(() => db.close());
  db.exec(schema.replace(/    total_value_cents INTEGER NOT NULL CHECK \(total_value_cents > 0\),\r?\n/, ""));
  db.exec(users);
  db.prepare("INSERT INTO wallets VALUES (?, ?, ?, ?)").run("wallet-alice", "Alice", 10_000, 8_000);
  db.prepare("INSERT INTO users (id, username, password_hash, wallet_id) VALUES (?, ?, ?, ?)")
    .run("alice", "alice", "test-hash", "wallet-alice");
  db.prepare("INSERT INTO assets VALUES (?, ?, ?)").run("ATIVOA", "Ativo A", 1_250);
  db.prepare(`
    INSERT INTO operations (id, wallet_id, ticker, side, quantity, unit_price_cents, executed_at)
    VALUES (?, ?, ?, 'BUY', ?, ?, ?)
  `).run("old-buy", "wallet-alice", "ATIVOA", 2, 1_000, "2026-11-27T12:00:00.000Z");

  migrateDatabase(db);

  assert.equal(db.prepare("SELECT total_value_cents FROM operations WHERE id = ?").get("old-buy").total_value_cents, 2_000);
  assert.equal(operationCount(db), 1);
});

test("migração coloca operações antigas na XP e cria a tabela de CDB", (t) => {
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  t.after(() => db.close());
  const oldSchema = schema
    .replace(/,\r?\n    institution TEXT NOT NULL DEFAULT 'XP'/, "")
    .replace(/-- Aplicações e resgates em CDB[\s\S]*?ON fixed_income_operations \(wallet_id, executed_at, id\);\r?\n/, "");
  assert.ok(!oldSchema.includes("institution"));
  db.exec(oldSchema);
  db.exec(users);
  db.prepare("INSERT INTO wallets VALUES (?, ?, ?, ?)").run("wallet-alice", "Alice", 10_000, 8_000);
  db.prepare("INSERT INTO users (id, username, password_hash, wallet_id) VALUES (?, ?, ?, ?)")
    .run("alice", "alice", "test-hash", "wallet-alice");
  db.prepare("INSERT INTO assets VALUES (?, ?, ?)").run("ATIVOA", "Ativo A", 1_000);
  db.prepare(`
    INSERT INTO operations (id, wallet_id, ticker, side, quantity, unit_price_cents, total_value_cents, executed_at)
    VALUES ('old-buy', 'wallet-alice', 'ATIVOA', 'BUY', 2, 1000, 2000, '2026-11-27T12:00:00.000Z')
  `).run();

  migrateDatabase(db);
  migrateDatabase(db);

  assert.equal(listOperations(db, "alice")[0].institution, "XP");
  const sale = executeOperation(db, "alice", { ticker: "ATIVOA", quantity: 2, institution: "XP" }, "SELL");
  assert.equal(sale.positionQuantity, 0);
});
