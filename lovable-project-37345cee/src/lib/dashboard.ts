export type Range = "1M" | "6M" | "1A" | "Tudo";

export type DashboardData = {
  series: Record<Range, { m: string; v: number }[]>;
  banks: { name: string; short: string; value: number; ret: number; color: string }[];
  classes: { name: string; value: number; ret: number; color: string }[];
  assets: Record<string, { n: string; b: string; v: number; r: number }[]>;
  notifications: string[];
  transactions: { desc: string; bank: string; type: string; date: string; v: number }[];
  profile?: { initials: string; name: string; description: string };
};

const apiUrl = import.meta.env.VITE_API_URL ?? "http://localhost:8000";

export async function getDashboard(signal?: AbortSignal): Promise<DashboardData> {
  const response = await fetch(`${apiUrl}/dashboard`, { signal });

  if (!response.ok) {
    throw new Error("Não foi possível carregar os dados do dashboard.");
  }

  return response.json() as Promise<DashboardData>;
}
