const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { DEFAULT_INSTITUTION, INSTITUTIONS } = require("./institutions");

function walletError(status, message) {
  return Object.assign(new Error(message), { status });
}

/**
 * Garante o catálogo de ativos negociáveis (fictícios, com preço de referência).
 * Usa INSERT OR IGNORE: não altera ativos ou preços que já existem no banco.
 */
function ensureAssetCatalog(db) {
  db.exec(readFileSync(join(__dirname, "db", "002-assets.sql"), "utf8"));
}

/** Ativos que podem ser comprados ou vendidos (com preço de referência válido). */
function listAssets(db) {
  return db.prepare(`
    SELECT ticker, name, reference_price_cents
    FROM assets
    WHERE reference_price_cents > 0
    ORDER BY ticker
  `).all().map((row) => ({
    ticker: row.ticker,
    name: row.name,
    referencePriceCents: Number(row.reference_price_cents),
  }));
}

/**
 * Calcula posições pelo custo médio: compras somam quantidade e custo; vendas retiram
 * quantidade ao custo médio vigente, sem alterar o preço médio da posição restante.
 */
function buildPositions(operations) {
  const byTicker = new Map();
  for (const op of operations) {
    const institution = op.institution ?? DEFAULT_INSTITUTION;
    const key = `${institution}:${op.ticker}`;
    const position = byTicker.get(key) ?? { ticker: op.ticker, institution, quantity: 0, costCents: 0 };
    const quantity = Number(op.quantity);
    if (op.side === "BUY") {
      position.quantity += quantity;
      position.costCents += Number(op.total_value_cents ?? quantity * Number(op.unit_price_cents));
    } else if (position.quantity > 0) {
      const averageCost = position.costCents / position.quantity;
      position.quantity -= quantity;
      position.costCents = position.quantity > 0 ? Math.round(averageCost * position.quantity) : 0;
    }
    byTicker.set(key, position);
  }
  return byTicker;
}

/** Resumo da carteira do usuário autenticado: saldo, posições a preço de referência e totais. */
function getWalletSummary(db, userId, quotes = null) {
  if (typeof userId !== "string" || userId.length === 0) {
    throw walletError(401, "Autenticação necessária.");
  }
  const user = db.prepare("SELECT wallet_id FROM users WHERE id = ?").get(userId);
  if (!user) throw walletError(404, "Usuário não encontrado.");
  const wallet = db.prepare(`
    SELECT id, name, initial_cash_cents, cash_balance_cents FROM wallets WHERE id = ?
  `).get(user.wallet_id);
  if (!wallet) throw walletError(404, "Carteira do usuário não encontrada.");

  const operations = db.prepare(`
    SELECT ticker, side, quantity, unit_price_cents, total_value_cents, institution
    FROM operations
    WHERE wallet_id = ?
    ORDER BY executed_at, id
  `).all(wallet.id);
  const assets = new Map(
    db.prepare("SELECT ticker, name, reference_price_cents FROM assets").all().map((row) => [row.ticker, row]),
  );

  const positions = [];
  for (const { ticker, institution, quantity, costCents } of buildPositions(operations).values()) {
    if (quantity <= 0) continue;
    const asset = assets.get(ticker);
    const priceCents = quotes ? (quotes.get(ticker)?.priceCents ?? null)
      : asset?.reference_price_cents > 0 ? Number(asset.reference_price_cents) : null;
    const marketValueCents = priceCents === null ? costCents : priceCents * quantity;
    positions.push({
      ticker,
      name: asset?.name ?? ticker,
      institution,
      quantity,
      averagePriceCents: Math.round(costCents / quantity),
      referencePriceCents: priceCents,
      costCents,
      dailyChangeFraction: quotes?.get(ticker)?.dailyChangeFraction ?? null,
      marketValueCents,
      returnFraction: priceCents !== null && costCents > 0 ? (marketValueCents - costCents) / costCents : null,
    });
  }
  positions.sort((a, b) => b.marketValueCents - a.marketValueCents
    || a.ticker.localeCompare(b.ticker) || a.institution.localeCompare(b.institution));

  // CDB: valor aplicado por instituição (sem simulação de juros).
  const cdb = db.prepare(`
    SELECT institution,
           SUM(CASE side WHEN 'APPLY' THEN amount_cents ELSE -amount_cents END) AS cents
    FROM fixed_income_operations
    WHERE wallet_id = ?
    GROUP BY institution
  `).all(wallet.id)
    .map((row) => ({ institution: row.institution, product: "CDB", investedCents: Number(row.cents) }))
    .filter((row) => row.investedCents > 0)
    .sort((a, b) => b.investedCents - a.investedCents || a.institution.localeCompare(b.institution));

  const institutions = INSTITUTIONS.map(({ code, name }) => {
    const stocksCents = positions.filter((p) => p.institution === code)
      .reduce((sum, p) => sum + p.marketValueCents, 0);
    const cdbCents = cdb.filter((c) => c.institution === code).reduce((sum, c) => sum + c.investedCents, 0);
    return { code, name, stocksCents, cdbCents, valueCents: stocksCents + cdbCents };
  });

  const cashBalanceCents = Number(wallet.cash_balance_cents);
  const initialCashCents = Number(wallet.initial_cash_cents);
  const positionsValueCents = positions.reduce((sum, p) => sum + p.marketValueCents, 0);
  const cdbValueCents = cdb.reduce((sum, c) => sum + c.investedCents, 0);
  const equityCents = cashBalanceCents + positionsValueCents + cdbValueCents;
  return {
    wallet: { name: wallet.name, initialCashCents, cashBalanceCents },
    positions,
    cdb,
    institutions,
    totals: {
      positionsValueCents,
      cdbValueCents,
      equityCents,
      returnFraction: initialCashCents > 0 && positions.every((p) => p.referencePriceCents !== null)
        ? (equityCents - initialCashCents) / initialCashCents : null,
    },
  };
}

module.exports = { buildPositions, ensureAssetCatalog, getWalletSummary, listAssets };
