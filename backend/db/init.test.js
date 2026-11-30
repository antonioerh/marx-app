const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { DatabaseSync } = require("node:sqlite");

function fixture(t) {
  const dir = mkdtempSync(join(__dirname, ".init-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = ["init.js", "schema.sql", "001-users.sql"];
  for (const file of files) copyFileSync(join(__dirname, file), join(dir, file));
  const run = (...args) => spawnSync(process.execPath, [join(dir, "init.js"), ...args], { encoding: "utf8" });
  return { dir, files, run, local: join(dir, "marx-local.sqlite"), demo: join(dir, "marx-demo.sqlite") };
}

test("o inicializador cria só o banco vazio e não aceita dados de demonstração", (t) => {
  const { run, local, demo } = fixture(t);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(demo), false);
  const db = new DatabaseSync(local, { readOnly: true });
  try {
    for (const table of ["wallets", "assets", "operations", "users"]) {
      assert.equal(db.prepare("SELECT COUNT(*) AS total FROM " + table).get().total, 0);
    }
  } finally {
    db.close();
  }
  const invalid = run("--demo");
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /Uso:/);
  assert.equal(existsSync(demo), false);
});

test("reinicializar não altera um banco que já tem registros", (t) => {
  const { run, local } = fixture(t);
  const created = run();
  assert.equal(created.status, 0, created.stderr);
  const db = new DatabaseSync(local);
  try {
    const sql = readFileSync(join(__dirname, "test-fixtures", "seed-portfolio.sql"), "utf8");
    db.exec(sql);
    assert.equal(db.prepare("SELECT COUNT(*) AS total FROM operations").get().total, 3);
  } finally {
    db.close();
  }
  const original = readFileSync(local);
  const existing = run("--empty");
  assert.equal(existing.status, 0, existing.stderr);
  assert.deepEqual(readFileSync(local), original);
});

test("falha no SQL não deixa arquivo parcial e permite tentar de novo", (t) => {
  const { dir, files, run, local } = fixture(t);
  const migration = join(dir, "001-users.sql");
  writeFileSync(migration, "INVALID SQL;");
  assert.equal(run("--empty").status, 1);
  assert.equal(existsSync(local), false);
  assert.deepEqual(readdirSync(dir).sort(), files.sort());
  copyFileSync(join(__dirname, "001-users.sql"), migration);
  const retry = run("--empty");
  assert.equal(retry.status, 0, retry.stderr);
});

test("banco parcial pré-existente dá erro sem modificar o arquivo", (t) => {
  const { run, local } = fixture(t);
  const db = new DatabaseSync(local);
  db.exec("CREATE TABLE wallets (id TEXT PRIMARY KEY)");
  db.close();
  const original = readFileSync(local);
  const result = run("--empty");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /esquema incompleto/);
  assert.deepEqual(readFileSync(local), original);
});

test("DATABASE_PATH escolhe o mesmo arquivo usado pelo runtime", (t) => {
  const { dir, local } = fixture(t);
  const target = join(dir, "persistente.sqlite");
  const result = spawnSync(process.execPath, [join(dir, "init.js")], {
    encoding: "utf8", env: { ...process.env, DATABASE_PATH: target },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(target), true);
  assert.equal(existsSync(local), false);
});
