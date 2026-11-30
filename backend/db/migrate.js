const REQUIRED_TABLES = ["wallets", "assets", "operations", "users"];

function migrateDatabase(db) {
  const tables = new Set(
    db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map(({ name }) => name),
  );
  const missing = REQUIRED_TABLES.filter((table) => !tables.has(table));
  if (missing.length) {
    throw new Error("Banco com esquema incompleto; tabelas ausentes: " + missing.join(", "));
  }

  const columns = new Set(db.prepare("PRAGMA table_info(operations)").all().map(({ name }) => name));
  if (!columns.has("total_value_cents")) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const lockedColumns = new Set(db.prepare("PRAGMA table_info(operations)").all().map(({ name }) => name));
      if (!lockedColumns.has("total_value_cents")) {
        db.exec(`
          ALTER TABLE operations
            ADD COLUMN total_value_cents INTEGER NOT NULL DEFAULT 0
            CHECK (total_value_cents >= 0);
          UPDATE operations
            SET total_value_cents = quantity * unit_price_cents
            WHERE total_value_cents = 0;
        `);
      }
      db.exec("COMMIT");
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* The transaction may already be closed. */ }
      throw error;
    }
  }
  ensureInvestmentSchema(db);
}

function operationColumns(db) {
  return new Set(db.prepare("PRAGMA table_info(operations)").all().map(({ name }) => name));
}

/**
 * Instituição por operação de ação e tabela de CDB. Idempotente: serve para bancos
 * locais antigos e para o Turso, que não passa por migrateDatabase.
 * Operações antigas ficam na XP, a instituição padrão.
 */
function ensureInvestmentSchema(db) {
  if (!operationColumns(db).has("institution")) {
    try {
      db.exec("ALTER TABLE operations ADD COLUMN institution TEXT NOT NULL DEFAULT 'XP'");
    } catch (error) {
      // Outro processo pode ter adicionado a coluna ao mesmo tempo.
      if (!operationColumns(db).has("institution")) throw error;
    }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS fixed_income_operations (
      id TEXT PRIMARY KEY NOT NULL,
      wallet_id TEXT NOT NULL REFERENCES wallets (id),
      institution TEXT NOT NULL,
      product TEXT NOT NULL DEFAULT 'CDB' CHECK (product IN ('CDB')),
      side TEXT NOT NULL CHECK (side IN ('APPLY', 'REDEEM')),
      amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
      executed_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_fixed_income_wallet_time
      ON fixed_income_operations (wallet_id, executed_at, id);
  `);
}

module.exports = { ensureInvestmentSchema, migrateDatabase };
