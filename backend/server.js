const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const path = require("node:path");
const { openDatabase } = require("./db/connection");
const { executeFixedIncome, executeOperation, listOperations, readTradeInput } = require("./operations");
const { INSTITUTIONS } = require("./institutions");
const { createAuthenticate, registerAuthRoutes } = require("./auth");
const { getWalletSummary, listAssets } = require("./wallet");

dotenv.config({ path: path.resolve(__dirname, "..", ".env"), quiet: true });

const BRAPI_URL = "https://brapi.dev/api/";
const MAX_SYMBOLS = 20;
const SYMBOL = /^\^?[A-Z0-9]{1,12}(?:\.SA)?$/;
const RANGES = new Set(["1d", "2d", "5d", "7d", "1mo", "3mo", "6mo", "1y", "2y", "5y", "10y", "ytd", "max"]);
const INTERVALS = new Set(["1m", "2m", "5m", "15m", "30m", "60m", "90m", "1h", "1d", "5d", "1wk", "1mo", "3mo"]);

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function isTimeout(error) {
  return error?.name === "TimeoutError" || error?.name === "AbortError";
}

function symbolParts(value) {
  return (Array.isArray(value) ? value : [value])
    .flatMap((item) => (typeof item === "string" ? item.split(",") : [""]))
    .map((item) => item.trim().toUpperCase());
}

function parseSymbols(value) {
  return [...new Set(symbolParts(value).filter((item) => SYMBOL.test(item)))];
}

function readSymbols(value) {
  const parts = symbolParts(value);
  if (parts.length > MAX_SYMBOLS || parts.some((part) => !SYMBOL.test(part))) {
    throw httpError(400, `Informe de 1 a ${MAX_SYMBOLS} tickers válidos em symbols, separados por vírgula.`);
  }
  return parseSymbols(value);
}

function readDate(value, name) {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw httpError(400, `${name} deve ser uma data válida no formato AAAA-MM-DD.`);
  }
  const date = new Date(value + "T00:00:00Z");
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw httpError(400, `${name} deve ser uma data válida no formato AAAA-MM-DD.`);
  }
  return value;
}

function createApp({
  fetchImpl = globalThis.fetch,
  // API_KEY is kept for compatibility with the existing .env file.  Prefer the
  // explicit BRAPI_API_KEY name for new deployments.
  token = process.env.BRAPI_API_KEY || process.env.BRAPI_TOKEN || process.env.API_KEY || "",
  baseUrl = process.env.BRAPI_BASE_URL || BRAPI_URL,
  corsOrigins = (process.env.CORS_ORIGINS || "").split(",").map((origin) => origin.trim()).filter(Boolean),
  database = null,
  allowRegistration = true,
  allowDeletion = true,
  exposePitchCatalog = false,
  allowLocalCors = true,
  authenticate = null,
  now = () => new Date(),
} = {}) {
  const app = express();
  const base = new URL(baseUrl.endsWith("/") ? baseUrl : baseUrl + "/");
  const credentialOrigin = new URL(BRAPI_URL).origin;
  app.use(cors({
    origin: (origin, callback) => callback(null, Boolean(origin && (
      (allowLocalCors && /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin)) || corsOrigins.includes(origin)
    ))),
  }));
  app.use(express.json({ limit: "100kb" }));
  app.use("/api", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

  // Com banco e sem middleware injetado (testes), usa a autenticação real por token Bearer.
  const sessionAuthentication = authenticate || (database ? createAuthenticate(database, { now }) : null);
  const operationAuthentication = sessionAuthentication || ((_req, _res, next) => next());
  const requireDatabase = () => {
    if (!database) throw httpError(503, "Banco de dados indisponível.");
    return database;
  };

  function operationContext(req) {
    if (!database) throw httpError(503, "Banco de dados indisponível.");
    const userId = req.authenticatedUserId ?? req.user?.id ?? req.session?.userId;
    if (typeof userId !== "string" || userId.trim() === "") {
      throw httpError(401, "Autenticação necessária para operar a carteira.");
    }
    return userId.trim();
  }

  async function brapiRequest(endpoint, params) {
    const url = new URL(`v2/stocks/${endpoint}`, base);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) url.searchParams.set(key, value);
    }

    const headers = { Accept: "application/json" };
    if (token.trim() && url.origin === credentialOrigin) headers.Authorization = `Bearer ${token.trim()}`;

    let response;
    try {
      response = await fetchImpl(url, { headers, redirect: "error", signal: AbortSignal.timeout(15_000) });
    } catch (error) {
      if (isTimeout(error)) {
        throw httpError(504, "A brapi demorou para responder.");
      }
      throw httpError(503, "Não foi possível conectar à brapi.");
    }

    if (!response.ok) {
      const errors = {
        400: [400, "A brapi não aceitou os parâmetros ou a consulta excede o limite do plano."],
        401: [502, "A brapi recusou a autenticação. Confira a chave no backend."],
        403: [502, "A brapi recusou o acesso. Confira a chave e o plano no backend."],
        404: [404, "A brapi não encontrou dados para a consulta."],
        429: [429, "Limite de consultas à brapi atingido. Tente novamente mais tarde."],
      };
      throw httpError(...(errors[response.status] || [502, "A brapi não conseguiu completar a consulta."]));
    }

    let body;
    try {
      body = await response.json();
    } catch (error) {
      if (isTimeout(error)) throw httpError(504, "A brapi demorou para responder.");
      throw httpError(502, "A brapi retornou uma resposta inválida.");
    }
    if (!Array.isArray(body?.results)) throw httpError(502, "A brapi retornou uma resposta inválida.");
    return body;
  }

  async function currentQuotes(symbols) {
    const quotes = new Map();
    for (let i = 0; i < symbols.length; i += MAX_SYMBOLS) {
      const batch = symbols.slice(i, i + MAX_SYMBOLS);
      const response = await brapiRequest("quote", { symbols: batch.join(",") });
      for (const item of response.results) {
        const ticker = String(item.symbol || "").toUpperCase();
        const price = item.data?.regularMarketPrice;
        const cents = Math.round(price * 100);
        if (batch.includes(ticker) && typeof price === "number" && Number.isSafeInteger(cents) && cents > 0) {
          const changePercent = item.data?.regularMarketChangePercent;
          quotes.set(ticker, {
            priceCents: cents,
            name: String(item.data?.shortName || ticker),
            dailyChangeFraction: Number.isFinite(changePercent) ? changePercent / 100 : null,
          });
        }
      }
    }
    return quotes;
  }

  app.get("/health", (_req, res) => res.json({ status: "ok" }));

  app.get("/api/quotes", async (req, res) => {
    const symbols = readSymbols(req.query.symbols);
    res.json(await brapiRequest("quote", { symbols: symbols.join(",") }));
  });

  app.get("/api/history/:symbol", async (req, res) => {
    const symbol = req.params.symbol.trim().toUpperCase();
    if (!SYMBOL.test(symbol)) throw httpError(400, "Informe um único ticker válido.");
    const { range = "1mo", interval = "1d" } = req.query;
    if (!RANGES.has(range) || !INTERVALS.has(interval)) {
      throw httpError(400, "Informe range e interval válidos, por exemplo 1mo e 1d.");
    }
    res.json(await brapiRequest("historical", { symbols: symbol, range, interval }));
  });

  app.get("/api/dividends", async (req, res) => {
    const symbols = readSymbols(req.query.symbols);
    const startDate = readDate(req.query.startDate, "startDate");
    const endDate = readDate(req.query.endDate, "endDate");
    if (startDate && endDate && startDate > endDate) {
      throw httpError(400, "startDate não pode ser posterior a endDate.");
    }
    res.json(await brapiRequest("dividends", { symbols: symbols.join(","), startDate, endDate }));
  });

  registerAuthRoutes(app, {
    database,
    authenticate: sessionAuthentication || ((_req, _res, next) => next(httpError(503, "Banco de dados indisponível."))),
    now,
    requireDatabase,
    allowRegistration,
    allowDeletion,
  });

  for (const [path, side] of [["buy", "BUY"], ["sell", "SELL"]]) {
    app.post(`/api/operations/${path}`, operationAuthentication, async (req, res) => {
      const userId = operationContext(req);
      const { ticker } = readTradeInput(req.body);
      const quote = (await currentQuotes([ticker])).get(ticker);
      if (!quote) throw httpError(409, "Cotação indisponível para este ativo.");
      res.status(201).json(executeOperation(database, userId, req.body, side, { now, quote }));
    });
  }

  for (const [path, side] of [["apply", "APPLY"], ["redeem", "REDEEM"]]) {
    app.post(`/api/cdb/${path}`, operationAuthentication, (req, res) => {
      const userId = operationContext(req);
      res.status(201).json(executeFixedIncome(database, userId, req.body, side, { now }));
    });
  }

  app.get("/api/institutions", (_req, res) => res.json({ institutions: INSTITUTIONS }));

  app.get("/api/assets", operationAuthentication, async (req, res) => {
    operationContext(req);
    if (!exposePitchCatalog) return res.json({ assets: [] });
    const assets = listAssets(requireDatabase());
    let quotes = new Map();
    try { quotes = await currentQuotes(assets.map((asset) => asset.ticker)); } catch { /* Prices unavailable. */ }
    res.json({ assets: assets.filter((asset) => quotes.has(asset.ticker)).map((asset) => ({
      ticker: asset.ticker, name: quotes.get(asset.ticker).name,
      referencePriceCents: quotes.get(asset.ticker).priceCents,
    })) });
  });

  app.get("/api/assets/quote", operationAuthentication, async (req, res) => {
    operationContext(req);
    const { ticker } = readTradeInput({ ticker: req.query.ticker, quantity: 1 });
    const quote = (await currentQuotes([ticker])).get(ticker);
    if (!quote) throw httpError(404, "Cotação indisponível para este ativo.");
    res.json({ ticker, name: quote.name, referencePriceCents: quote.priceCents });
  });

  app.get("/api/wallet", operationAuthentication, async (req, res) => {
    const db = requireDatabase();
    const userId = operationContext(req);
    const snapshot = getWalletSummary(db, userId);
    let quotes = new Map();
    try { quotes = await currentQuotes(snapshot.positions.map((position) => position.ticker)); } catch { /* Prices unavailable. */ }
    res.json(getWalletSummary(db, userId, quotes));
  });

  app.get("/api/operations", operationAuthentication, (req, res) => {
    const operations = listOperations(database, operationContext(req));
    res.json({ operations });
  });

  app.use((error, _req, res, _next) => {
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600 ? error.status : 500;
    const message = error.type === "entity.parse.failed" ? "JSON inválido." : (
      status === 500 ? "Erro interno do servidor." : error.message
    );
    res.status(status).json({ error: message });
  });

  return app;
}

const app = createApp();
if (require.main === module) {
  const port = Number(process.env.PORT || process.env.port || 3000);
  const host = process.env.HOST || "127.0.0.1";
  const database = openDatabase();
  const server = createApp({ database }).listen(port, host, () => {
    console.log(`Backend rodando em http://${host}:${port}`);
  });
  const shutdown = () => server.close(() => database.close());
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

module.exports = { app, createApp, parseSymbols };
