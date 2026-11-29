import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/api/client";

export function DeleteAccount({ remove }: { remove: (password: string) => Promise<void> }) {
  const [confirm, setConfirm] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    try {
      await remove(password);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPassword("");
      setBusy(false);
    }
  }

  return (
    <section aria-label="Excluir conta" className="rounded-3xl border border-border bg-card p-5">
      <h2 className="font-display font-bold">Configurações da conta</h2>
      {!confirm ? (
        <Button variant="outline" className="mt-3" onClick={() => setConfirm(true)}>
          Excluir minha conta
        </Button>
      ) : (
        <form onSubmit={submit} className="mt-3 space-y-3">
          <p className="text-sm text-muted-foreground">
            A exclusão é permanente. Tua carteira, operações e sessões serão apagadas.
          </p>
          <label className="block text-sm" htmlFor="delete-account-password">Confirma tua senha</label>
          <input
            id="delete-account-password"
            className="w-full rounded-xl border border-border bg-background p-3"
            type="password"
            autoComplete="current-password"
            maxLength={128}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            disabled={busy}
          />
          {error && <p role="alert" className="text-sm text-primary">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" type="submit" disabled={busy || !password}>
              {busy ? "Excluindo..." : "Excluir definitivamente"}
            </Button>
            <Button variant="outline" type="button" disabled={busy} onClick={() => {
              setConfirm(false);
              setError(null);
              setPassword("");
            }}>Cancelar</Button>
          </div>
        </form>
      )}
    </section>
  );
}
