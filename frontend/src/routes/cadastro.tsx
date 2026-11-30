import { Link, Navigate, createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowRight, CircleAlert, LoaderCircle } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { useHydrated, useRegister, useSessionToken } from "@/hooks/use-auth";
import { MIN_PASSWORD_LENGTH, USERNAME_PATTERN, type Credentials } from "@/lib/api/auth";
import { errorMessage } from "@/lib/api/client";

export const Route = createFileRoute("/cadastro")({
  head: () => ({
    meta: [
      { title: "Criar conta | MARX" },
      { name: "description", content: "Crie sua conta no MARX." },
    ],
  }),
  component: RegisterPage,
});

/** Rota /cadastro: cria a conta (com carteira simulada) e já entra no dashboard. */
function RegisterPage() {
  const token = useSessionToken();
  const navigate = useNavigate();
  const registerMutation = useRegister();

  if (import.meta.env["VITE_MARX_DEMO"] === "true") return <Navigate to="/login" replace />;

  if (token && !registerMutation.isPending && !registerMutation.isSuccess) {
    return <Navigate to="/" replace />;
  }

  return (
    <RegisterScreen
      register={async (credentials) => {
        const user = await registerMutation.mutateAsync(credentials);
        toast.success(`Conta criada! Bem-vindo, ${user.username}.`);
        await navigate({ to: "/" });
      }}
      footer={
        <p className="text-center text-sm text-muted-foreground">
          Já tem conta?{" "}
          <Link to="/login" className="font-medium text-primary hover:underline">
            Entrar
          </Link>
        </p>
      }
    />
  );
}

const inputStyle =
  "h-12 w-full rounded-xl border border-input bg-background/65 px-4 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-invalid:border-primary";

type Field = "username" | "password" | "confirm";

function validate(username: string, password: string, confirm: string): [Field, string] | null {
  if (!USERNAME_PATTERN.test(username)) {
    return ["username", "Usa de 3 a 32 caracteres: letras, números, ponto, hífen ou sublinhado."];
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return ["password", `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`];
  }
  if (password !== confirm) return ["confirm", "As senhas não conferem."];
  return null;
}

export function RegisterScreen({
  register,
  footer,
}: {
  register: (credentials: Credentials) => Promise<void>;
  footer?: ReactNode;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [invalid, setInvalid] = useState<[Field, string] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Antes da hidratação o clique enviaria o formulário pelo navegador, sem passar pela API.
  const hydrated = useHydrated();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || !hydrated) return;
    const trimmed = username.trim();
    const problem = validate(trimmed, password, confirm);
    setInvalid(problem);
    setError(null);
    if (problem) {
      document.getElementById(`register-${problem[0]}`)?.focus();
      return;
    }
    setLoading(true);
    try {
      await register({ username: trimmed, password });
    } catch (caught) {
      setError(errorMessage(caught));
      setPassword("");
      setConfirm("");
    } finally {
      setLoading(false);
    }
  }

  const fieldProps = (field: Field) => ({
    id: `register-${field}`,
    className: inputStyle,
    disabled: loading,
    required: true,
    "aria-invalid": invalid?.[0] === field,
    "aria-describedby": invalid?.[0] === field ? "register-invalid" : undefined,
  });

  return (
    <main lang="pt-BR" className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto flex min-h-dvh max-w-[1440px] flex-col px-5 sm:px-10 lg:px-14">
        <header className="flex items-center gap-3 border-b border-border py-5 sm:py-7">
          <span
            className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-red font-display text-lg font-bold shadow-red"
            aria-hidden="true"
          >
            M
          </span>
          <span className="font-display text-xl font-bold tracking-[0.14em]">MARX</span>
        </header>

        <section
          aria-labelledby="register-title"
          className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-9 sm:py-12"
        >
          <p className="mb-3 text-xs font-bold tracking-[0.2em] text-primary uppercase">Cadastro</p>
          <h1
            id="register-title"
            className="font-display text-4xl font-bold tracking-tight sm:text-5xl"
          >
            Cria tua conta
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Tua carteira simulada começa com R$ 10.000,00 para testar compras e vendas.
          </p>

          <form className="mt-8 space-y-5" onSubmit={handleSubmit} noValidate>
            <div>
              <label htmlFor="register-username" className="mb-2 block text-sm font-medium">
                Usuário
              </label>
              <input
                {...fieldProps("username")}
                autoComplete="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="register-password" className="mb-2 block text-sm font-medium">
                Senha
              </label>
              <input
                {...fieldProps("password")}
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="register-confirm" className="mb-2 block text-sm font-medium">
                Confirmar senha
              </label>
              <input
                {...fieldProps("confirm")}
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
              />
            </div>

            {invalid && (
              <p
                id="register-invalid"
                role="alert"
                className="flex items-center gap-2 text-sm text-primary"
              >
                <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
                {invalid[1]}
              </p>
            )}
            <button
              type="submit"
              disabled={loading || !hydrated}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-red px-4 text-sm font-bold text-primary-foreground shadow-red transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring disabled:opacity-70"
            >
              {loading ? (
                <>
                  <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />{" "}
                  Criando…
                </>
              ) : (
                <>
                  Criar conta <ArrowRight className="size-4" aria-hidden="true" />
                </>
              )}
            </button>
            {error && (
              <p role="alert" className="text-sm text-primary">
                Não foi possível criar a conta. {error}
              </p>
            )}
          </form>
          {footer && <div className="mt-6">{footer}</div>}
        </section>

        <footer className="border-t border-border py-5 text-xs text-muted-foreground">MARX</footer>
      </div>
    </main>
  );
}
