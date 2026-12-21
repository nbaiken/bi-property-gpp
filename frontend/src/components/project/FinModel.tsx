import { useEffect, useState } from "react";
import { Alert, Badge, Card, Group, Loader, Progress, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { Bar, CartesianGrid, Cell, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/** Итоговые цифры ФЭМ, выгруженные из Excel скриптом scripts/export_fem_json.py. Суммы — млн ₸ с НДС, доли — 0.25 = 25%. */
type FemItem = { label: string; value: number; color?: string };
export type Fem = {
  // checks_ok: null — в модели нет проверок (корпоративный формат)
  title: string; scenario: string; updated: string; gba: number | null; gla: number | null; checks_ok: boolean | null;
  kpi: {
    revenue: number | null; net_profit: number | null; ros: number | null; irr: number | null; npv: number | null; wacc: number | null;
    revenue_label?: string; irr_label?: string | null;
  };
  sources: { total: number; items: FemItem[] };
  uses: { total: number; items: FemItem[] };
  cashflow: { labels: string[]; values: number[]; period?: "quarter" | "year" };
};

// ФЭМ проектов лежат в frontend/public/data/fem/: index.json — {название проекта: файл},
// файлы пишет scripts/export_fem_json.py. Индекс грузим один раз на всё приложение.
const FEM_DIR = "/data/fem/";
let indexPromise: Promise<Record<string, string>> | null = null;
const loadIndex = () =>
  (indexPromise ??= fetch(FEM_DIR + "index.json", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({})));

/** Адрес JSON с ФЭМ проекта или null, если ФЭМ нет (undefined — индекс ещё грузится). */
export function useFemSrc(projectName: string | undefined): string | null | undefined {
  const [index, setIndex] = useState<Record<string, string>>();
  useEffect(() => { loadIndex().then(setIndex); }, []);
  if (!index || projectName === undefined) return undefined;
  const file = index[projectName];
  return file ? FEM_DIR + encodeURIComponent(file) : null;
}

const nf = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const money = (x: number | null) => (x == null ? "—" : nf.format(x));
const pct = (x: number | null) => (x == null ? "—" : `${(Math.round(x * 1000) / 10).toLocaleString("ru-RU")}%`);

const Cap = ({ children }: { children: React.ReactNode }) => <Text size="xs" fw={700} tt="uppercase" c="dimmed">{children}</Text>;

function Kpi({ cap, value }: { cap: string; value: string }) {
  return (
    <Card withBorder bg="gray.0" padding="sm">
      <Cap>{cap}</Cap>
      <Text fz={22} fw={700} mt={4}>{value}</Text>
    </Card>
  );
}

function Split({ title, total, items, color }: { title: string; total: number; items: FemItem[]; color: string }) {
  return (
    <Card>
      <Group justify="space-between" mb="sm"><Cap>{title}</Cap><Text fw={700}>{money(total)}</Text></Group>
      <Stack gap="sm">
        {items.map((it) => {
          const share = total ? it.value / total : 0;
          return (
            <div key={it.label}>
              <Group justify="space-between" wrap="nowrap" gap="xs">
                <Text size="sm">{it.label}</Text>
                <Group gap="md" wrap="nowrap">
                  <Text size="sm" fw={600}>{Math.abs(it.value) < 0.05 ? "—" : money(it.value)}</Text>
                  <Text size="xs" c="dimmed" w={44} ta="right">{pct(share)}</Text>
                </Group>
              </Group>
              <Progress value={Math.max(0, Math.min(100, share * 100))} color={it.color ?? color} size="sm" mt={4} />
            </div>
          );
        })}
      </Stack>
    </Card>
  );
}

function CashFlow({ cf }: { cf: Fem["cashflow"] }) {
  let acc = 0;
  const data = cf.labels.map((q, i) => {
    acc += cf.values[i] ?? 0;
    return { q, flow: cf.values[i] ?? 0, cum: Math.round(acc * 10) / 10 };
  });
  return (
    <Card>
      <Cap>Денежный поток проекта по {cf.period === "year" ? "годам" : "кварталам"}, млн ₸</Cap>
      <div style={{ height: 240, marginTop: 12 }} role="img" aria-label="Денежный поток проекта">
        <ResponsiveContainer>
          <ComposedChart data={data} margin={{ top: 4, right: 8, left: 8, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#eceef2" />
            <XAxis dataKey="q" tickLine={false} fontSize={11} />
            <YAxis tickFormatter={(x: number) => money(x)} fontSize={11} width={64} />
            <Tooltip formatter={(v) => money(Number(v))} />
            <Legend iconSize={10} wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="flow" name={cf.period === "year" ? "Поток за год" : "Поток за квартал"} fill="#1D9E75" radius={2}>
              {data.map((d) => <Cell key={d.q} fill={d.flow < 0 ? "#D85A30" : "#1D9E75"} />)}
            </Bar>
            <Line dataKey="cum" name="Накопленный поток" stroke="#534AB7" strokeWidth={2} dot={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

/** Раздел «Финмодель» карточки проекта: KPI, источники/использование средств, денежный поток. */
export function FinModel({ src }: { src: string }) {
  const [fem, setFem] = useState<Fem | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    setFem(null);
    setError(false);
    fetch(src, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(setFem)
      .catch(() => setError(true));
  }, [src]);

  if (error) return <Alert color="red" title="Финмодель">Не удалось загрузить данные ФЭМ ({src}).</Alert>;
  if (!fem) return <Card><Loader size="sm" /></Card>;

  const k = fem.kpi;
  const area = [fem.gba ? `GBA ${money(fem.gba)} м²` : "", fem.gla ? `GLA ${money(fem.gla)} м²` : ""].filter(Boolean);
  return (
    <Stack>
      <Card>
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <div>
            <Title order={4}>{fem.title}</Title>
            <Text size="sm" c="dimmed">{[fem.scenario, "млн ₸", ...area, `обновлено ${fem.updated}`].join(" · ")}</Text>
          </div>
          {fem.checks_ok === true && <Badge variant="light" color="teal" style={{ flexShrink: 0 }}>✓ Проверки OK</Badge>}
          {fem.checks_ok === false && <Badge variant="light" color="red" style={{ flexShrink: 0 }}>Проверки модели не пройдены</Badge>}
        </Group>
        {/* порядок плиток задан владельцем: выручка и прибыль, затем IRR и NPV */}
        <SimpleGrid cols={{ base: 2, md: 4 }} mt="md">
          <Kpi cap={k.revenue_label ?? "Выручка от продаж"} value={money(k.revenue)} />
          <Kpi cap="Чистая прибыль · ROS" value={`${money(k.net_profit)} · ${pct(k.ros)}`} />
          <Kpi cap={k.irr_label ?? "IRR проекта"} value={pct(k.irr)} />
          <Kpi cap={k.wacc != null ? `NPV при ставке ${pct(k.wacc)}` : "NPV"} value={money(k.npv)} />
        </SimpleGrid>
      </Card>
      <SimpleGrid cols={{ base: 1, md: 2 }}>
        <Split title="Источники" total={fem.sources.total} items={fem.sources.items} color="#1D9E75" />
        <Split title="Использование" total={fem.uses.total} items={fem.uses.items} color="#878787" />
      </SimpleGrid>
      <CashFlow cf={fem.cashflow} />
    </Stack>
  );
}
