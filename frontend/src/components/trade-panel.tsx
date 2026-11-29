import { CircleAlert, LoaderCircle } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/api/client";
import {
  formatCents,
  lookupAsset,
  type Asset,
  type Position,
  type TradeInput,
  type TradeResult,
  type TradeSide,
} from "@/lib/api/wallet";

type TradePanelProps = {
  assets: Asset[] | undefined;
  assetsLoading: boolean;
  assetsError: unknown;
  cashBalanceCents: number;
  positions: Position[];
  submitting: boolean;
  onTrade: (input: TradeInput & { side: TradeSide }) => Promise<TradeResult>;
};

const fieldStyle =
  "h-11 w-full rounded-xl border border-input bg-background/65 px-3 text-sm text-foreground focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-invalid:border-primary";

/** Formulário de compra e venda simuladas. O preço vem do backend (preço de referência). */
export function TradePanel({
  assets,
  assetsLoading,
  assetsError,
  cashBalanceCents,
  positions,
  submitting,
  onTrade,
}: TradePanelProps) {
  const [side, setSide] = useState<TradeSide>("BUY");
  const [ticker, setTicker] = useState("");
  const [quantityText, setQuantityText] = useState("1");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<Asset | null>(null);
  const choices = new Map<string, Asset>();
  for (const item of assets ?? []) choices.set(item.ticker, item);
  for (const item of positions) {
    if (item.referencePriceCents !== null) {
      choices.set(item.ticker, { ticker: item.ticker, name: item.name, referencePriceCents: item.referencePriceCents });
    }
  }
  if (found) choices.set(found.ticker, found);
  const available = [...choices.values()];
  const firstTicker = available[0]?.ticker;

  useEffect(() => {
    if (!ticker && firstTicker) setTicker(firstTicker);
  }, [firstTicker, ticker]);

  const asset = available?.find((item) => item.ticker === ticker);
  const owned = positions.find((p) => p.ticker === ticker)?.quantity ?? 0;
  const quantity = /^\d+$/.test(quantityText) ? Number(quantityText) : NaN;
  const validQuantity = Number.isSafeInteger(quantity) && quantity > 0;
  const totalCents = asset && validQuantity ? asset.referencePriceCents * quantity : null;

  let hint: string | null = null;
  if (!validQuantity && quantityText !== "")
    hint = "Informe uma quantidade inteira maior que zero.";
  else if (side === "BUY" && totalCents !== null && totalCents > cashBalanceCents) {
    hint = "Saldo insuficiente para esta compra.";
  } else if (side === "SELL" && validQuantity && quantity > owned) {
    hint =
      owned === 0 ? "Você não tem este ativo na carteira." : `Você tem só ${owned} em carteira.`;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || !asset || !validQuantity || hint) return;
    setError(null);
    setSuccess(null);
    try {
      const result = await onTrade({ side, ticker: asset.ticker, quantity });
      const verb = side === "BUY" ? "Compra" : "Venda";
      setSuccess(
        `${verb} de ${quantity} ${asset.ticker} concluída. Saldo: ${formatCents(result.balanceCents)}.`,
      );
      setQuantityText("1");
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }

  return (
    <section aria-labelledby="trade-title" className="rounded-3xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="trade-title" className="font-display text-lg font-bold">
          Comprar ou vender
        </h2>
        <p className="text-xs text-muted-foreground">
          Saldo disponível:{" "}
          <span className="font-medium text-foreground tabular-nums">
            {formatCents(cashBalanceCents)}
          </span>
        </p>
      </div>

      <p className="mt-2 text-xs text-muted-foreground">
        Operações simuladas. O preço é atualizado na confirmação e pode diferir da estimativa.
      </p>
      <div className="mt-4 flex gap-2">
        <label className="sr-only" htmlFor="quote-ticker">
          Código do ativo
        </label>
        <input
          id="quote-ticker"
          className={fieldStyle}
          value={search}
          onChange={(event) => setSearch(event.target.value.toUpperCase())}
          placeholder="Código do ativo, ex.: PETR4"
        />
        <Button
          type="button"
          onClick={async () => {
            setError(null);
            try {
              const result = await lookupAsset(search);
              setFound(result);
              setTicker(result.ticker);
            } catch (caught) {
              setError(errorMessage(caught));
            }
          }}
        >
          Consultar
        </Button>
      </div>
      {error && !available?.length && (
        <p role="alert" className="mt-2 text-sm text-primary">
          {error}
        </p>
      )}

      {assetsLoading && (
        <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
          Carregando ativos…
        </p>
      )}
      {!assetsLoading && assetsError != null && (
        <p role="alert" className="mt-4 text-sm text-primary">
          Não foi possível carregar os ativos. {errorMessage(assetsError)}
        </p>
      )}
      {!assetsLoading && assetsError == null && assets?.length === 0 && (
        <p className="mt-4 text-sm text-muted-foreground">Nenhum ativo disponível para negociar.</p>
      )}

      {available && available.length > 0 && (
        <form className="mt-4 space-y-4" onSubmit={handleSubmit} noValidate>
          <div
            role="group"
            aria-label="Tipo de operação"
            className="flex gap-1 rounded-full bg-secondary p-1"
          >
            {(["BUY", "SELL"] as const).map((option) => (
              <Button
                key={option}
                type="button"
                variant="ghost"
                aria-pressed={side === option}
                onClick={() => {
                  setSide(option);
                  setError(null);
                  setSuccess(null);
                }}
                className={`flex-1 rounded-full py-2 text-xs font-medium ${side === option ? "bg-primary text-primary-foreground shadow-red hover:bg-primary" : "text-muted-foreground"}`}
              >
                {option === "BUY" ? "Comprar" : "Vender"}
              </Button>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_120px]">
            <div>
              <label htmlFor="trade-asset" className="mb-1.5 block text-sm font-medium">
                Ativo
              </label>
              <select
                id="trade-asset"
                className={fieldStyle}
                value={ticker}
                disabled={submitting}
                onChange={(event) => {
                  setTicker(event.target.value);
                  setError(null);
                }}
              >
                {available.map((item) => (
                  <option key={item.ticker} value={item.ticker}>
                    {item.ticker} · {item.name} · {formatCents(item.referencePriceCents)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="trade-quantity" className="mb-1.5 block text-sm font-medium">
                Quantidade
              </label>
              <input
                id="trade-quantity"
                className={fieldStyle}
                inputMode="numeric"
                value={quantityText}
                disabled={submitting}
                aria-invalid={Boolean(hint)}
                aria-describedby={hint ? "trade-hint" : undefined}
                onChange={(event) => {
                  setQuantityText(event.target.value.trim());
                  setError(null);
                }}
              />
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-2 rounded-2xl bg-secondary px-4 py-3 text-sm">
            <dt className="text-muted-foreground">Preço unitário</dt>
            <dd className="text-right tabular-nums">
              {asset ? formatCents(asset.referencePriceCents) : "—"}
            </dd>
            <dt className="text-muted-foreground">Total estimado</dt>
            <dd className="text-right font-medium tabular-nums">
              {totalCents === null ? "—" : formatCents(totalCents)}
            </dd>
            <dt className="text-muted-foreground">Em carteira</dt>
            <dd className="text-right tabular-nums">{owned}</dd>
          </dl>

          {hint && (
            <p id="trade-hint" className="flex items-center gap-2 text-sm text-primary">
              <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
              {hint}
            </p>
          )}

          <Button
            type="submit"
            disabled={submitting || !asset || !validQuantity || Boolean(hint)}
            className="h-11 w-full rounded-xl bg-gradient-red font-bold text-primary-foreground shadow-red"
          >
            {submitting ? (
              <>
                <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
                Enviando…
              </>
            ) : side === "BUY" ? (
              "Confirmar compra"
            ) : (
              "Confirmar venda"
            )}
          </Button>

          {error && (
            <p role="alert" className="text-sm text-primary">
              Operação não concluída. {error}
            </p>
          )}
          {success && (
            <p role="status" className="text-sm text-foreground">
              {success}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
