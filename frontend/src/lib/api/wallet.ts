import { request } from "./client";

export type Asset = { ticker: string; name: string; referencePriceCents: number };

export type Position = {
  ticker: string;
  name: string;
  quantity: number;
  averagePriceCents: number;
  referencePriceCents: number | null;
  costCents: number;
  marketValueCents: number;
  returnFraction: number | null;
  dailyChangeFraction?: number | null;
};

export type WalletSummary = {
  wallet: { name: string; initialCashCents: number; cashBalanceCents: number };
  positions: Position[];
  totals: { positionsValueCents: number; equityCents: number; returnFraction: number | null };
};

export type Operation = {
  id: string;
  type: "BUY" | "SELL";
  asset: string;
  quantity: number;
  unitPriceCents: number;
  totalValueCents: number;
  executedAt: string;
};

export type TradeSide = "BUY" | "SELL";
export function lookupAsset(ticker: string) {
  return request<Asset>(`/api/assets/quote?ticker=${encodeURIComponent(ticker)}`);
}
export type TradeInput = { ticker: string; quantity: number };
export type TradeResult = { operation: Operation; balanceCents: number; positionQuantity: number };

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

export const centsToReais = (cents: number) => cents / 100;

export const formatCents = (cents: number) =>
  centsToReais(cents).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
