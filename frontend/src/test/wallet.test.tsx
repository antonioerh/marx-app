import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TradePanel } from "@/components/trade-panel";
import { ApiError } from "@/lib/api/client";
import {
  parseReaisToCents,
  type Asset,
  type Operation,
  type WalletSummary,
} from "@/lib/api/wallet";
import { CASH_CLASS, CDB_CLASS, POSITIONS_CLASS, toDashboardData } from "@/lib/dashboard-adapter";

const summary: WalletSummary = {
  wallet: { name: "Carteira de ana", initialCashCents: 1_000_000, cashBalanceCents: 985_600 },
  positions: [
    {
      ticker: "ATIVOA",
      name: "Ativo A (fictício)",
      institution: "XP",
      quantity: 6,
      averagePriceCents: 2400,
      referencePriceCents: 3000,
      costCents: 14_400,
      marketValueCents: 18_000,
      returnFraction: 0.25,
      dailyChangeFraction: -0.015,
    },
  ],
  cdb: [],
  institutions: [
    { code: "XP", name: "XP Investimentos", stocksCents: 18_000, cdbCents: 0, valueCents: 18_000 },
    { code: "NU", name: "Nubank", stocksCents: 0, cdbCents: 0, valueCents: 0 },
    { code: "MP", name: "Mercado Pago", stocksCents: 0, cdbCents: 0, valueCents: 0 },
  ],
  totals: {
    positionsValueCents: 18_000,
    cdbValueCents: 0,
    equityCents: 1_003_600,
    returnFraction: 0.0036,
  },
};

const operations: Operation[] = [
  {
    id: "op-2",
    type: "SELL",
    asset: "ATIVOA",
    quantity: 4,
    unitPriceCents: 2400,
    totalValueCents: 9_600,
    institution: "XP",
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
      positions: [
        {
          ...summary.positions[0]!,
          referencePriceCents: null,
          returnFraction: null,
          dailyChangeFraction: null,
        },
      ],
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
    expect(data.assets[POSITIONS_CLASS]?.[0]).toMatchObject({
      n: "ATIVOA · 6 ações",
      b: "XP",
      v: 180,
      r: 0.25,
      dailyChange: -0.015,
    });
    expect(data.banks.map((b) => [b.short, b.name, b.value, b.ret])).toEqual([
      ["XP", "XP Investimentos", 180, 0.25],
      ["NU", "Nubank", 0, null],
      ["MP", "Mercado Pago", 0, null],
    ]);
    expect(data.totalReturn).toBe(0.0036);
    expect(data.transactions[0]).toMatchObject({
      desc: "Venda de 4 ATIVOA × R$\u00a024,00",
      bank: "XP Investimentos",
      type: "Vendas",
      date: "28/11/2026",
      v: 96,
    });
    expect(data.profile).toEqual({ name: "ana", description: "Carteira de ana" });
  });

  it("mostra CDB por instituição e aplicações como transações de CDB", () => {
    const data = toDashboardData(
      {
        ...summary,
        cdb: [{ institution: "MP", product: "CDB", investedCents: 2_000 }],
        totals: { ...summary.totals, cdbValueCents: 2_000 },
      },
      [
        {
          id: "c1",
          type: "CDB_APPLY",
          asset: "CDB",
          quantity: null,
          unitPriceCents: null,
          totalValueCents: 2_000,
          institution: "MP",
          executedAt: "2026-11-28T15:00:00Z",
        },
      ],
      { id: "u1", username: "ana" },
    );
    expect(data.classes.map((c) => c.name)).toEqual([POSITIONS_CLASS, CDB_CLASS, CASH_CLASS]);
    expect(data.assets[CDB_CLASS]).toEqual([{ n: "CDB · Mercado Pago", b: "MP", v: 20, r: null }]);
    expect(data.transactions[0]).toMatchObject({
      desc: "Aplicação de R$\u00a020,00 em CDB",
      bank: "Mercado Pago",
      type: "CDB",
      v: -20,
    });
  });

  it("carteira nova mostra só o saldo, sem classe de ativos vazia", () => {
    const empty: WalletSummary = {
      wallet: { name: "C", initialCashCents: 100, cashBalanceCents: 100 },
      positions: [],
      cdb: [],
      institutions: [],
      totals: { positionsValueCents: 0, cdbValueCents: 0, equityCents: 100, returnFraction: 0 },
    };
    const data = toDashboardData(empty, [], { id: "u", username: "u" });
    expect(data.classes.map((c) => c.name)).toEqual([CASH_CLASS]);
    expect(data.transactions).toEqual([]);
  });
});

describe("painel de investimento", () => {
  function renderPanel(onTrade = vi.fn(), onCdb = vi.fn()) {
    render(
      <TradePanel
        assets={assets}
        assetsLoading={false}
        assetsError={null}
        cashBalanceCents={10_000}
        positions={summary.positions}
        cdb={[{ institution: "MP", product: "CDB", investedCents: 500 }]}
        submitting={false}
        onTrade={onTrade}
        onCdb={onCdb}
      />,
    );
    return onTrade;
  }

  it("ações: total é quantidade × preço cheio e bloqueia compra acima do saldo", () => {
    const onTrade = renderPanel();
    const quantity = screen.getByLabelText("Quantidade de ações");
    fireEvent.change(quantity, { target: { value: "3" } });
    expect(screen.getByText("3 × R$ 30,00 = R$ 90,00")).toBeVisible();
    expect(screen.getByText("3 ações")).toBeVisible();
    fireEvent.change(quantity, { target: { value: "4" } });
    expect(screen.getByText(/dá para comprar até 3 ações/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Confirmar compra" })).toBeDisabled();
    fireEvent.change(quantity, { target: { value: "20,00" } });
    expect(screen.getByText(/Informe quantas ações/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Confirmar compra" })).toBeDisabled();
    expect(onTrade).not.toHaveBeenCalled();
  });

  it("bloqueia venda maior que a posição na instituição escolhida", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Vender" }));
    fireEvent.change(screen.getByLabelText("Quantidade de ações"), { target: { value: "7" } });
    expect(screen.getByText("Você tem só 6 na XP Investimentos.")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Instituição"), { target: { value: "NU" } });
    expect(screen.getByText("Você não tem este ativo na Nubank.")).toBeVisible();
  });

  it("CDB aceita qualquer valor em reais, por instituição", async () => {
    const onCdb = vi
      .fn()
      .mockResolvedValue({ operation: {}, balanceCents: 7_963, investedCents: 2_537 });
    render(
      <TradePanel
        assets={assets}
        assetsLoading={false}
        assetsError={null}
        cashBalanceCents={10_000}
        positions={[]}
        cdb={[{ institution: "MP", product: "CDB", investedCents: 500 }]}
        submitting={false}
        onTrade={vi.fn()}
        onCdb={onCdb}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "CDB" }));
    fireEvent.change(screen.getByLabelText("Instituição"), { target: { value: "MP" } });
    expect(screen.getByText("R$ 5,00")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Valor (R$)"), { target: { value: "200,01" } });
    expect(screen.getByText("Saldo insuficiente para esta aplicação.")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Valor (R$)"), { target: { value: "20,37" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar aplicação" }));
    expect(onCdb).toHaveBeenCalledWith({ side: "APPLY", institution: "MP", amountCents: 2_037 });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Aplicação de R$ 20,37 em CDB na Mercado Pago",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Resgatar" }));
    fireEvent.change(screen.getByLabelText("Valor (R$)"), { target: { value: "6" } });
    expect(screen.getByText("Você tem R$ 5,00 em CDB na Mercado Pago.")).toBeVisible();
  });

  it("converte reais em centavos no formato brasileiro", () => {
    expect(parseReaisToCents("20")).toBe(2_000);
    expect(parseReaisToCents("20,5")).toBe(2_050);
    expect(parseReaisToCents("20.50")).toBe(2_050);
    expect(parseReaisToCents("1.234,56")).toBe(123_456);
    expect(parseReaisToCents("1.234")).toBe(123_400);
    expect(parseReaisToCents("R$ 10,00")).toBe(1_000);
    expect(parseReaisToCents("0")).toBeNull();
    expect(parseReaisToCents("abc")).toBeNull();
  });

  it("envia a operação e mostra sucesso ou o erro da API", async () => {
    const onTrade = vi
      .fn()
      .mockResolvedValueOnce({ operation: {}, balanceCents: 7_000, positionQuantity: 7 })
      .mockRejectedValueOnce(new ApiError(409, "Saldo insuficiente para concluir a compra."));
    renderPanel(onTrade);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar compra" }));
    expect(onTrade).toHaveBeenCalledWith({
      side: "BUY",
      ticker: "ATIVOA",
      quantity: 1,
      institution: "XP",
    });
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Compra de 1 ATIVOA na XP Investimentos concluída. Saldo: R$ 70,00.",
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
