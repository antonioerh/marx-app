import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LoginScreen } from "@/routes/login";

describe("Login", () => {
  it("não aceita credenciais enquanto o backend não está conectado", () => {
    render(<LoginScreen />);
    expect(screen.getByRole("button", { name: "Entrar" })).toBeDisabled();
    expect(screen.getByLabelText("Senha")).toBeDisabled();
    expect(screen.getByText("O serviço de login ainda não está conectado.")).toBeVisible();
  });

  it("valida os campos antes de chamar a integração", () => {
    const authenticate = vi.fn(async () => {});
    render(<LoginScreen authenticate={authenticate} />);
    const user = screen.getByLabelText("Usuário");
    const password = screen.getByLabelText("Senha");
    const submit = screen.getByRole("button", { name: "Entrar" });
    fireEvent.click(submit);
    expect(user).toHaveFocus();
    fireEvent.change(user, { target: { value: "user" } });
    fireEvent.click(submit);
    expect(password).toHaveFocus();
    expect(authenticate).not.toHaveBeenCalled();
  });

  it("envia somente para a integração fornecida e trata falha sem autenticar", async () => {
    const authenticate = vi.fn().mockRejectedValueOnce(new Error("indisponível"));
    render(<LoginScreen authenticate={authenticate} />);
    const user = screen.getByLabelText("Usuário");
    const password = screen.getByLabelText("Senha");
    fireEvent.click(screen.getByRole("button", { name: "Mostrar senha" }));
    expect(password).toHaveAttribute("type", "text");
    fireEvent.change(user, { target: { value: "  user  " } });
    fireEvent.change(password, { target: { value: "  senha-teste  " } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(authenticate).toHaveBeenCalledWith({ username: "user", password: "  senha-teste  " });
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível entrar."),
    );
    expect(password).toHaveValue("");
    expect(password).toHaveAttribute("type", "password");
  });
});
