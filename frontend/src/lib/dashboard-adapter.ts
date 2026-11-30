import type { User } from "@/lib/api/auth";
import { centsToReais, type Operation, type WalletSummary } from "@/lib/api/wallet";
import type { DashboardData } from "@/routes/index";

export const POSITIONS_CLASS = "Ativos";
export const CASH_CLASS = "Saldo disponível";
const WALLET_SHORT = "MX";

const dateFormat = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "America/Sao_Paulo",
});

/** Converte as respostas da API (centavos) no modelo de exibição do dashboard (reais). */
export function toDashboardData(
  summary: WalletSummary,
  operations: Operation[],
  user: User,
): DashboardData {
  const { wallet, positions, totals } = summary;
  const cash = centsToReais(wallet.cashBalanceCents);
  const positionsValue = centsToReais(totals.positionsValueCents);
  const positionsCost = positions.reduce((sum, p) => sum + p.costCents, 0);

  const classes: DashboardData["classes"] = [];
  if (positions.length > 0) {
    classes.push({
      name: POSITIONS_CLASS,
      value: positionsValue,
      ret:
        positionsCost > 0 && positions.every((p) => p.referencePriceCents !== null)
          ? (totals.positionsValueCents - positionsCost) / positionsCost
          : null,
      color: "var(--primary)",
    });
  }
  classes.push({ name: CASH_CLASS, value: cash, ret: null, color: "var(--muted-foreground)" });

  return {
    total: centsToReais(totals.equityCents),
    banks: [
      {
        name: wallet.name,
        short: WALLET_SHORT,
        value: centsToReais(totals.equityCents),
        ret: totals.returnFraction,
      },
    ],
    classes,
    assets: {
      [POSITIONS_CLASS]: positions.map((p) => ({
        n: `${p.ticker} · ${p.quantity} ${p.quantity === 1 ? "unidade" : "unidades"}`,
        b: WALLET_SHORT,
        v: centsToReais(p.marketValueCents),
        r: p.returnFraction,
        dailyChange: p.dailyChangeFraction ?? null,
      })),
      [CASH_CLASS]: [{ n: "Saldo em conta", b: WALLET_SHORT, v: cash, r: null }],
    },
    history: {},
    notifications: [],
    transactions: operations.map((op) => ({
      id: op.id,
      desc: `${op.type === "BUY" ? "Compra" : "Venda"} de ${op.quantity} ${op.asset}`,
      bank: wallet.name,
      type: op.type === "BUY" ? "Compras" : "Vendas",
      date: dateFormat.format(new Date(op.executedAt)),
      v: centsToReais(op.type === "BUY" ? -op.totalValueCents : op.totalValueCents),
    })),
    profile: { name: user.username, description: wallet.name },
  };
}
