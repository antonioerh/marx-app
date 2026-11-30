import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { deleteAccount, getMe, login, logout, register, type Credentials, type User } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { getToken, setToken, subscribeToken } from "@/lib/api/session";

export const authKeys = { me: ["auth", "me"] as const };

const noopSubscribe = () => () => {};

/** false no servidor e na primeira renderização do navegador; true depois da hidratação. */
export function useHydrated() {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

/** Token atual; reage a login, logout e sessão expirada. No servidor é sempre null. */
export function useSessionToken() {
  return useSyncExternalStore(subscribeToken, getToken, () => null);
}

/** Usuário da sessão, confirmado no backend. */
export function useCurrentUser() {
  const token = useSessionToken();
  const query = useQuery({
    queryKey: authKeys.me,
    queryFn: ({ signal }) => getMe(signal).then((data) => data.user),
    enabled: Boolean(token),
    staleTime: 5 * 60 * 1000,
  });

  // Token rejeitado pelo servidor (expirado ou revogado): descarta e volta ao login.
  useEffect(() => {
    if (query.error instanceof ApiError && query.error.isUnauthorized) setToken(null);
  }, [query.error]);

  return { ...query, token };
}

function useStartSession() {
  const queryClient = useQueryClient();
  return ({ token, user }: { token: string; user: User }) => {
    queryClient.clear();
    setToken(token);
    queryClient.setQueryData(authKeys.me, user);
    return user;
  };
}

export function useLogin() {
  const start = useStartSession();
  return useMutation({ mutationFn: (credentials: Credentials) => login(credentials).then(start) });
}

export function useRegister() {
  const start = useStartSession();
  return useMutation({
    mutationFn: (credentials: Credentials) => register(credentials).then(start),
  });
}

export function useDeleteAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteAccount,
    onSuccess: () => {
      setToken(null);
      queryClient.clear();
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      try {
        await logout();
      } catch {
        // Mesmo se o servidor falhar, a sessão local é encerrada.
      }
    },
    onSettled: () => {
      setToken(null);
      queryClient.clear();
    },
  });
}
