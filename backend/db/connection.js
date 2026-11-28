const { existsSync } = require("node:fs");
const { resolve } = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { migrateDatabase } = require("./migrate");
const { ensureAuthSchema } = require("../auth");
const { ensureAssetCatalog } = require("../wallet");

const DEFAULT_DATABASE_PATH = resolve(__dirname, "marx-local.sqlite");

function openDatabase(databasePath = process.env.DATABASE_PATH || DEFAULT_DATABASE_PATH) {
  const absolutePath = resolve(databasePath);
  if (!existsSync(absolutePath)) {
    throw new Error(`Banco SQLite não encontrado em ${absolutePath}. Execute npm run db:init primeiro.`);
  }

  const db = new DatabaseSync(absolutePath, { enableForeignKeyConstraints: true });
  try {
    db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    migrateDatabase(db);
    ensureAuthSchema(db);
    ensureAssetCatalog(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

module.exports = { DEFAULT_DATABASE_PATH, openDatabase };
