import { request } from "./client";

export type Asset = { ticker: string; name: string; referencePriceCents: number };

/** Instituições onde o saldo é distribuído (mesma lista do backend). */
export const INSTITUTIONS = [
  { code: "XP", name: "XP Investimentos" },
  { code: "NU", name: "Nubank" },
  { code: "MP", name: "Mercado Pago" },
] as const;
export type InstitutionCode = (typeof INSTITUTIONS)[number]["code"];
export const institutionName = (code: string) =>
  INSTITUTIONS.find((item) => item.code === code)?.name ?? code;

export type Position = {
  ticker: string;
  name: string;
  institution: string;
  quantity: number;
  averagePriceCents: number;
  referencePriceCents: number | null;
  costCents: number;
  marketValueCents: number;
  returnFraction: number | null;
  dailyChangeFraction?: number | null;
};

export type CdbHolding = { institution: string; product: "CDB"; investedCents: number };

export type InstitutionSummary = {
  code: string;
  name: string;
  stocksCents: number;
  cdbCents: number;
  valueCents: number;
};

export type WalletSummary = {
  wallet: { name: string; initialCashCents: number; cashBalanceCents: number };
  positions: Position[];
  cdb: CdbHolding[];
  institutions: InstitutionSummary[];
  totals: {
    positionsValueCents: number;
    cdbValueCents: number;
    equityCents: number;
    returnFraction: number | null;
  };
};

export type Operation = {
  id: string;
  type: "BUY" | "SELL" | "CDB_APPLY" | "CDB_REDEEM";
  asset: string;
  /** Ações: quantidade inteira. CDB: null (o valor é livre). */
  quantity: number | null;
  unitPriceCents: number | null;
  totalValueCents: number;
  institution: string;
  executedAt: string;
};

export type TradeSide = "BUY" | "SELL";
export function lookupAsset(ticker: string) {
  return request<Asset>(`/api/assets/quote?ticker=${encodeURIComponent(ticker)}`);
}
export type TradeInput = { ticker: string; quantity: number; institution: InstitutionCode };
export type TradeResult = { operation: Operation; balanceCents: number; positionQuantity: number };

export type CdbSide = "APPLY" | "REDEEM";
export type CdbInput = { institution: InstitutionCode; amountCents: number };
export type CdbResult = { operation: Operation; balanceCents: number; investedCents: number };

/** GET /api/wallet: saldo, posições e totais da carteira do usuário logado. */
export function getWallet(signal?: AbortSignal) {
  return request<WalletSummary>("/api/wallet", signal ? { signal } : {});
}

/** GET /api/assets: ativos disponíveis para negociar, com preço de referência. */
export function getAssets(signal?: AbortSignal) {
  return request<{ assets: Asset[] }>("/api/assets", signal ? { signal } : {}).then(
    (d) => d.assets,
  );
}

/** GET /api/operations: histórico de compras e vendas, da mais recente para a mais antiga. */
export function getOperations(signal?: AbortSignal) {
  return request<{ operations: Operation[] }>("/api/operations", signal ? { signal } : {}).then(
    (d) => d.operations,
  );
}

/** POST /api/operations/buy | sell */
export function trade(side: TradeSide, input: TradeInput) {
  const path = side === "BUY" ? "/api/operations/buy" : "/api/operations/sell";
  return request<TradeResult>(path, { method: "POST", body: input });
}

/** POST /api/cdb/apply | redeem: CDB aceita qualquer valor, em centavos. */
export function cdb(side: CdbSide, input: CdbInput) {
  const path = side === "APPLY" ? "/api/cdb/apply" : "/api/cdb/redeem";
  return request<CdbResult>(path, { method: "POST", body: input });
}

/** Quantas ações inteiras cabem no saldo (nunca fração de ação). */
export const maxWholeShares = (cashCents: number, priceCents: number) =>
  priceCents > 0 ? Math.floor(cashCents / priceCents) : 0;

/** Converte "20,50" / "20.50" / "1.234,56" em centavos; null se inválido. */
export function parseReaisToCents(text: string): number | null {
  const clean = text.trim().replace(/^R\$\s*/, "");
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(clean)) return null;
  // Vírgula é o decimal; sem vírgula, ponto com 1–2 casas é decimal ("20.5") e com 3 é milhar ("1.234").
  const normalized = clean.includes(",")
    ? clean.replace(/\./g, "").replace(",", ".")
    : /^\d+\.\d{1,2}$/.test(clean)
      ? clean
      : clean.replace(/\./g, "");
  const cents = Math.round(Number(normalized) * 100);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

export const centsToReais = (cents: number) => cents / 100;

export const formatCents = (cents: number) =>
  centsToReais(cents).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
