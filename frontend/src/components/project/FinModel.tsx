import { useEffect, useState } from "react";
import { Alert, Badge, Card, Group, Loader, Progress, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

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
  // inflows/outflows — приток (+) и отток (−) за период; breakdown — те же суммы по статьям
  // (capex — инвестиционная статья). Без breakdown график рисует чистый поток за период.
  cashflow: {
    labels: string[]; values: number[]; period?: "quarter" | "year"; inflows?: number[]; outflows?: number[];
    breakdown?: { in: CfItem[]; out: CfItem[] }[];
  };
  budget?: FemBudget;
  sales?: FemSales;
};

/** Бюджет по статьям. paid — оплачено (или сумма по графику ФЭМ, см. fact_label) на as_of; null — нет данных. */
export type FemBudget = {
  basis: string; fact_kind?: string; fact_label: string; as_of?: string | null;
  items: { label: string; plan: number; paid: number | null }[];
  total_plan: number; total_paid: number | null;
  deviation?: { base_label: string; cur_label: string; items: { label: string; base: number; current: number }[] } | null;
  notes?: string[];
};

/** Продажи (mode "sale") или аренда (mode "rent"): что продаём/сдаём и график поступлений. */
export type FemSales = {
  mode: "sale" | "rent";
  items: { label: string; qty: number; unit: string; price: number; amount: number }[];
  total: number; area: number;
  schedule: { period: "month" | "year" | "quarter"; labels: string[]; values: number[] };
  fact: { total: number } | null;
  notes?: string[];
};
type CfItem = { label: string; value: number; capex?: boolean };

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

export const nf = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
export const money = (x: number | null) => (x == null ? "—" : nf.format(x));
export const pct = (x: number | null) => (x == null ? "—" : `${(Math.round(x * 1000) / 10).toLocaleString("ru-RU")}%`);

export const Cap = ({ children }: { children: React.ReactNode }) => <Text size="xs" fw={700} tt="uppercase" c="dimmed">{children}</Text>;

export function Kpi({ cap, value }: { cap: string; value: string }) {
  return (
    <Card withBorder bg="gray.0" padding="sm">
      <Cap>{cap}</Cap>
      <Text fz={22} fw={700} mt={4}>{value}</Text>
    </Card>
  );
}

export function Split({ title, total, items, color }: { title: string; total: number; items: FemItem[]; color: string }) {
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

const WF = { up: "#1D9E75", down: "#D85A30", total: "#534AB7" };
type Step = { q: string; i: number; range: [number, number]; delta: number; cum: number; kind: keyof typeof WF };

/** Шаги водопада: каждый период — от накопленного потока к новому значению, в конце — итог. */
function steps(cf: Fem["cashflow"]): Step[] {
  let acc = 0;
  const out: Step[] = cf.labels.map((q, i) => {
    const v = cf.values[i] ?? 0, from = acc;
    acc = Math.round((acc + v) * 100) / 100;
    return { q, i, range: [Math.min(from, acc), Math.max(from, acc)], delta: v, cum: acc, kind: v < 0 ? "down" : "up" };
  });
  out.push({ q: "Итого", i: -1, range: [Math.min(0, acc), Math.max(0, acc)], delta: acc, cum: acc, kind: "total" });
  return out;
}

/** Подпись шага: внутри столбика, если влезает, иначе над (рост) или под (снижение) ним. */
function StepLabel(props: { x?: number | string; y?: number | string; width?: number | string; height?: number | string; value?: number | string }) {
  const x = Number(props.x ?? 0), y = Number(props.y ?? 0), w = Number(props.width ?? 0), h = Number(props.height ?? 0);
  const v = Number(props.value ?? 0);
  if (!v || w < 18) return null;
  const text = money(v);
  const inside = Math.abs(h) >= 16 && w >= text.length * 6 + 6; // ~6px на символ при 10px
  const top = Math.min(y, y + h), bottom = Math.max(y, y + h);
  const ty = inside ? (top + bottom) / 2 : v >= 0 ? top - 4 : bottom + 11;
  return (
    <text x={x + w / 2} y={ty} textAnchor="middle" dominantBaseline={inside ? "central" : "auto"}
      fontSize={10} fontWeight={600} fill={inside ? "#fff" : "#1f2937"}>
      {text}
    </text>
  );
}


/** Подсказка: поток за период и, если есть, его статьи — поступления и расходы. */
function StepTip({ active, payload, per, cf }: { active?: boolean; payload?: { payload: Step }[]; per: string; cf: Fem["cashflow"] }) {
  const s = active ? payload?.[0]?.payload : undefined;
  if (!s) return null;
  const b = s.i >= 0 ? cf.breakdown?.[s.i] : undefined;
  const rows = b ? [...b.in, ...b.out].sort((x, y) => y.value - x.value) : [];
  return (
    <Card padding="xs" shadow="sm" withBorder style={{ maxWidth: 280 }}>
      <Text size="xs" fw={700}>{s.q}</Text>
      {s.kind !== "total" && <Text size="xs">Поток за {per}: {money(s.delta)}</Text>}
      {rows.map((r) => (
        <Group key={r.label} justify="space-between" gap="md" wrap="nowrap">
          <Text size="xs" c="dimmed" truncate>{r.label}</Text>
          <Text size="xs" c={r.value < 0 ? WF.down : WF.up} fw={600}>{money(r.value)}</Text>
        </Group>
      ))}
      <Text size="xs" c="dimmed">накопленный поток: {money(s.cum)}</Text>
    </Card>
  );
}

/** Водопад денежного потока по периодам (одинаковый вид для всех проектов). */
export function CashFlow({ cf, height = 260 }: { cf: Fem["cashflow"]; height?: number }) {
  const data = steps(cf);
  const per = cf.period === "year" ? "год" : "квартал";
  const legend = [{ k: "up", t: "Поступления" }, { k: "down", t: "Расходы" }, { k: "total", t: "Итого" }] as const;
  return (
    <Card>
      <Group justify="space-between" wrap="wrap" gap="xs">
        <Cap>Денежный поток проекта по {cf.period === "year" ? "годам" : "кварталам"}, млн ₸</Cap>
        <Group gap="md">
          {legend.map((l) => (
            <Group key={l.k} gap={6}>
              <div style={{ width: 10, height: 10, borderRadius: 2, background: WF[l.k] }} />
              <Text size="xs" c="dimmed">{l.t}</Text>
            </Group>
          ))}
        </Group>
      </Group>
      <div style={{ height, marginTop: 12 }} role="img" aria-label="Денежный поток проекта, водопад">
        <ResponsiveContainer>
          <ComposedChart data={data} margin={{ top: 16, right: 8, left: 8, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#eceef2" />
            <XAxis dataKey="q" tickLine={false} fontSize={11} />
            <YAxis tickFormatter={(x: number) => money(x)} fontSize={11} width={64} />
            <ReferenceLine y={0} stroke="#9aa0ab" />
            <Tooltip content={<StepTip per={per} cf={cf} />} cursor={{ fill: "rgba(0,0,0,0.04)" }} />
            <Bar dataKey="range" radius={2} isAnimationActive={false}>
              {data.map((d) => <Cell key={d.q} fill={WF[d.kind]} />)}
              <LabelList dataKey="delta" content={<StepLabel />} />
            </Bar>
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

/** Шапка финмодели: название, сценарий и четыре главных показателя. */
export function FinHead({ fem }: { fem: Fem }) {
  const k = fem.kpi;
  const area = [fem.gba ? `GBA ${money(fem.gba)} м²` : "", fem.gla ? `GLA ${money(fem.gla)} м²` : ""].filter(Boolean);
  return (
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

  return (
    <Stack>
      <FinHead fem={fem} />
      <SimpleGrid cols={{ base: 1, md: 2 }}>
        <Split title="Источники" total={fem.sources.total} items={fem.sources.items} color="#1D9E75" />
        <Split title="Использование" total={fem.uses.total} items={fem.uses.items} color="#878787" />
      </SimpleGrid>
      <CashFlow cf={fem.cashflow} />
    </Stack>
  );
}
