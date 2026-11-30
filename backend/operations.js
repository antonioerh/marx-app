const { randomUUID } = require("node:crypto");
const { readInstitution } = require("./institutions");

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
  // Ações só são negociadas em unidades inteiras: o valor investido é sempre
  // quantidade × preço cheio da ação, nunca um valor livre em reais.
  if (!Number.isSafeInteger(body.quantity) || body.quantity <= 0) {
    throw operationError(400, "quantity deve ser um número inteiro de ações maior que zero.");
  }
  return { ticker, quantity: body.quantity, institution: readInstitution(body.institution) };
}

function readFixedIncomeInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw operationError(400, "Envie um objeto JSON com institution e amountCents.");
  }
  if (!Number.isSafeInteger(body.amountCents) || body.amountCents <= 0) {
    throw operationError(400, "amountCents deve ser um valor inteiro em centavos maior que zero.");
  }
  if (body.institution === undefined) throw operationError(400, "Informe a instituição do CDB.");
  return { amountCents: body.amountCents, institution: readInstitution(body.institution) };
}

function getWallet(db, userId) {
  const user = db.prepare("SELECT wallet_id FROM users WHERE id = ?").get(userId);
  if (!user) throw operationError(404, "Usuário não encontrado.");

  const wallet = db.prepare("SELECT id, cash_balance_cents FROM wallets WHERE id = ?").get(user.wallet_id);
  if (!wallet) throw operationError(404, "Carteira do usuário não encontrada.");
  return wallet;
}

function getPosition(db, walletId, ticker, institution) {
  const row = db.prepare(`
    SELECT COALESCE(SUM(CASE side WHEN 'BUY' THEN quantity ELSE -quantity END), 0) AS quantity
    FROM operations
    WHERE wallet_id = ? AND ticker = ? AND institution = ?
  `).get(walletId, ticker, institution);
  return Number(row.quantity);
}

function getFixedIncomeBalance(db, walletId, institution) {
  const row = db.prepare(`
    SELECT COALESCE(SUM(CASE side WHEN 'APPLY' THEN amount_cents ELSE -amount_cents END), 0) AS cents
    FROM fixed_income_operations
    WHERE wallet_id = ? AND institution = ?
  `).get(walletId, institution);
  return Number(row.cents);
}

function formatOperation(row) {
  return {
    id: row.id,
    type: row.side,
    asset: row.ticker,
    quantity: Number(row.quantity),
    unitPriceCents: Number(row.unit_price_cents),
    totalValueCents: Number(row.total_value_cents),
    institution: row.institution,
    executedAt: row.executed_at,
  };
}

function formatFixedIncomeOperation(row) {
  return {
    id: row.id,
    type: row.side === "APPLY" ? "CDB_APPLY" : "CDB_REDEEM",
    asset: row.product,
    quantity: null,
    unitPriceCents: null,
    totalValueCents: Number(row.amount_cents),
    institution: row.institution,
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
  const { ticker, quantity, institution } = readTradeInput(body);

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

    const currentPosition = getPosition(db, wallet.id, ticker, institution);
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
        throw operationError(409, "Quantidade insuficiente nesta instituição para concluir a venda.");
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
        id, wallet_id, ticker, side, quantity, unit_price_cents, total_value_cents, executed_at, institution
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, wallet.id, ticker, side, quantity, unitPriceCents, totalValueCents, executedAt, institution);

    const updatedWallet = db.prepare("SELECT cash_balance_cents FROM wallets WHERE id = ?").get(wallet.id);
    const updatedPosition = getPosition(db, wallet.id, ticker, institution);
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

/**
 * Aplica ou resgata CDB. Diferente das ações, o CDB aceita qualquer valor:
 * a aplicação sai do saldo disponível e o resgate volta para ele.
 */
function executeFixedIncome(db, userId, body, side, { id = randomUUID(), now = () => new Date() } = {}) {
  if (side !== "APPLY" && side !== "REDEEM") throw new TypeError("side must be APPLY or REDEEM");
  if (typeof userId !== "string" || userId.length === 0) {
    throw operationError(401, "Autenticação necessária.");
  }
  const { amountCents, institution } = readFixedIncomeInput(body);

  return withTransaction(db, () => {
    const wallet = getWallet(db, userId);
    const cashBalanceCents = Number(wallet.cash_balance_cents);
    if (!Number.isSafeInteger(cashBalanceCents) || cashBalanceCents < 0) {
      throw operationError(409, "O saldo atual da carteira está inconsistente.");
    }
    const invested = getFixedIncomeBalance(db, wallet.id, institution);

    if (side === "APPLY") {
      const update = db.prepare(`
        UPDATE wallets SET cash_balance_cents = cash_balance_cents - ?
        WHERE id = ? AND cash_balance_cents >= ?
      `).run(amountCents, wallet.id, amountCents);
      if (update.changes !== 1) throw operationError(409, "Saldo insuficiente para aplicar no CDB.");
    } else {
      if (invested < amountCents) {
        throw operationError(409, "Valor maior que o aplicado em CDB nesta instituição.");
      }
      const newBalance = cashBalanceCents + amountCents;
      if (!Number.isSafeInteger(newBalance)) {
        throw operationError(400, "O saldo resultante excede o limite permitido.");
      }
      db.prepare("UPDATE wallets SET cash_balance_cents = ? WHERE id = ?").run(newBalance, wallet.id);
    }

    db.prepare(`
      INSERT INTO fixed_income_operations (id, wallet_id, institution, product, side, amount_cents, executed_at)
      VALUES (?, ?, ?, 'CDB', ?, ?, ?)
    `).run(id, wallet.id, institution, side, amountCents, now().toISOString());

    const updatedWallet = db.prepare("SELECT cash_balance_cents FROM wallets WHERE id = ?").get(wallet.id);
    const operation = db.prepare("SELECT * FROM fixed_income_operations WHERE id = ?").get(id);
    return {
      operation: formatFixedIncomeOperation(operation),
      balanceCents: Number(updatedWallet.cash_balance_cents),
      investedCents: getFixedIncomeBalance(db, wallet.id, institution),
    };
  });
}

function listOperations(db, userId) {
  if (typeof userId !== "string" || userId.length === 0) {
    throw operationError(401, "Autenticação necessária.");
  }
  const wallet = getWallet(db, userId);
  const stocks = db.prepare("SELECT * FROM operations WHERE wallet_id = ?").all(wallet.id).map(formatOperation);
  const fixedIncome = db.prepare("SELECT * FROM fixed_income_operations WHERE wallet_id = ?")
    .all(wallet.id).map(formatFixedIncomeOperation);
  return [...stocks, ...fixedIncome].sort((a, b) =>
    b.executedAt.localeCompare(a.executedAt) || b.id.localeCompare(a.id));
}

module.exports = {
  executeFixedIncome,
  executeOperation,
  formatOperation,
  listOperations,
  readFixedIncomeInput,
  readTradeInput,
};
