const { randomUUID } = require("node:crypto");

const TICKER = /^[A-Z0-9]{1,12}(?:\.SA)?$/;

function operationError(status, message) {
  return Object.assign(new Error(message), { status });
}

function readTradeInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw operationError(400, "Envie um objeto JSON com ticker e quantity.");
  }
  if (typeof body.ticker !== "string") {
    throw operationError(400, "ticker deve ser um código de ativo válido.");
  }

  const ticker = body.ticker.trim().toUpperCase();
  if (!TICKER.test(ticker)) {
    throw operationError(400, "ticker deve ser um código de ativo válido.");
  }
  if (!Number.isSafeInteger(body.quantity) || body.quantity <= 0) {
    throw operationError(400, "quantity deve ser um inteiro positivo.");
  }
  return { ticker, quantity: body.quantity };
}

function getWallet(db, userId) {
  const user = db.prepare("SELECT wallet_id FROM users WHERE id = ?").get(userId);
  if (!user) throw operationError(404, "Usuário não encontrado.");

  const wallet = db.prepare("SELECT id, cash_balance_cents FROM wallets WHERE id = ?").get(user.wallet_id);
  if (!wallet) throw operationError(404, "Carteira do usuário não encontrada.");
  return wallet;
}

function getPosition(db, walletId, ticker) {
  const row = db.prepare(`
    SELECT COALESCE(SUM(CASE side WHEN 'BUY' THEN quantity ELSE -quantity END), 0) AS quantity
    FROM operations
    WHERE wallet_id = ? AND ticker = ?
  `).get(walletId, ticker);
  return Number(row.quantity);
}

function formatOperation(row) {
  return {
    id: row.id,
    type: row.side,
    asset: row.ticker,
    quantity: Number(row.quantity),
    unitPriceCents: Number(row.unit_price_cents),
    totalValueCents: Number(row.total_value_cents),
    executedAt: row.executed_at,
  };
}

function withTransaction(db, action) {
  if (typeof db.transaction === "function") return db.transaction(action).immediate();
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = action();
    db.exec("COMMIT");
    return value;
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* Preserve the original error. */ }
    throw error;
  }
}

function executeOperation(db, userId, body, side, { id = randomUUID(), now = () => new Date(), quote = null } = {}) {
  if (side !== "BUY" && side !== "SELL") throw new TypeError("side must be BUY or SELL");
  if (typeof userId !== "string" || userId.length === 0) {
    throw operationError(401, "Autenticação necessária.");
  }
  const { ticker, quantity } = readTradeInput(body);

  return withTransaction(db, () => {
    if (quote) {
      db.prepare(`INSERT INTO assets (ticker, name, reference_price_cents) VALUES (?, ?, ?)
        ON CONFLICT(ticker) DO UPDATE SET name = excluded.name, reference_price_cents = excluded.reference_price_cents`)
        .run(ticker, quote.name, quote.priceCents);
    }
    const wallet = getWallet(db, userId);
    const cashBalanceCents = Number(wallet.cash_balance_cents);
    if (!Number.isSafeInteger(cashBalanceCents) || cashBalanceCents < 0) {
      throw operationError(409, "O saldo atual da carteira está inconsistente.");
    }
    const asset = db.prepare("SELECT reference_price_cents FROM assets WHERE ticker = ?").get(ticker);
    if (!asset) throw operationError(404, "Ativo não encontrado.");

    const unitPriceCents = Number(asset.reference_price_cents);
    if (!Number.isSafeInteger(unitPriceCents) || unitPriceCents <= 0) {
      throw operationError(409, "O ativo não possui preço de referência válido.");
    }
    const totalValueCents = quantity * unitPriceCents;
    if (!Number.isSafeInteger(totalValueCents) || totalValueCents <= 0) {
      throw operationError(400, "O valor total da operação excede o limite permitido.");
    }

    const currentPosition = getPosition(db, wallet.id, ticker);
    if (!Number.isSafeInteger(currentPosition) || currentPosition < 0) {
      throw operationError(409, "A posição atual do ativo está inconsistente.");
    }
    const expectedPosition = side === "BUY" ? currentPosition + quantity : currentPosition - quantity;
    if (!Number.isSafeInteger(expectedPosition) || expectedPosition < 0) {
      throw operationError(409, "A posição resultante excede o limite permitido.");
    }

    if (side === "BUY") {
      if (cashBalanceCents < totalValueCents) {
        throw operationError(409, "Saldo insuficiente para concluir a compra.");
      }
      const update = db.prepare(`
        UPDATE wallets
        SET cash_balance_cents = cash_balance_cents - ?
        WHERE id = ? AND cash_balance_cents >= ?
      `).run(totalValueCents, wallet.id, totalValueCents);
      if (update.changes !== 1) throw operationError(409, "Saldo insuficiente para concluir a compra.");
    } else {
      if (currentPosition < quantity) {
        throw operationError(409, "Quantidade insuficiente em carteira para concluir a venda.");
      }
      const newBalance = cashBalanceCents + totalValueCents;
      if (!Number.isSafeInteger(newBalance)) {
        throw operationError(400, "O saldo resultante excede o limite permitido.");
      }
      db.prepare("UPDATE wallets SET cash_balance_cents = ? WHERE id = ?").run(newBalance, wallet.id);
    }

    const executedAt = now().toISOString();
    db.prepare(`
      INSERT INTO operations (
        id, wallet_id, ticker, side, quantity, unit_price_cents, total_value_cents, executed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, wallet.id, ticker, side, quantity, unitPriceCents, totalValueCents, executedAt);

    const updatedWallet = db.prepare("SELECT cash_balance_cents FROM wallets WHERE id = ?").get(wallet.id);
    const updatedPosition = getPosition(db, wallet.id, ticker);
    if (updatedPosition !== expectedPosition) {
      throw operationError(409, "Não foi possível confirmar a posição resultante.");
    }
    const operation = db.prepare("SELECT * FROM operations WHERE id = ?").get(id);
    return {
      operation: formatOperation(operation),
      balanceCents: Number(updatedWallet.cash_balance_cents),
      positionQuantity: updatedPosition,
    };
  });
}

function listOperations(db, userId) {
  if (typeof userId !== "string" || userId.length === 0) {
    throw operationError(401, "Autenticação necessária.");
  }
  const wallet = getWallet(db, userId);
  const rows = db.prepare(`
    SELECT * FROM operations
    WHERE wallet_id = ?
    ORDER BY executed_at DESC, id DESC
  `).all(wallet.id);
  return rows.map(formatOperation);
}

module.exports = { executeOperation, formatOperation, listOperations, readTradeInput };
