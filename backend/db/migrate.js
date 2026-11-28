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
}

module.exports = { migrateDatabase };
