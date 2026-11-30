import { Button } from "@/components/ui/button";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { RequireAuth } from "@/components/require-auth";
import { DeleteAccount } from "@/components/delete-account";
import { TradePanel } from "@/components/trade-panel";
import { useDeleteAccount, useLogout } from "@/hooks/use-auth";
import { useAssets, useCdb, useOperations, useTrade, useWallet } from "@/hooks/use-wallet";
import { formatCents, institutionName } from "@/lib/api/wallet";
import type { User as SessionUser } from "@/lib/api/auth";
import { errorMessage } from "@/lib/api/client";
import { toDashboardData } from "@/lib/dashboard-adapter";
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import {
  Bell,
  Eye,
  EyeOff,
  Home,
  PieChart as PieIcon,
  ArrowLeftRight,
  User,
  TrendingUp,
  TrendingDown,
  Link2,
  LogOut,
} from "lucide-react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "MARX — Dashboard de rentabilidade" },
      {
        name: "description",
        content: "Acompanhe o patrimônio e a rentabilidade da sua carteira.",
      },
      { property: "og:title", content: "MARX — Dashboard de rentabilidade" },
      {
        property: "og:description",
        content: "Painel de acompanhamento de investimentos.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DashboardPage,
});

/** Rota /: só abre com sessão válida. */
function DashboardPage() {
  const navigate = useNavigate();
  const logoutMutation = useLogout();
  const deleteMutation = useDeleteAccount();

  async function handleLogout() {
    await logoutMutation.mutateAsync();
    toast.success("Você saiu da sua conta.");
    await navigate({ to: "/login" });
  }

  return (
    <RequireAuth>
      {(user) => (
        <ConnectedDashboard
          user={user}
          onLogout={() => void handleLogout()}
          loggingOut={logoutMutation.isPending}
          accountPanel={import.meta.env["VITE_MARX_DEMO"] !== "true" ? (
            <DeleteAccount remove={async (password) => {
              await deleteMutation.mutateAsync(password);
              toast.success("Conta excluída.");
              await navigate({ to: "/login", replace: true });
            }} />
          ) : null}
        />
      )}
    </RequireAuth>
  );
}

/** Busca carteira, operações e ativos na API e entrega ao DashboardScreen. */
function ConnectedDashboard({
  user,
  onLogout,
  loggingOut,
  accountPanel,
}: {
  user: SessionUser;
  onLogout: () => void;
  loggingOut: boolean;
  accountPanel?: ReactNode;
}) {
  const wallet = useWallet();
  const operations = useOperations();
  const assets = useAssets();
  const tradeMutation = useTrade();
  const cdbMutation = useCdb();

  const loaded = wallet.data && operations.data;
  const dashboard = loaded ? toDashboardData(wallet.data, operations.data, user) : undefined;
  const failure = wallet.error ?? operations.error;

  let status: ReactNode = null;
  if (!loaded && failure) {
    status = (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/10 px-4 py-3 text-sm"
      >
        <span>Não foi possível carregar sua carteira. {errorMessage(failure)}</span>
        <Button
          size="sm"
          onClick={() => {
            void wallet.refetch();
            void operations.refetch();
          }}
          disabled={wallet.isFetching || operations.isFetching}
        >
          Tentar novamente
        </Button>
      </div>
    );
  } else if (!loaded) {
    status = (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando sua carteira…
      </p>
    );
  } else if (failure) {
    status = (
      <p role="alert" className="text-sm text-primary">
        Mostrando os últimos dados carregados. {errorMessage(failure)}
      </p>
    );
  }

  return (
    <DashboardScreen
      dashboard={dashboard}
      status={
        <>
          {import.meta.env["VITE_MARX_DEMO"] === "true" && (
            <p className="rounded-xl border border-border px-4 py-2 text-sm font-medium">
              Modo demonstração • Valores e cotações fictícios
            </p>
          )}
          {status}
        </>
      }
      onLogout={onLogout}
      loggingOut={loggingOut}
      accountPanel={accountPanel}
      tradePanel={
        wallet.data ? (
          <TradePanel
            assets={assets.data}
            assetsLoading={assets.isLoading}
            assetsError={assets.error}
            cashBalanceCents={wallet.data.wallet.cashBalanceCents}
            positions={wallet.data.positions}
            cdb={wallet.data.cdb}
            submitting={tradeMutation.isPending || cdbMutation.isPending}
            onTrade={async (input) => {
              try {
                const result = await tradeMutation.mutateAsync(input);
                toast.success(
                  `${input.side === "BUY" ? "Compra" : "Venda"} de ${input.quantity} ${input.ticker} na ${institutionName(input.institution)} concluída.`,
                );
                return result;
              } catch (error) {
                toast.error(errorMessage(error));
                throw error;
              }
            }}
            onCdb={async (input) => {
              try {
                const result = await cdbMutation.mutateAsync(input);
                toast.success(
                  `${input.side === "APPLY" ? "Aplicação" : "Resgate"} de ${formatCents(input.amountCents)} em CDB na ${institutionName(input.institution)} concluído.`,
                );
                return result;
              } catch (error) {
                toast.error(errorMessage(error));
                throw error;
              }
            }}
          />
        ) : null
      }
    />
  );
}

const ranges = ["1M", "6M", "1A", "Tudo"] as const;
type Range = (typeof ranges)[number];
type Point = { m: string; v: number };
type Institution = { name: string; short: string; value: number; ret: number | null };
type AssetClass = { name: string; value: number; ret: number | null; color: string };
type Asset = { n: string; b: string; v: number; r: number | null; dailyChange?: number | null };
type Transaction = {
  id: string;
  desc: string;
  bank: string;
  type: string;
  date: string;
  v: number;
};

// Display model: populate this from the real backend, never with a fallback portfolio.
export type DashboardData = {
  total: number | null;
  /** Rentabilidade da carteira inteira (fração); null quando não dá para calcular. */
  totalReturn?: number | null;
  banks: Institution[];
  classes: AssetClass[];
  assets: Record<string, Asset[]>;
  history: Partial<Record<Range, Point[]>>;
  historyByInstitution?: Record<string, Partial<Record<Range, Point[]>>>;
  notifications: string[];
  transactions: Transaction[];
  profile: { name: string; description?: string } | null;
};

const emptyDashboard: DashboardData = {
  total: null,
  banks: [],
  classes: [],
  assets: {},
  history: {},
  notifications: [],
  transactions: [],
  profile: null,
};
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const formatReturn = (value: number | null) =>
  value === null
    ? "—"
    : value.toLocaleString("pt-BR", {
        style: "percent",
        maximumFractionDigits: 2,
        signDisplay: "exceptZero",
      });

function EmptyState({ children }: { children: string }) {
  return (
    <p className="rounded-xl border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
      {children}
    </p>
  );
}

export function DashboardScreen({
  dashboard,
  status,
  onLogout,
  loggingOut = false,
  tradePanel,
  accountPanel,
}: {
  dashboard?: DashboardData | undefined;
  /** Substitui o aviso padrão de dados indisponíveis (carregando, erro). */
  status?: ReactNode;
  onLogout?: () => void;
  loggingOut?: boolean;
  /** Formulário de compra e venda, exibido nas abas Início e Carteira. */
  tradePanel?: ReactNode;
  accountPanel?: ReactNode;
}) {
  const {
    total,
    totalReturn,
    banks,
    classes,
    assets,
    history,
    historyByInstitution,
    notifications,
    transactions,
    profile,
  } = dashboard ?? emptyDashboard;
  const [range, setRange] = useState<Range>("1A");
  const [hide, setHide] = useState(false);
  const [bank, setBank] = useState<string | null>(null);
  const [cls, setCls] = useState<string | null>(null);
  const [tab, setTab] = useState(0);
  const [notif, setNotif] = useState(false);
  const [readAll, setReadAll] = useState(false);
  const [txFilter, setTxFilter] = useState("Todas");
  const selectedBank = banks.find((item) => item.short === bank);
  const selectedClass = classes.find((item) => item.name === cls) ?? classes[0];
  const shown = selectedBank?.value ?? total;
  const data =
    (selectedBank ? historyByInstitution?.[selectedBank.short]?.[range] : history[range]) ?? [];
  const hasHistory = Object.values(selectedBank ? (historyByInstitution?.[selectedBank.short] ?? {}) : history).some((series) => Boolean(series?.length));
  const currentReturn = selectedBank ? selectedBank.ret : (totalReturn ?? null);
  const first = data[0]?.v;
  const last = data.at(-1)?.v;
  const pct =
    first !== undefined && first !== 0 && last !== undefined && data.length > 1
      ? (last - first) / first
      : null;
  const visibleTransactions = transactions.filter(
    (item) => txFilter === "Todas" || item.type === txFilter,
  );
  const mask = (s: string) => (hide ? "••••••" : s);

  return (
    <div className="min-h-screen bg-background pb-28 md:pb-8 md:pl-44 xl:pl-60">
      <aside className="fixed inset-y-0 left-0 hidden w-44 flex-col border-r border-border bg-card px-4 py-8 md:flex xl:w-60 xl:px-6">
        <div className="flex items-center gap-2 px-2">
          <img src="/favicon.png" alt="" className="h-9 w-9 shrink-0 rounded-full" />
          <span className="font-display text-2xl font-bold">MARX</span>
        </div>
        <nav aria-label="Menu principal" className="mt-12 space-y-2">
          {[Home, PieIcon, ArrowLeftRight, User].map((Icon, i) => (
            <Button
              variant="ghost"
              key={i}
              onClick={() => setTab(i)}
              aria-current={tab === i ? "page" : undefined}
              className={`h-12 w-full justify-start gap-3 px-3 ${tab === i ? "bg-primary/15 text-primary hover:bg-primary/20" : "text-muted-foreground hover:bg-secondary hover:text-foreground"}`}
            >
              <Icon size={20} />
              <span>{["Início", "Carteira", "Transações", "Perfil"][i]}</span>
            </Button>
          ))}
        </nav>
        <div className="mt-auto space-y-3 border-t border-border px-2 pt-6">
          {onLogout && (
            <Button
              variant="ghost"
              onClick={onLogout}
              disabled={loggingOut}
              className="h-10 w-full justify-start gap-3 px-1 text-muted-foreground hover:text-foreground"
            >
              <LogOut size={18} />
              {loggingOut ? "Saindo…" : "Sair"}
            </Button>
          )}
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Link2 size={16} className="shrink-0" />
            Integrações
          </div>
        </div>
      </aside>
      <div className="mx-auto max-w-md px-5 pt-6 md:max-w-[1440px] md:px-7 md:pt-8 xl:px-10">
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 animate-rise sm:flex sm:justify-between md:border-b md:border-border md:pb-6">
          <div className="flex min-w-0 items-center gap-2 md:hidden">
            <img src="/favicon.png" alt="" className="h-9 w-9 shrink-0 rounded-full" />
            <span className="font-display text-2xl font-bold tracking-tight">MARX</span>
          </div>
          <div className="hidden min-w-0 md:block">
            <h2 className="font-display text-xl font-bold">
              {["Visão geral", "Carteira", "Transações", "Perfil"][tab]}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">Seus investimentos</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button
              variant="ghost"
              onClick={() => setHide(!hide)}
              className="grid h-10 w-10 place-items-center rounded-full bg-secondary transition active:scale-90"
              aria-label={hide ? "Mostrar valores" : "Ocultar valores"}
            >
              {hide ? <EyeOff size={18} /> : <Eye size={18} />}
            </Button>
            {notifications.length > 0 && <Button
              variant="ghost"
              onClick={() => setNotif(!notif)}
              aria-expanded={notif}
              className="relative grid h-10 w-10 place-items-center rounded-full bg-secondary transition active:scale-90"
              aria-label="Notificações"
            >
              <Bell size={18} />
              {notifications.length > 0 && !readAll && (
                <span className="absolute right-2.5 top-2.5 h-2 w-2 animate-pulse rounded-full bg-primary" />
              )}
            </Button>}
          </div>
        </header>
        {notifications.length > 0 && notif && (
          <div className="relative z-20">
            <div className="absolute right-0 top-2 w-full max-w-sm animate-rise rounded-2xl border border-border bg-card p-4 shadow-red">
              <div className="flex items-center justify-between">
                <p className="font-display font-bold">Notificações</p>
                <Button
                  variant="ghost"
                  className="h-auto px-2 py-1 text-xs text-primary"
                  disabled={notifications.length === 0 || readAll}
                  onClick={() => setReadAll(true)}
                >
                  Marcar como lidas
                </Button>
              </div>
              <ul className="mt-3 space-y-2 text-sm">
                {notifications.length === 0 && <li>Sem notificações disponíveis.</li>}
                {notifications.map((n) => (
                  <li
                    key={n}
                    className={`rounded-xl bg-secondary px-3 py-2 ${readAll ? "text-muted-foreground" : ""}`}
                  >
                    {n}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {status ? (
          <div className="mt-4">{status}</div>
        ) : (
          !dashboard && (
            <div className="mt-4">
              <EmptyState>
                Dados da carteira indisponíveis até a integração com o backend.
              </EmptyState>
            </div>
          )
        )}

        {tab === 0 && (
          <div className="md:mt-8 md:grid md:grid-cols-[minmax(0,1fr)_300px] md:items-start md:gap-x-6 xl:grid-cols-[minmax(0,1fr)_360px] xl:gap-x-10">
            <div className="min-w-0">
              <section className="mt-6 animate-rise [animation-delay:80ms] md:mt-0">
                <p className="text-sm text-muted-foreground">
                  Patrimônio {bank ? `· ${selectedBank?.name}` : "total"}
                </p>
                <h1 className="mt-1 font-display text-4xl font-bold tabular-nums break-words xl:text-5xl">
                  {shown === null ? "—" : mask(brl(shown))}
                </h1>
                {shown !== null && (
                  <p className="mt-2 text-sm text-muted-foreground">Rentabilidade da carteira: {mask(formatReturn(currentReturn))}</p>
                )}
                {pct !== null && (
                  <span
                    className={`mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${pct >= 0 ? "bg-primary/15 text-primary" : "bg-secondary"}`}
                  >
                    {pct >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                    {hide ? "••••" : formatReturn(pct)} no período
                  </span>
                )}
              </section>

              {hasHistory && <section className="mt-4 -mx-2 h-52 md:mx-0 md:h-72 xl:h-80 animate-rise [animation-delay:160ms]">
                {data.length === 0 ? (
                  <EmptyState>Histórico de patrimônio indisponível.</EmptyState>
                ) : (
                  <ResponsiveContainer>
                    <AreaChart data={data} key={range + bank}>
                      <defs>
                        <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.5} />
                          <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <XAxis
                        dataKey="m"
                        tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                        axisLine={false}
                        tickLine={false}
                        interval="preserveStartEnd"
                      />
                      <Tooltip
                        cursor={{ stroke: "var(--border)" }}
                        contentStyle={{
                          background: "var(--card)",
                          border: "1px solid var(--border)",
                          borderRadius: 12,
                        }}
                        labelStyle={{ color: "var(--muted-foreground)" }}
                        formatter={(v) => [
                          hide ? "••••" : typeof v === "number" ? brl(v) : "—",
                          "Valor",
                        ]}
                      />
                      <Area
                        type="monotone"
                        dataKey="v"
                        stroke="var(--primary)"
                        strokeWidth={2.5}
                        fill="url(#g)"
                        animationDuration={1100}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </section>}

              {hasHistory && <div className="mt-2 flex gap-1 rounded-full bg-secondary p-1 md:ml-auto md:max-w-72">
                {ranges.map((r) => (
                  <Button
                    variant="ghost"
                    key={r}
                    onClick={() => setRange(r)}
                    aria-pressed={range === r}
                    className={`flex-1 rounded-full py-2 text-xs font-medium transition-all duration-300 ${range === r ? "bg-primary text-primary-foreground shadow-red" : "text-muted-foreground"}`}
                  >
                    {r}
                  </Button>
                ))}
              </div>}
            </div>
            <section className="min-w-0 mt-8 animate-rise [animation-delay:240ms] md:col-start-1 md:row-start-2 md:mt-8">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                <h2 className="font-display text-lg font-bold">Por instituição</h2>
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Link2 size={12} /> Simulação
                </span>
              </div>
              <div className="mt-3 space-y-2">
                {banks.length === 0 && <EmptyState>Sem instituições disponíveis.</EmptyState>}
                {banks.map((b, i) => {
                  const active = bank === b.short;
                  return (
                    <Button
                      variant="ghost"
                      key={b.short}
                      onClick={() => setBank(active ? null : b.short)}
                      aria-pressed={active}
                      style={{ animationDelay: `${300 + i * 80}ms` }}
                      className={`grid h-auto w-full grid-cols-[44px_minmax(0,1fr)_auto] animate-rise items-center gap-3 rounded-2xl border p-4 whitespace-normal hover:bg-secondary text-left transition-all duration-300 active:scale-[0.98] ${active ? "border-primary bg-primary/10" : "border-border bg-card"}`}
                    >
                      <div
                        className={`grid h-11 w-11 place-items-center rounded-xl font-display text-sm font-bold ${active ? "bg-primary" : "bg-secondary"}`}
                      >
                        {b.short}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{b.name}</p>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-secondary">
                          <div
                            className="h-full rounded-full bg-primary transition-all duration-1000"
                            style={{
                              width: `${total && total > 0 ? Math.min(100, Math.max(0, (b.value / total) * 100)) : 0}%`,
                            }}
                          />
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-medium tabular-nums">{mask(brl(b.value))}</p>
                        <p className="text-xs text-primary">
                          {hide ? "••••" : formatReturn(b.ret)}
                        </p>
                      </div>
                    </Button>
                  );
                })}
              </div>
            </section>

            <section className="min-w-0 mt-8 rounded-3xl border border-border bg-card p-5 animate-rise [animation-delay:400ms] md:col-start-2 md:row-start-1 md:row-span-2 md:mt-0 md:rounded-none md:border-0 md:border-l md:bg-transparent md:pl-6 md:pr-0 md:pt-0 xl:pl-10">
              <h2 className="font-display text-lg font-bold">Por classe de ativo</h2>
              {classes.length === 0 ? (
                <EmptyState>Sem classes de ativos disponíveis.</EmptyState>
              ) : (
                <div className="mt-2 flex items-center gap-4 md:flex-col xl:flex-row xl:gap-2">
                  <div className="h-36 w-36 shrink-0 md:h-44 md:w-44 xl:h-36 xl:w-36">
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie
                          data={classes}
                          dataKey="value"
                          innerRadius={42}
                          outerRadius={64}
                          paddingAngle={3}
                          stroke="none"
                          animationDuration={1000}
                          onClick={(_, index) => {
                            const item = classes[index];
                            if (item) setCls(item.name);
                          }}
                        >
                          {classes.map((c) => (
                            <Cell
                              key={c.name}
                              fill={c.color}
                              opacity={selectedClass?.name === c.name ? 1 : 0.35}
                              className="cursor-pointer transition-opacity"
                            />
                          ))}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <ul className="min-w-0 flex-1 space-y-1.5 md:w-full">
                    {classes.map((c) => (
                      <li key={c.name}>
                        <Button
                          variant="ghost"
                          onClick={() => setCls(c.name)}
                          aria-pressed={selectedClass?.name === c.name}
                          className={`flex h-auto w-full items-center gap-2 rounded-lg px-2 py-1 text-xs hover:bg-secondary transition ${selectedClass?.name === c.name ? "bg-secondary" : ""}`}
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ background: c.color }}
                          />
                          <span className="flex-1 text-left">{c.name}</span>
                          <span
                            className={(c.ret ?? 0) >= 0 ? "text-primary" : "text-muted-foreground"}
                          >
                            {hide ? "••••" : formatReturn(c.ret)}
                          </span>
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div key={selectedClass?.name} className="mt-4 space-y-2 md:mt-6">
                {(selectedClass ? (assets[selectedClass.name] ?? []) : []).map((a, i) => (
                  <div
                    key={a.n}
                    style={{ animationDelay: `${i * 70}ms` }}
                    className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 animate-rise items-center rounded-xl bg-secondary px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium break-words">{a.n}</p>
                      <p className="text-xs text-muted-foreground">
                        {banks.find((b) => b.short === a.b)?.name}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm tabular-nums">{mask(brl(a.v))}</p>
                      <p
                        className={`text-xs ${(a.r ?? 0) >= 0 ? "text-primary" : "text-muted-foreground"}`}
                      >
                        {hide ? "••••" : a.dailyChange === undefined ? formatReturn(a.r) : `Retorno: ${formatReturn(a.r)} · Dia: ${formatReturn(a.dailyChange)}`}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {tab === 0 && tradePanel && (
          <div className="mt-8 animate-rise md:max-w-[calc(100%-324px)] xl:max-w-[calc(100%-400px)]">
            {tradePanel}
          </div>
        )}

        {tab === 1 && tradePanel && <div className="mt-6 animate-rise md:mt-8">{tradePanel}</div>}

        {tab === 1 && (
          <div className="mt-6 space-y-6 animate-rise md:mt-8 md:grid md:grid-cols-2 md:gap-6 md:space-y-0">
            {classes.length === 0 && <EmptyState>Sem ativos disponíveis na carteira.</EmptyState>}
            {classes.map((c) => (
              <section key={c.name} className="rounded-3xl border border-border bg-card p-5">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 font-display text-lg font-bold">
                    <span className="h-3 w-3 rounded-full" style={{ background: c.color }} />
                    {c.name}
                  </h2>
                  <span className="text-sm tabular-nums">{mask(brl(c.value))}</span>
                </div>
                <div className="mt-3 space-y-2">
                  {(assets[c.name] ?? []).map((a) => (
                    <div
                      key={a.n}
                      className="flex items-center justify-between rounded-xl bg-secondary px-4 py-3 text-sm"
                    >
                      <div>
                        <p className="font-medium">{a.n}</p>
                        <p className="text-xs text-muted-foreground">
                          {banks.find((b) => b.short === a.b)?.name}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="tabular-nums">{mask(brl(a.v))}</p>
                        <p
                          className={`text-xs ${(a.r ?? 0) >= 0 ? "text-primary" : "text-muted-foreground"}`}
                        >
                          {hide ? "••••" : a.dailyChange === undefined ? formatReturn(a.r) : `Retorno: ${formatReturn(a.r)} · Dia: ${formatReturn(a.dailyChange)}`}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        {tab === 2 && (
          <section className="mt-6 animate-rise md:mt-8">
            <div className="flex gap-1 rounded-full bg-secondary p-1 md:max-w-sm">
              {["Todas", "Compras", "Vendas", "CDB"].map((f) => (
                <Button
                  variant="ghost"
                  key={f}
                  onClick={() => setTxFilter(f)}
                  aria-pressed={txFilter === f}
                  className={`flex-1 rounded-full py-2 text-xs ${txFilter === f ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
                >
                  {f}
                </Button>
              ))}
            </div>
            <ul className="mt-4 space-y-2">
              {visibleTransactions.length === 0 && (
                <li>
                  <EmptyState>Sem transações disponíveis.</EmptyState>
                </li>
              )}
              {visibleTransactions.map((t, i) => (
                <li
                  key={t.id}
                  style={{ animationDelay: `${i * 50}ms` }}
                  className="flex animate-rise items-center justify-between rounded-2xl border border-border bg-card p-4 text-sm"
                >
                  <div>
                    <p className="font-medium">{t.desc}</p>
                    <p className="text-xs text-muted-foreground">
                      {t.date} · {t.bank} · {t.type}
                    </p>
                  </div>
                  <p
                    className={`tabular-nums ${t.v >= 0 ? "text-primary" : "text-muted-foreground"}`}
                  >
                    {mask((t.v >= 0 ? "+" : "") + brl(t.v))}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {tab === 3 && (
          <section className="mt-6 max-w-xl space-y-4 animate-rise md:mt-8">
            <div className="flex items-center gap-4 rounded-3xl border border-border bg-card p-5">
              <div className="grid h-14 w-14 place-items-center rounded-full bg-gradient-red font-display text-xl font-bold">
                {profile?.name.trim().slice(0, 1).toUpperCase() || <User size={22} />}
              </div>
              <div>
                <p className="font-display text-lg font-bold">
                  {profile?.name ?? "Perfil indisponível"}
                </p>
                {profile?.description && (
                  <p className="text-sm text-muted-foreground">{profile.description}</p>
                )}
              </div>
            </div>
            <div className="rounded-3xl border border-border bg-card p-5">
              <h2 className="font-display font-bold">Instituições</h2>
              <ul className="mt-3 space-y-2">
                {banks.length === 0 && (
                  <li>
                    <EmptyState>Sem carteira disponível.</EmptyState>
                  </li>
                )}
                {banks.map((b) => (
                  <li
                    key={b.short}
                    className="flex items-center justify-between rounded-xl bg-secondary px-4 py-3 text-sm"
                  >
                    <span>{b.name}</span>
                    <span className="flex items-center gap-1 text-xs text-primary">
                      <Link2 size={12} />
                      Simulada
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <Button
              variant="ghost"
              onClick={() => setHide(!hide)}
              className="h-12 w-full justify-between rounded-2xl border border-border bg-card px-5"
            >
              <span>Ocultar valores</span>
              {hide ? <EyeOff size={18} /> : <Eye size={18} />}
            </Button>
            {accountPanel}
            {onLogout && (
              <Button
                variant="ghost"
                onClick={onLogout}
                disabled={loggingOut}
                className="h-12 w-full justify-between rounded-2xl border border-border bg-card px-5"
              >
                <span>{loggingOut ? "Saindo…" : "Sair da conta"}</span>
                <LogOut size={18} />
              </Button>
            )}
          </section>
        )}
      </div>

      <nav className="fixed inset-x-0 bottom-4 mx-auto flex md:hidden max-w-[22rem] justify-around rounded-full border border-border bg-card/90 p-2 backdrop-blur">
        {[Home, PieIcon, ArrowLeftRight, User].map((I, i) => (
          <Button
            variant="ghost"
            key={i}
            onClick={() => setTab(i)}
            aria-current={tab === i ? "page" : undefined}
            className={`grid h-12 w-12 place-items-center rounded-full transition-all duration-300 ${tab === i ? "bg-primary shadow-red" : "text-muted-foreground"}`}
            aria-label={["Início", "Carteira", "Transações", "Perfil"][i]}
          >
            <I size={20} />
          </Button>
        ))}
      </nav>
    </div>
  );
}
