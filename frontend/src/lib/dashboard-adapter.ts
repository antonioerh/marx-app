import type { User } from "@/lib/api/auth";
import {
  centsToReais,
  formatCents,
  institutionName,
  type Operation,
  type WalletSummary,
} from "@/lib/api/wallet";
import type { DashboardData } from "@/routes/index";

export const POSITIONS_CLASS = "Ações";
export const CDB_CLASS = "CDB";
export const CASH_CLASS = "Saldo disponível";

const dateFormat = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "America/Sao_Paulo",
});

const operationLabels: Record<Operation["type"], { verb: string; type: string; outflow: boolean }> =
  {
    BUY: { verb: "Compra", type: "Compras", outflow: true },
    SELL: { verb: "Venda", type: "Vendas", outflow: false },
    CDB_APPLY: { verb: "Aplicação", type: "CDB", outflow: true },
    CDB_REDEEM: { verb: "Resgate", type: "CDB", outflow: false },
  };

function describe(op: Operation) {
  const { verb } = operationLabels[op.type];
  if (op.type === "CDB_APPLY" || op.type === "CDB_REDEEM") {
    return `${verb} de ${formatCents(op.totalValueCents)} em CDB`;
  }
  const quantity = op.quantity ?? 0;
  const unit = op.unitPriceCents === null ? "" : ` × ${formatCents(op.unitPriceCents)}`;
  return `${verb} de ${quantity} ${op.asset}${unit}`;
}

/** Converte as respostas da API (centavos) no modelo de exibição do dashboard (reais). */
export function toDashboardData(
  summary: WalletSummary,
  operations: Operation[],
  user: User,
): DashboardData {
  const { wallet, positions, totals } = summary;
  const cdb = summary.cdb ?? [];
  const cash = centsToReais(wallet.cashBalanceCents);
  const positionsCost = positions.reduce((sum, p) => sum + p.costCents, 0);
  const allPriced = (list: typeof positions) => list.every((p) => p.referencePriceCents !== null);

  const classes: DashboardData["classes"] = [];
  if (positions.length > 0) {
    classes.push({
      name: POSITIONS_CLASS,
      value: centsToReais(totals.positionsValueCents),
      ret:
        positionsCost > 0 && allPriced(positions)
          ? (totals.positionsValueCents - positionsCost) / positionsCost
          : null,
      color: "var(--primary)",
    });
  }
  if (cdb.length > 0) {
    // Sem simulação de juros: o CDB vale o que foi aplicado.
    classes.push({
      name: CDB_CLASS,
      value: centsToReais(totals.cdbValueCents ?? 0),
      ret: null,
      color: "var(--chart-2)",
    });
  }
  classes.push({ name: CASH_CLASS, value: cash, ret: null, color: "var(--muted-foreground)" });

  // Diversificação: quanto do patrimônio está em cada instituição.
  const banks: DashboardData["banks"] = (summary.institutions ?? []).map((inst) => {
    const held = positions.filter((p) => p.institution === inst.code);
    const cost = held.reduce((sum, p) => sum + p.costCents, 0) + inst.cdbCents;
    return {
      name: inst.name,
      short: inst.code,
      value: centsToReais(inst.valueCents),
      ret: cost > 0 && allPriced(held) ? (inst.valueCents - cost) / cost : null,
    };
  });

  return {
    total: centsToReais(totals.equityCents),
    totalReturn: totals.returnFraction,
    banks,
    classes,
    assets: {
      [POSITIONS_CLASS]: positions.map((p) => ({
        n: `${p.ticker} · ${p.quantity} ${p.quantity === 1 ? "ação" : "ações"}`,
        b: p.institution,
        v: centsToReais(p.marketValueCents),
        r: p.returnFraction,
        dailyChange: p.dailyChangeFraction ?? null,
      })),
      [CDB_CLASS]: cdb.map((c) => ({
        n: `CDB · ${institutionName(c.institution)}`,
        b: c.institution,
        v: centsToReais(c.investedCents),
        r: null,
      })),
      [CASH_CLASS]: [{ n: "Saldo para investir", b: "", v: cash, r: null }],
    },
    history: {},
    notifications: [],
    transactions: operations.map((op) => {
      const label = operationLabels[op.type];
      return {
        id: op.id,
        desc: describe(op),
        bank: institutionName(op.institution),
        type: label.type,
        date: dateFormat.format(new Date(op.executedAt)),
        v: centsToReais(label.outflow ? -op.totalValueCents : op.totalValueCents),
      };
    }),
    profile: { name: user.username, description: wallet.name },
  };
}
