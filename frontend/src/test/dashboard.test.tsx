import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DashboardScreen, type DashboardData } from "@/routes/index";

describe("Dashboard", () => {
  it("mantém os estados vazios e não publica valores de exemplo", () => {
    render(<DashboardScreen />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("—");
    expect(screen.getByText("Histórico de patrimônio indisponível.")).toBeVisible();
    expect(screen.queryByText("XP Investimentos")).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Transações" })[0]);
    expect(screen.getByText("Sem transações disponíveis.")).toBeVisible();
    fireEvent.click(screen.getAllByRole("button", { name: "Perfil" })[0]);
    expect(screen.getByText("Perfil indisponível")).toBeVisible();
  });

  it("mostra dados fornecidos pelo adaptador, inclusive saldo zero real", () => {
    const dashboard: DashboardData = {
      total: 0,
      banks: [],
      classes: [],
      assets: {},
      history: {},
      notifications: [],
      transactions: [
        {
          id: "op1",
          desc: "Compra da API",
          bank: "Corretora",
          type: "Aportes",
          date: "28/11",
          v: 100,
        },
      ],
      profile: { name: "Pessoa autenticada" },
    };
    render(<DashboardScreen dashboard={dashboard} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("0,00");
    fireEvent.click(screen.getAllByRole("button", { name: "Transações" })[0]);
    expect(screen.getByText("Compra da API")).toBeVisible();
  });
});
