import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSessionToken } from "@/hooks/use-auth";
import {
  cdb,
  getAssets,
  getOperations,
  getWallet,
  trade,
  type CdbInput,
  type CdbSide,
  type TradeInput,
  type TradeSide,
} from "@/lib/api/wallet";

export const walletKeys = {
  summary: ["wallet", "summary"] as const,
  operations: ["wallet", "operations"] as const,
  assets: ["assets"] as const,
};

export function useWallet() {
  const token = useSessionToken();
  return useQuery({
    queryKey: walletKeys.summary,
    queryFn: ({ signal }) => getWallet(signal),
    enabled: Boolean(token),
  });
}

export function useOperations() {
  const token = useSessionToken();
  return useQuery({
    queryKey: walletKeys.operations,
    queryFn: ({ signal }) => getOperations(signal),
    enabled: Boolean(token),
  });
}

export function useAssets() {
  const token = useSessionToken();
  return useQuery({
    queryKey: walletKeys.assets,
    queryFn: ({ signal }) => getAssets(signal),
    enabled: Boolean(token) && import.meta.env["VITE_MARX_DEMO"] === "true",
    staleTime: 60 * 1000,
  });
}

/** Compra ou venda; ao concluir, recarrega saldo, posições e histórico. */
export function useTrade() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ side, ...input }: TradeInput & { side: TradeSide }) => trade(side, input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: walletKeys.summary }),
        queryClient.invalidateQueries({ queryKey: walletKeys.operations }),
      ]),
  });
}

/** Aplicação ou resgate de CDB; ao concluir, recarrega saldo, posições e histórico. */
export function useCdb() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ side, ...input }: CdbInput & { side: CdbSide }) => cdb(side, input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: walletKeys.summary }),
        queryClient.invalidateQueries({ queryKey: walletKeys.operations }),
      ]),
  });
}
