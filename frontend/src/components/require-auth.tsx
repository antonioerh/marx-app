import { Navigate } from "@tanstack/react-router";
import { LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useCurrentUser, useHydrated } from "@/hooks/use-auth";
import type { User } from "@/lib/api/auth";
import { errorMessage } from "@/lib/api/client";

export function FullScreenMessage({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-5 text-foreground">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">{children}</div>
    </main>
  );
}

/**
 * Protege telas que exigem login: sem sessão vai para /login; enquanto confirma a sessão
 * mostra um carregamento; se o backend estiver fora, mostra o erro com opção de tentar de novo.
 */
export function RequireAuth({ children }: { children: (user: User) => ReactNode }) {
  const hydrated = useHydrated();
  const { token, data: user, error, isPending, refetch, isFetching } = useCurrentUser();

  if (hydrated && !token) return <Navigate to="/login" replace />;

  if (user) return <>{children(user)}</>;

  if (hydrated && error && !isPending) {
    return (
      <FullScreenMessage>
        <p className="font-display text-xl font-bold">Não foi possível abrir sua conta</p>
        <p role="alert" className="text-sm text-muted-foreground">
          {errorMessage(error)}
        </p>
        <Button onClick={() => void refetch()} disabled={isFetching}>
          Tentar novamente
        </Button>
      </FullScreenMessage>
    );
  }

  return (
    <FullScreenMessage>
      <LoaderCircle className="size-6 text-primary motion-safe:animate-spin" aria-hidden="true" />
      <p className="text-sm text-muted-foreground">Carregando sua conta…</p>
    </FullScreenMessage>
  );
}
