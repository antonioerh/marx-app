import { CircleAlert, LoaderCircle } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/api/client";
import {
  formatCents,
  INSTITUTIONS,
  institutionName,
  lookupAsset,
  maxWholeShares,
  parseReaisToCents,
  type Asset,
  type CdbHolding,
  type CdbInput,
  type CdbResult,
  type CdbSide,
  type InstitutionCode,
  type Position,
  type TradeInput,
  type TradeResult,
  type TradeSide,
} from "@/lib/api/wallet";

type Product = "STOCK" | "CDB";

type TradePanelProps = {
  assets: Asset[] | undefined;
  assetsLoading: boolean;
  assetsError: unknown;
  cashBalanceCents: number;
  positions: Position[];
  cdb?: CdbHolding[];
  submitting: boolean;
  onTrade: (input: TradeInput & { side: TradeSide }) => Promise<TradeResult>;
  onCdb?: (input: CdbInput & { side: CdbSide }) => Promise<CdbResult>;
};

const fieldStyle =
  "h-11 w-full rounded-xl border border-input bg-background/65 px-3 text-sm text-foreground focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-invalid:border-primary";

function Toggle<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-full bg-secondary p-1">
      {options.map(([option, text]) => (
        <Button
          key={option}
          type="button"
          variant="ghost"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={`flex-1 rounded-full py-2 text-xs font-medium ${value === option ? "bg-primary text-primary-foreground shadow-red hover:bg-primary" : "text-muted-foreground"}`}
        >
          {text}
        </Button>
      ))}
    </div>
  );
}

/**
 * Investimento simulado distribuído por instituição.
 * Ações: só quantidade inteira, ao preço cheio da cotação (ex.: 2 × R$ 21,00 = R$ 42,00).
 * CDB: qualquer valor em reais.
 */
export function TradePanel({
  assets,
  assetsLoading,
  assetsError,
  cashBalanceCents,
  positions,
  cdb = [],
  submitting,
  onTrade,
  onCdb,
}: TradePanelProps) {
  const [product, setProduct] = useState<Product>("STOCK");
  const [side, setSide] = useState<TradeSide>("BUY");
  const [cdbSide, setCdbSide] = useState<CdbSide>("APPLY");
  const [institution, setInstitution] = useState<InstitutionCode>("XP");
  const [ticker, setTicker] = useState("");
  const [quantityText, setQuantityText] = useState("1");
  const [amountText, setAmountText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<Asset | null>(null);
  const choices = new Map<string, Asset>();
  for (const item of assets ?? []) choices.set(item.ticker, item);
  for (const item of positions) {
    if (item.referencePriceCents !== null) {
      choices.set(item.ticker, {
        ticker: item.ticker,
        name: item.name,
        referencePriceCents: item.referencePriceCents,
      });
    }
  }
  if (found) choices.set(found.ticker, found);
  const available = [...choices.values()];
  const firstTicker = available[0]?.ticker;

  useEffect(() => {
    if (!ticker && firstTicker) setTicker(firstTicker);
  }, [firstTicker, ticker]);

  const resetMessages = () => {
    setError(null);
    setSuccess(null);
  };

  // Ações
  const asset = available.find((item) => item.ticker === ticker);
  const owned =
    positions.find((p) => p.ticker === ticker && p.institution === institution)?.quantity ?? 0;
  const quantity = /^\d+$/.test(quantityText) ? Number(quantityText) : NaN;
  const validQuantity = Number.isSafeInteger(quantity) && quantity > 0;
  const totalCents = asset && validQuantity ? asset.referencePriceCents * quantity : null;
  const maxShares = asset ? maxWholeShares(cashBalanceCents, asset.referencePriceCents) : 0;

  // CDB
  const amountCents = parseReaisToCents(amountText);
  const investedCdb = cdb.find((item) => item.institution === institution)?.investedCents ?? 0;

  let hint: string | null = null;
  if (product === "STOCK") {
    if (!validQuantity && quantityText !== "")
      hint = /[.,]/.test(quantityText)
        ? "Ações são compradas em unidades inteiras. Informe quantas ações, não o valor em reais."
        : "Informe uma quantidade inteira de ações maior que zero.";
    else if (side === "BUY" && totalCents !== null && totalCents > cashBalanceCents) {
      hint =
        maxShares === 0
          ? "Saldo insuficiente para comprar 1 ação deste ativo."
          : `Saldo insuficiente. Com seu saldo dá para comprar até ${maxShares} ${maxShares === 1 ? "ação" : "ações"}.`;
    } else if (side === "SELL" && validQuantity && quantity > owned) {
      hint =
        owned === 0
          ? `Você não tem este ativo na ${institutionName(institution)}.`
          : `Você tem só ${owned} na ${institutionName(institution)}.`;
    }
  } else if (amountText !== "" && amountCents === null) {
    hint = "Informe um valor em reais maior que zero, ex.: 20,00.";
  } else if (cdbSide === "APPLY" && amountCents !== null && amountCents > cashBalanceCents) {
    hint = "Saldo insuficiente para esta aplicação.";
  } else if (cdbSide === "REDEEM" && amountCents !== null && amountCents > investedCdb) {
    hint =
      investedCdb === 0
        ? `Você não tem CDB na ${institutionName(institution)}.`
        : `Você tem ${formatCents(investedCdb)} em CDB na ${institutionName(institution)}.`;
  }

  const canSubmit =
    !submitting &&
    !hint &&
    (product === "STOCK"
      ? Boolean(asset) && validQuantity
      : amountCents !== null && Boolean(onCdb));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    resetMessages();
    const bank = institutionName(institution);
    try {
      if (product === "STOCK" && asset) {
        const result = await onTrade({ side, ticker: asset.ticker, quantity, institution });
        const verb = side === "BUY" ? "Compra" : "Venda";
        setSuccess(
          `${verb} de ${quantity} ${asset.ticker} na ${bank} concluída. Saldo: ${formatCents(result.balanceCents)}.`,
        );
        setQuantityText("1");
      } else if (product === "CDB" && onCdb && amountCents !== null) {
        const result = await onCdb({ side: cdbSide, institution, amountCents });
        const verb = cdbSide === "APPLY" ? "Aplicação" : "Resgate";
        setSuccess(
          `${verb} de ${formatCents(amountCents)} em CDB na ${bank} concluído. Saldo: ${formatCents(result.balanceCents)}.`,
        );
        setAmountText("");
      }
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }

  const showForm = product === "CDB" || available.length > 0;

  return (
    <section aria-labelledby="trade-title" className="rounded-3xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="trade-title" className="font-display text-lg font-bold">
          Investir
        </h2>
        <p className="text-xs text-muted-foreground">
          Saldo disponível:{" "}
          <span className="font-medium text-foreground tabular-nums">
            {formatCents(cashBalanceCents)}
          </span>
        </p>
      </div>

      <p className="mt-2 text-xs text-muted-foreground">
        Operações simuladas. Distribua seu saldo entre as instituições.
      </p>

      <div className="mt-4 space-y-4">
        {onCdb && (
          <Toggle
            label="Tipo de investimento"
            value={product}
            options={[
              ["STOCK", "Ações"],
              ["CDB", "CDB"],
            ]}
            onChange={(value) => {
              setProduct(value);
              resetMessages();
            }}
          />
        )}

        <div>
          <label htmlFor="trade-institution" className="mb-1.5 block text-sm font-medium">
            Instituição
          </label>
          <select
            id="trade-institution"
            className={fieldStyle}
            value={institution}
            disabled={submitting}
            onChange={(event) => {
              setInstitution(event.target.value as InstitutionCode);
              resetMessages();
            }}
          >
            {INSTITUTIONS.map((item) => (
              <option key={item.code} value={item.code}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {product === "STOCK" && (
        <>
          <p className="mt-4 text-xs text-muted-foreground">
            Ações são compradas em unidades inteiras, pelo preço atual da cotação. O preço é
            atualizado na confirmação e pode diferir da estimativa.
          </p>
          <div className="mt-2 flex gap-2">
            <label className="sr-only" htmlFor="quote-ticker">
              Código do ativo
            </label>
            <input
              id="quote-ticker"
              className={fieldStyle}
              value={search}
              onChange={(event) => setSearch(event.target.value.toUpperCase())}
              placeholder="Código do ativo, ex.: BBAS3"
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
          {error && !available.length && (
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
          {!assetsLoading && assetsError == null && available.length === 0 && (
            <p className="mt-4 text-sm text-muted-foreground">
              Consulte o código de uma ação para ver o preço atual.
            </p>
          )}
        </>
      )}

      {showForm && (
        <form className="mt-4 space-y-4" onSubmit={handleSubmit} noValidate>
          {product === "STOCK" ? (
            <>
              <Toggle
                label="Tipo de operação"
                value={side}
                options={[
                  ["BUY", "Comprar"],
                  ["SELL", "Vender"],
                ]}
                onChange={(value) => {
                  setSide(value);
                  resetMessages();
                }}
              />

              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px]">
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
                    Quantidade de ações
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
                <dt className="text-muted-foreground">Preço por ação</dt>
                <dd className="text-right tabular-nums">
                  {asset ? formatCents(asset.referencePriceCents) : "—"}
                </dd>
                <dt className="text-muted-foreground">Total estimado</dt>
                <dd className="text-right font-medium tabular-nums">
                  {totalCents === null || !asset
                    ? "—"
                    : `${quantity} × ${formatCents(asset.referencePriceCents)} = ${formatCents(totalCents)}`}
                </dd>
                {side === "BUY" && (
                  <>
                    <dt className="text-muted-foreground">Máximo com seu saldo</dt>
                    <dd className="text-right tabular-nums">
                      {asset ? `${maxShares} ${maxShares === 1 ? "ação" : "ações"}` : "—"}
                    </dd>
                  </>
                )}
                <dt className="text-muted-foreground">Na {institutionName(institution)}</dt>
                <dd className="text-right tabular-nums">{owned}</dd>
              </dl>
            </>
          ) : (
            <>
              <Toggle
                label="Tipo de operação no CDB"
                value={cdbSide}
                options={[
                  ["APPLY", "Aplicar"],
                  ["REDEEM", "Resgatar"],
                ]}
                onChange={(value) => {
                  setCdbSide(value);
                  resetMessages();
                }}
              />
              <div>
                <label htmlFor="cdb-amount" className="mb-1.5 block text-sm font-medium">
                  Valor (R$)
                </label>
                <input
                  id="cdb-amount"
                  className={fieldStyle}
                  inputMode="decimal"
                  placeholder="Ex.: 20,00"
                  value={amountText}
                  disabled={submitting}
                  aria-invalid={Boolean(hint)}
                  aria-describedby={hint ? "trade-hint" : undefined}
                  onChange={(event) => {
                    setAmountText(event.target.value);
                    setError(null);
                  }}
                />
              </div>
              <dl className="grid grid-cols-2 gap-2 rounded-2xl bg-secondary px-4 py-3 text-sm">
                <dt className="text-muted-foreground">CDB na {institutionName(institution)}</dt>
                <dd className="text-right tabular-nums">{formatCents(investedCdb)}</dd>
              </dl>
            </>
          )}

          {hint && (
            <p id="trade-hint" className="flex items-center gap-2 text-sm text-primary">
              <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
              {hint}
            </p>
          )}

          <Button
            type="submit"
            disabled={!canSubmit}
            className="h-11 w-full rounded-xl bg-gradient-red font-bold text-primary-foreground shadow-red"
          >
            {submitting ? (
              <>
                <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
                Enviando…
              </>
            ) : product === "CDB" ? (
              cdbSide === "APPLY" ? (
                "Confirmar aplicação"
              ) : (
                "Confirmar resgate"
              )
            ) : side === "BUY" ? (
              "Confirmar compra"
            ) : (
              "Confirmar venda"
            )}
          </Button>

          {error && (product === "CDB" || available.length > 0) && (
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
