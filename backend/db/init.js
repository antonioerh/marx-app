const { existsSync, linkSync, mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const REQUIRED_TABLES = ["wallets", "assets", "operations", "users"];

function verifySchema(db) {
  const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map(({ name }) => name));
  const missing = REQUIRED_TABLES.filter((table) => !tables.has(table));
  if (missing.length > 0) {
    throw new Error("Banco com esquema incompleto; tabelas ausentes: " + missing.join(", ") + ". O arquivo não foi alterado.");
  }
}

function verifyExisting(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    verifySchema(db);
  } finally {
    db.close();
  }
  console.log("Banco já existe; nenhum dado foi alterado:", dbPath);
}

function main(args) {
  if (args.length > 1 || (args.length === 1 && !["--empty", "--demo"].includes(args[0]))) {
    throw new Error("Uso: node backend/db/init.js [--empty | --demo]");
  }

  const demo = args.includes("--demo");
  const filename = demo ? "marx-demo.sqlite" : "marx-local.sqlite";
  const dbPath = join(__dirname, filename);
  if (existsSync(dbPath)) return verifyExisting(dbPath);

  const files = ["schema.sql", "001-users.sql", ...(demo ? ["seed-demo.sql"] : [])];
  const tempDir = mkdtempSync(join(__dirname, ".init-"));
  const tempPath = join(tempDir, filename);
  try {
    const db = new DatabaseSync(tempPath, { enableForeignKeyConstraints: true });
    try {
      for (const file of files) db.exec(readFileSync(join(__dirname, file), "utf8"));
      verifySchema(db);
      const check = db.prepare("PRAGMA integrity_check").get();
      if (check.integrity_check !== "ok" || db.prepare("PRAGMA foreign_key_check").all().length > 0) {
        throw new Error("O SQLite encontrou problemas de integridade.");
      }
    } finally {
      db.close();
    }

    // Publish only a complete file, without replacing a concurrent initializer's result.
    try {
      linkSync(tempPath, dbPath);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      return verifyExisting(dbPath);
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
  console.log("Banco criado:", dbPath);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error("Não foi possível inicializar o banco:", error.message);
  process.exitCode = 1;
}
