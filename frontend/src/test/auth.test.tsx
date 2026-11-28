import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/client";
import { RegisterScreen } from "@/routes/cadastro";
import { LoginScreen } from "@/routes/login";

describe("Login integrado", () => {
  it("mostra o motivo devolvido pela API", async () => {
    const authenticate = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(401, "Usuário ou senha inválidos."));
    render(
      <LoginScreen authenticate={authenticate} footer={<a href="/cadastro">Criar conta</a>} />,
    );
    fireEvent.change(screen.getByLabelText("Usuário"), { target: { value: "ana" } });
    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "errada-123" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Usuário ou senha inválidos."),
    );
    expect(screen.getByRole("link", { name: "Criar conta" })).toBeVisible();
  });
});

describe("Cadastro", () => {
  function fill(username: string, password: string, confirm = password) {
    fireEvent.change(screen.getByLabelText("Usuário"), { target: { value: username } });
    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: password } });
    fireEvent.change(screen.getByLabelText("Confirmar senha"), { target: { value: confirm } });
    fireEvent.click(screen.getByRole("button", { name: /Criar conta/ }));
  }

  it("valida usuário, tamanho da senha e confirmação antes de enviar", () => {
    const register = vi.fn(async () => {});
    render(<RegisterScreen register={register} />);
    fill("a", "senha-segura");
    expect(screen.getByRole("alert")).toHaveTextContent("de 3 a 32 caracteres");
    fill("ana", "curta");
    expect(screen.getByRole("alert")).toHaveTextContent("pelo menos 8");
    fill("ana", "senha-segura", "senha-diferente");
    expect(screen.getByRole("alert")).toHaveTextContent("não conferem");
    expect(screen.getByLabelText("Confirmar senha")).toHaveFocus();
    expect(register).not.toHaveBeenCalled();
  });

  it("envia o usuário sem espaços e mostra erro da API", async () => {
    const register = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(409, "Este usuário já está em uso."));
    render(<RegisterScreen register={register} />);
    fill("  ana  ", "senha-segura");
    expect(register).toHaveBeenCalledWith({ username: "ana", password: "senha-segura" });
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Este usuário já está em uso."),
    );
    expect(screen.getByLabelText("Senha")).toHaveValue("");
  });
});
