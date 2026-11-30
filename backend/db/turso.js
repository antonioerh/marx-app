const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const Database = require("libsql");
const { ensureAuthSchema, registerUser } = require("../auth");
const { installPitchAssets } = require("../pitch");
const { ensureInvestmentSchema } = require("./migrate");

function openTurso(env = process.env) {
  const url = env.TURSO_DATABASE_URL;
  const token = env.TURSO_AUTH_TOKEN;
  if (!url || !token) throw new Error("Configure TURSO_DATABASE_URL e TURSO_AUTH_TOKEN no backend.");
  const endpoint = new URL(url);
  if (!["libsql:", "https:"].includes(endpoint.protocol) || endpoint.searchParams.has("tls") || endpoint.username || endpoint.password) {
    throw new Error("Use uma URL Turso segura (libsql:// ou https://).");
  }
  return new Database(endpoint.href, { authToken: token, defaultQueryTimeout: 8_000 });
}

function tableExists(db, name) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").get(name));
}

function assertDatabaseMode(db, pitch) {
  if (!tableExists(db, "users") || !tableExists(db, "sessions") || tableExists(db, "marx_pitch_mode") !== pitch) {
    throw new Error("Banco Turso não inicializado ou modo de publicação incompatível.");
  }
}

async function initializeTurso(db, { pitch = false, password } = {}) {
  const initialized = tableExists(db, "users");
  if (tableExists(db, "marx_pitch_mode") && !pitch) {
    throw new Error("Este é um banco dedicado à demonstração.");
  }
  if (pitch && initialized && !tableExists(db, "marx_pitch_mode")) {
    throw new Error("Use um banco novo e exclusivo para a demonstração.");
  }
  if (pitch && !tableExists(db, "marx_pitch_mode") && !password) {
    throw new Error("Defina MARX_PITCH_PASSWORD para criar o usuário teste.");
  }
  db.exec("PRAGMA foreign_keys = ON");
  // Initialize only an empty database or resume one initialized by this script.
  // Remove each local script's transaction wrapper; the remote DB owns a single transaction.
  db.transaction(() => {
    for (const name of ["schema.sql", "001-users.sql"]) {
      const schema = readFileSync(join(__dirname, name), "utf8")
        .replace(/^\s*(?:PRAGMA foreign_keys = ON|BEGIN IMMEDIATE|COMMIT);\s*$/gm, "");
      db.exec(schema);
    }
    ensureAuthSchema(db);
    ensureInvestmentSchema(db);
    if (pitch) {
      db.exec("CREATE TABLE IF NOT EXISTS marx_pitch_mode (version INTEGER PRIMARY KEY) STRICT");
      installPitchAssets(db);
    }
  }).immediate();
  if (pitch && !db.prepare("SELECT 1 FROM users WHERE username = 'teste'").get()) {
    if (!password) throw new Error("Defina MARX_PITCH_PASSWORD para criar o usuário teste.");
    await registerUser(db, { username: "teste", password }, { initialCashCents: 100_000, issueSession: false });
    return "created";
  }
  return "verified";
}

if (require.main === module) {
  require("dotenv").config({ quiet: true });
  (async () => {
    const db = openTurso();
    try {
      const mode = await initializeTurso(db, {
        pitch: process.env.MARX_PITCH_DEMO === "1",
        password: process.env.MARX_PITCH_PASSWORD,
      });
      console.log(mode === "created" ? "Demonstração inicializada: usuário teste, R$ 1.000 disponíveis." : "Banco Turso inicializado/verificado. Nenhum usuário existente foi alterado.");
    } finally { db.close(); }
  })().catch(() => {
    console.error("Não foi possível inicializar o Turso. Confira a URL, a permissão do token, o modo e a senha de criação; em modo pitch, use um banco exclusivo.");
    process.exitCode = 1;
  });
}

module.exports = { assertDatabaseMode, initializeTurso, openTurso };
