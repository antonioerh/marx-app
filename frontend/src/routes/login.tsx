import { Link, Navigate, createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  ChartNoAxesCombined,
  CircleAlert,
  Eye,
  EyeOff,
  LoaderCircle,
} from "lucide-react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { useHydrated, useLogin, useSessionToken } from "@/hooks/use-auth";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [{ title: "Entrar | MARX" }, { name: "description", content: "Tela de acesso ao MARX." }],
  }),
  component: LoginPage,
});

/** Rota /login: liga a tela ao backend e entra no dashboard após confirmar a sessão. */
function LoginPage() {
  const token = useSessionToken();
  const navigate = useNavigate();
  const loginMutation = useLogin();

  if (token && !loginMutation.isPending && !loginMutation.isSuccess) {
    return <Navigate to="/" replace />;
  }

  return (
    <LoginScreen
      authenticate={async (credentials) => {
        const user = await loginMutation.mutateAsync(credentials);
        toast.success(`Bem-vindo de volta, ${user.username}!`);
        await navigate({ to: "/" });
      }}
      footer={import.meta.env["VITE_MARX_DEMO"] === "true" ? (
        <p className="text-center text-sm text-muted-foreground">Modo demonstração. Usa a conta fornecida para o pitch.</p>
      ) : (
        <p className="text-center text-sm text-muted-foreground">
          Ainda não tem conta?{" "}
          <Link to="/cadastro" className="font-medium text-primary hover:underline">
            Criar conta
          </Link>
        </p>
      )}
    />
  );
}

/** Mensagem do erro de login: o motivo da API quando houver, senão uma mensagem genérica. */
function loginErrorMessage(error: unknown) {
  if (error instanceof ApiError) return `Não foi possível entrar. ${error.message}`;
  return "Não foi possível entrar. Confere teus dados e tenta novamente.";
}

const inputStyle =
  "h-12 w-full rounded-xl border border-input bg-background/65 px-4 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-invalid:border-primary";

type Authenticate = (credentials: { username: string; password: string }) => Promise<void>;

export function LoginScreen({
  authenticate,
  footer,
}: {
  authenticate?: Authenticate;
  footer?: ReactNode;
}) {
  const userRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [invalidField, setInvalidField] = useState<"user" | "password" | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Antes da hidratação o clique enviaria o formulário pelo navegador, sem passar pela API.
  const hydrated = useHydrated();

  function clearFeedback() {
    setInvalidField(null);
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || !authenticate || !hydrated) return;
    const username = userRef.current?.value.trim();
    const password = passwordRef.current?.value;
    if (!username) {
      setInvalidField("user");
      userRef.current?.focus();
      return;
    }
    if (!password) {
      setInvalidField("password");
      passwordRef.current?.focus();
      return;
    }
    clearFeedback();
    setShowPassword(false);
    setLoading(true);
    try {
      await authenticate({ username, password });
    } catch (caught) {
      setError(loginErrorMessage(caught));
    } finally {
      if (passwordRef.current) passwordRef.current.value = "";
      setLoading(false);
    }
  }

  return (
    <main lang="pt-BR" className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto flex min-h-dvh max-w-[1440px] flex-col px-5 sm:px-10 lg:px-14">
        <header className="flex items-center justify-between gap-4 border-b border-border py-5 sm:py-7">
          <div className="flex items-center gap-3" aria-label="MARX">
            <span
              className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-red font-display text-lg font-bold shadow-red"
              aria-hidden="true"
            >
              M
            </span>
            <span className="font-display text-xl font-bold tracking-[0.14em]" aria-hidden="true">
              MARX
            </span>
          </div>
        </header>

        <div className="grid flex-1 items-center gap-8 py-9 sm:py-12 lg:grid-cols-[1.12fr_1fr] lg:gap-16">
          <section
            aria-label="Sobre o MARX"
            className="relative hidden min-h-[540px] flex-col justify-between overflow-hidden rounded-[2rem] border border-border bg-card p-9 lg:flex xl:p-12"
          >
            <div className="pointer-events-none absolute -top-24 -right-20 size-80 rounded-full bg-primary/10 blur-[90px]" />
            <div className="relative">
              <p className="flex items-center gap-3 text-xs font-bold tracking-[0.2em] text-muted-foreground uppercase">
                <span className="h-px w-8 bg-primary" /> Seu painel financeiro
              </p>
              <h2 className="mt-8 max-w-[13ch] font-display text-5xl leading-[1.02] font-bold tracking-tight xl:text-6xl">
                Teus investimentos, <span className="text-primary">num só lugar.</span>
              </h2>
              <p className="mt-5 max-w-sm text-sm leading-relaxed text-muted-foreground xl:text-base">
                Acompanha teu patrimônio, tuas posições e o desempenho da carteira.
              </p>
            </div>
            <ChartNoAxesCombined
              className="relative mt-8 size-14 text-primary"
              aria-hidden="true"
            />
          </section>

          <section aria-labelledby="login-title" className="mx-auto w-full max-w-md">
            <p className="mb-3 text-xs font-bold tracking-[0.2em] text-primary uppercase">Acesso</p>
            <h1
              id="login-title"
              className="font-display text-4xl font-bold tracking-tight sm:text-5xl"
            >
              Entra na tua conta
            </h1>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground sm:text-base">
              {authenticate
                ? "Usa tuas credenciais para entrar."
                : "O serviço de login ainda não está conectado."}
            </p>

            <form className="mt-8 space-y-5" onSubmit={handleSubmit} method="post" noValidate>
              <div>
                <label htmlFor="login-user" className="mb-2 block text-sm font-medium">
                  Usuário
                </label>
                <input
                  ref={userRef}
                  id="login-user"
                  className={inputStyle}
                  autoComplete="username"
                  required
                  disabled={loading || !authenticate}
                  aria-invalid={invalidField === "user"}
                  aria-describedby={invalidField === "user" ? "login-error" : undefined}
                  onChange={clearFeedback}
                />
              </div>
              <div>
                <label htmlFor="login-password" className="mb-2 block text-sm font-medium">
                  Senha
                </label>
                <div className="relative">
                  <input
                    ref={passwordRef}
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    className={inputStyle + " pr-14"}
                    autoComplete="current-password"
                    required
                    disabled={loading || !authenticate}
                    aria-invalid={invalidField === "password"}
                    aria-describedby={invalidField === "password" ? "login-error" : undefined}
                    onChange={clearFeedback}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                    disabled={loading || !authenticate}
                    onClick={() => setShowPassword((shown) => !shown)}
                    className="absolute inset-y-0 right-1 my-1 grid w-10 place-items-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                  >
                    {showPassword ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {invalidField && (
                <p
                  id="login-error"
                  role="alert"
                  className="flex items-center gap-2 text-sm text-primary"
                >
                  <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
                  {invalidField === "user" ? "Preenche o usuário." : "Preenche a senha."}
                </p>
              )}
              <button
                type="submit"
                disabled={loading || !authenticate || !hydrated}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-red px-4 text-sm font-bold text-primary-foreground shadow-red transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring disabled:opacity-70"
              >
                {loading ? (
                  <>
                    <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />{" "}
                    Validando…
                  </>
                ) : (
                  <>
                    Entrar <ArrowRight className="size-4" aria-hidden="true" />
                  </>
                )}
              </button>
              {error && (
                <p role="alert" className="text-sm text-primary">
                  {error}
                </p>
              )}
            </form>
            {footer && <div className="mt-6">{footer}</div>}
          </section>
        </div>

        <footer className="border-t border-border py-5 text-xs text-muted-foreground">MARX</footer>
      </div>
    </main>
  );
}
