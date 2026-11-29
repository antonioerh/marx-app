import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DeleteAccount } from "@/components/delete-account";

it("requires confirmation and sends only the typed password", async () => {
  const remove = vi.fn().mockResolvedValue(undefined);
  render(<DeleteAccount remove={remove} />);
  fireEvent.click(screen.getByRole("button", { name: "Excluir minha conta" }));
  expect(screen.getByRole("button", { name: "Excluir definitivamente" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Excluir minha conta" }));
  fireEvent.change(screen.getByLabelText("Confirma tua senha"), { target: { value: "senha-de-teste" } });
  fireEvent.click(screen.getByRole("button", { name: "Excluir definitivamente" }));
  await waitFor(() => expect(remove).toHaveBeenCalledExactlyOnceWith("senha-de-teste"));
});