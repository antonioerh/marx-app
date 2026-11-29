const { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } = require("node:crypto");
const { promisify } = require("node:util");

const scryptAsync = promisify(scrypt);

const USERNAME = /^[A-Za-z0-9_.-]{3,32}$/;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;
const KEY_LENGTH = 64;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Saldo inicial da carteira simulada de cada conta nova: R$ 10.000,00. */
const INITIAL_CASH_CENTS = 1_000_000;

function authError(status, message) {
  return Object.assign(new Error(message), { status });
}

/** Cria a tabela de sessões em bancos novos ou existentes (idempotente). */
function ensureAuthSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
  `);
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, KEY_LENGTH);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

async function verifyPassword(password, stored) {
  const [scheme, saltText, keyText] = String(stored).split("$");
  if (scheme !== "scrypt" || !saltText || !keyText) return false;
  const expected = Buffer.from(keyText, "base64");
  const key = await scryptAsync(password, Buffer.from(saltText, "base64"), expected.length);
  return expected.length === key.length && timingSafeEqual(expected, key);
}

// Hash fixo para gastar o mesmo tempo quando o usuário não existe (não revela quais nomes existem).
const DUMMY_HASH = "scrypt$AAAAAAAAAAAAAAAAAAAAAA==$" + Buffer.alloc(KEY_LENGTH).toString("base64");

function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

function readCredentials(body, { register = false } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw authError(400, "Envie usuário e senha.");
  }
  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!username || !password) throw authError(400, "Informe usuário e senha.");
  if (password.length > MAX_PASSWORD) throw authError(400, `A senha deve ter no máximo ${MAX_PASSWORD} caracteres.`);
  if (register) {
    if (!USERNAME.test(username)) {
      throw authError(400, "O usuário deve ter de 3 a 32 caracteres: letras, números, ponto, hífen ou sublinhado.");
    }
    if (password.length < MIN_PASSWORD) {
      throw authError(400, `A senha deve ter pelo menos ${MIN_PASSWORD} caracteres.`);
    }
  }
  return { username, password };
}

function publicUser(row) {
  return { id: row.id, username: row.username };
}

function createSession(db, userId, now) {
  const token = randomBytes(32).toString("base64url");
  const created = now();
  db.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .run(hashToken(token), userId, created.toISOString(), new Date(created.getTime() + SESSION_TTL_MS).toISOString());
  return token;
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

async function registerUser(db, body, { now = () => new Date(), initialCashCents = INITIAL_CASH_CENTS, issueSession = true } = {}) {
  const { username, password } = readCredentials(body, { register: true });
  const passwordHash = await hashPassword(password);
  return withTransaction(db, () => {
    if (db.prepare("SELECT 1 FROM users WHERE username = ?").get(username)) {
      throw authError(409, "Este usuário já está em uso.");
    }
    const userId = randomUUID();
    const walletId = randomUUID();
    db.prepare("INSERT INTO wallets (id, name, initial_cash_cents, cash_balance_cents) VALUES (?, ?, ?, ?)")
      .run(walletId, `Carteira de ${username}`, initialCashCents, initialCashCents);
    db.prepare("INSERT INTO users (id, username, password_hash, wallet_id, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(userId, username, passwordHash, walletId, now().toISOString());
    return { ...(issueSession ? { token: createSession(db, userId, now) } : {}), user: { id: userId, username } };
  });
}

async function loginUser(db, body, { now = () => new Date() } = {}) {
  const { username, password } = readCredentials(body);
  const user = db.prepare("SELECT id, username, password_hash FROM users WHERE username = ?").get(username);
  const valid = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !valid) throw authError(401, "Usuário ou senha inválidos.");
  db.prepare("DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?").run(user.id, now().toISOString());
  return { token: createSession(db, user.id, now), user: publicUser(user) };
}

function readBearer(req) {
  const header = req.get("authorization") || "";
  const match = /^Bearer\s+([A-Za-z0-9_-]{20,})$/.exec(header.trim());
  return match ? match[1] : null;
}

/** Middleware: valida o token Bearer e preenche req.user = { id, username }. */
function createAuthenticate(db, { now = () => new Date() } = {}) {
  return (req, _res, next) => {
    const token = readBearer(req);
    if (!token) return next(authError(401, "Autenticação necessária."));
    const row = db.prepare(`
      SELECT users.id, users.username, sessions.expires_at
      FROM sessions JOIN users ON users.id = sessions.user_id
      WHERE sessions.token_hash = ?
    `).get(hashToken(token));
    if (!row || row.expires_at <= now().toISOString()) {
      return next(authError(401, "Sessão expirada. Entre novamente."));
    }
    req.user = publicUser(row);
    req.sessionTokenHash = hashToken(token);
    next();
  };
}

function logoutSession(db, req) {
  if (req.sessionTokenHash) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(req.sessionTokenHash);
}

async function deleteOwnAccount(db, userId, body) {
  const password = body?.password;
  if (typeof password !== "string" || !password || password.length > MAX_PASSWORD) {
    throw authError(400, "Informe a senha atual para excluir a conta.");
  }
  const row = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(userId);
  if (!row || !await verifyPassword(password, row.password_hash)) {
    throw authError(403, "Senha atual incorreta.");
  }
  return withTransaction(db, () => {
    const user = db.prepare("SELECT wallet_id FROM users WHERE id = ? AND password_hash = ?").get(userId, row.password_hash);
    if (!user) throw authError(409, "A conta mudou. Entre novamente e tente outra vez.");
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM operations WHERE wallet_id = ?").run(user.wallet_id);
    db.prepare("DELETE FROM users WHERE id = ?").run(userId);
    db.prepare("DELETE FROM wallets WHERE id = ?").run(user.wallet_id);
  });
}

/** Registra as rotas /api/auth/* no app Express. */
function registerAuthRoutes(app, { database, authenticate, now = () => new Date(), requireDatabase, allowRegistration = true, allowDeletion = true }) {
  app.post("/api/auth/register", async (req, res) => {
    if (!allowRegistration) throw authError(403, "Cadastro desativado para esta demonstração.");
    res.status(201).json(await registerUser(requireDatabase(), req.body, { now }));
  });

  app.post("/api/auth/login", async (req, res) => {
    res.json(await loginUser(requireDatabase(), req.body, { now }));
  });

  app.post("/api/auth/logout", authenticate, (req, res) => {
    logoutSession(database, req);
    res.status(204).end();
  });

  app.delete("/api/auth/me", authenticate, async (req, res) => {
    if (!allowDeletion) throw authError(403, "Esta conta de demonstração não pode ser excluída.");
    await deleteOwnAccount(requireDatabase(), req.user.id, req.body);
    res.status(204).end();
  });

  app.get("/api/auth/me", authenticate, (req, res) => {
    res.json({ user: req.user });
  });
}

module.exports = {
  INITIAL_CASH_CENTS,
  createAuthenticate,
  ensureAuthSchema,
  hashPassword,
  loginUser,
  registerAuthRoutes,
  registerUser,
  verifyPassword,
};
