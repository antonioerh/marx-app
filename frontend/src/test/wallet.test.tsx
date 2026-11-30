import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TradePanel } from "@/components/trade-panel";
import { ApiError } from "@/lib/api/client";
import type { Asset, Operation, WalletSummary } from "@/lib/api/wallet";
import { CASH_CLASS, POSITIONS_CLASS, toDashboardData } from "@/lib/dashboard-adapter";

const summary: WalletSummary = {
  wallet: { name: "Carteira de ana", initialCashCents: 1_000_000, cashBalanceCents: 985_600 },
  positions: [
    {
      ticker: "ATIVOA",
      name: "Ativo A (fictício)",
      quantity: 6,
      averagePriceCents: 2400,
      referencePriceCents: 3000,
      costCents: 14_400,
      marketValueCents: 18_000,
      returnFraction: 0.25,
      dailyChangeFraction: -0.015,
    },
  ],
  totals: { positionsValueCents: 18_000, equityCents: 1_003_600, returnFraction: 0.0036 },
};

const operations: Operation[] = [
  {
    id: "op-2",
    type: "SELL",
    asset: "ATIVOA",
    quantity: 4,
    unitPriceCents: 2400,
    totalValueCents: 9_600,
    executedAt: "2026-11-28T15:00:00Z",
  },
];

const assets: Asset[] = [
  { ticker: "ATIVOA", name: "Ativo A (fictício)", referencePriceCents: 3000 },
  { ticker: "ATIVOB", name: "Ativo B (fictício)", referencePriceCents: 3500 },
];

describe("adaptador do dashboard", () => {
  it("não apresenta retorno medido quando falta preço", () => {
    const missing: WalletSummary = {
      ...summary,
      positions: [{ ...summary.positions[0]!, referencePriceCents: null, returnFraction: null, dailyChangeFraction: null }],
      totals: { ...summary.totals, returnFraction: null },
    };
    const data = toDashboardData(missing, [], { id: "u", username: "u" });
    expect(data.classes[0]?.ret).toBeNull();
    expect(data.banks[0]?.ret).toBeNull();
  });
  it("converte centavos em reais e monta classes, ativos e transações", () => {
    const data = toDashboardData(summary, operations, { id: "u1", username: "ana" });
    expect(data.total).toBe(10_036);
    expect(data.classes.map((c) => [c.name, c.value, c.ret])).toEqual([
      [POSITIONS_CLASS, 180, 0.25],
      [CASH_CLASS, 9_856, null],
    ]);
    expect(data.assets[POSITIONS_CLASS]?.[0]).toMatchObject({ n: "ATIVOA · 6 unidades", v: 180, r: 0.25, dailyChange: -0.015 });
    expect(data.transactions[0]).toMatchObject({
      desc: "Venda de 4 ATIVOA",
      type: "Vendas",
      date: "28/11/2026",
      v: 96,
    });
    expect(data.profile).toEqual({ name: "ana", description: "Carteira de ana" });
  });

  it("carteira nova mostra só o saldo, sem classe de ativos vazia", () => {
    const empty: WalletSummary = {
      wallet: { name: "C", initialCashCents: 100, cashBalanceCents: 100 },
      positions: [],
      totals: { positionsValueCents: 0, equityCents: 100, returnFraction: 0 },
    };
    const data = toDashboardData(empty, [], { id: "u", username: "u" });
    expect(data.classes.map((c) => c.name)).toEqual([CASH_CLASS]);
    expect(data.transactions).toEqual([]);
  });
});

describe("painel de compra e venda", () => {
  function renderPanel(onTrade = vi.fn()) {
    render(
      <TradePanel
        assets={assets}
        assetsLoading={false}
        assetsError={null}
        cashBalanceCents={10_000}
        positions={summary.positions}
        submitting={false}
        onTrade={onTrade}
      />,
    );
    return onTrade;
  }

  it("calcula o total e bloqueia compra acima do saldo", () => {
    const onTrade = renderPanel();
    const quantity = screen.getByLabelText("Quantidade");
    fireEvent.change(quantity, { target: { value: "3" } });
    expect(screen.getByText("R$ 90,00")).toBeVisible();
    fireEvent.change(quantity, { target: { value: "4" } });
    expect(screen.getByText("Saldo insuficiente para esta compra.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Confirmar compra" })).toBeDisabled();
    fireEvent.change(quantity, { target: { value: "1,5" } });
    expect(screen.getByText(/quantidade inteira/)).toBeVisible();
    expect(onTrade).not.toHaveBeenCalled();
  });

  it("bloqueia venda maior que a posição", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Vender" }));
    fireEvent.change(screen.getByLabelText("Quantidade"), { target: { value: "7" } });
    expect(screen.getByText("Você tem só 6 em carteira.")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Ativo"), { target: { value: "ATIVOB" } });
    expect(screen.getByText("Você não tem este ativo na carteira.")).toBeVisible();
  });

  it("envia a operação e mostra sucesso ou o erro da API", async () => {
    const onTrade = vi
      .fn()
      .mockResolvedValueOnce({ operation: {}, balanceCents: 7_000, positionQuantity: 7 })
      .mockRejectedValueOnce(new ApiError(409, "Saldo insuficiente para concluir a compra."));
    renderPanel(onTrade);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar compra" }));
    expect(onTrade).toHaveBeenCalledWith({ side: "BUY", ticker: "ATIVOA", quantity: 1 });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Compra de 1 ATIVOA concluída. Saldo: R$ 70,00.",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirmar compra" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Saldo insuficiente para concluir a compra.",
      ),
    );
  });
});
