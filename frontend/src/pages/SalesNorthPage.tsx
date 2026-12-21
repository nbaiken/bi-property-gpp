import { useEffect, useMemo, useState } from "react";
import { Alert, Anchor, Box, Card, Group, List, Loader, SegmentedControl, SimpleGrid, Stack, Table, Text, Title } from "@mantine/core";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Link } from "react-router-dom";
import { api } from "../api";
import { heroStyle } from "../brand/assets";
import { Cap, money, pct } from "../components/project/FinModel";
import { DeckButtons, type Slide } from "../export/Deck";

/**
 * «Продажи · Север» — план продаж PD North 2027–2030. Данные — помесячные ряды по проектам,
 * выгруженные из «03_План_продаж_PD_2027-2030.xlsx» в frontend/public/data/sales/north.json
 * (как ФЭМ: обновить файл и выкатить фронтенд). Суммы — млн ₸ с НДС, площади — м².
 */
type Metric = "contract" | "gba" | "gla" | "cash";
// dash_name — название проекта в ГПП (в плане продаж названия свои); pid из выгрузки не используем:
// ссылку ищем по названию среди текущих проектов, id на проде и в локальной базе разные.
type SalesProject = {
  name: string; pid: number | null; dash_name: string | null; start: string; start_calc: string;
  m: Record<Metric, number[]>;
  // допущения расчёта: цена млн ₸/м², аванс (доля), рассрочка (мес), площади и откуда они
  a: { price: number; adv: number; inst: number; gba: number; gba30: number; gba_after: number; gla: number; gla30: number; eff: number; src: string };
};
type SalesPlan = { title: string; source: string; updated: string; months: string[]; projects: SalesProject[]; notes?: string[] };

const SRC = "/data/sales/north.json";
const METRICS: Record<Metric, { t: string; u: string; k: number; d: number; c: string }> = {
  contract: { t: "Контрактация", u: "млрд ₸", k: 1e3, d: 2, c: "#534AB7" },
  gba: { t: "Продажи, м² GBA", u: "тыс. м²", k: 1e3, d: 1, c: "#1D9E75" },
  gla: { t: "Продажи, м² GLA", u: "тыс. м²", k: 1e3, d: 1, c: "#2F8FCB" },
  cash: { t: "Поступления ДС", u: "млрд ₸", k: 1e3, d: 2, c: "#E0A030" },
};
const KEYS: Metric[] = ["contract", "gba", "gla", "cash"];
const YEARS = ["2027", "2028", "2029", "2030"];
const MONTHS = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const PALETTE = ["#534AB7", "#1D9E75", "#E0A030", "#2F8FCB", "#D85A30", "#8E6CC9", "#2BB3A0", "#C2A12E", "#5B7BD6", "#B5517A", "#7A8B99"];

const fmt = (x: number | null, d: number) =>
  x == null || Math.abs(x) < 1e-9 ? "—" : x.toLocaleString("ru-RU", { minimumFractionDigits: d, maximumFractionDigits: d });
const sum = (a: number[], ix: number[]) => ix.reduce((s, i) => s + a[i], 0);
const total = (a: number[]) => a.reduce((s, x) => s + x, 0);
const nowrap = { whiteSpace: "nowrap" } as const;

function ProjectName({ p, id }: { p: SalesProject; id: number | undefined }) {
  if (!id) return <Text span size="sm" fw={600}>{p.name}</Text>;
  return <Anchor component={Link} to={`/projects/${id}`} size="sm" fw={600}>{p.dash_name || p.name}</Anchor>;
}

/** Расчёты по плану: индексы месяцев по годам и итоги по всем проектам помесячно. */
function calc(d: SalesPlan) {
  const P = d.projects, MO = d.months;
  const idx = (y: string) => MO.flatMap((m, i) => (m.startsWith(y) ? [i] : []));
  const y27 = idx("2027");
  const T = Object.fromEntries(KEYS.map((k) => [k, MO.map((_, i) => P.reduce((s, p) => s + p.m[k][i], 0))])) as Record<Metric, number[]>;
  const color = (p: SalesProject) => PALETTE[P.indexOf(p) % PALETTE.length];
  return { P, MO, idx, y27, T, color };
}
type Calc = ReturnType<typeof calc>;
type Per = "y" | "m27" | "m";
const fm = (k: Metric, x: number) => fmt(x / METRICS[k].k, METRICS[k].d);

function Hero({ d, minHeight, grow, children }: { d: SalesPlan; minHeight: number; grow?: boolean; children?: React.ReactNode }) {
  return (
    <Card p="xl" style={{ ...heroStyle(minHeight), position: "relative", ...(grow ? { flex: 1, borderRadius: 20 } : {}) }}>
      <Text size="xs" fw={600} tt="uppercase" opacity={0.8}>PD North · план продаж 2027–2030</Text>
      <Title order={1} c="white">{d.title}</Title>
      <Text opacity={0.85}>{d.source} · обновлено {d.updated} · суммы с НДС 16%</Text>
      {children}
    </Card>
  );
}

function KpiCards({ c, mk, onPick }: { c: Calc; mk?: Metric; onPick?: (k: Metric) => void }) {
  return (
    <SimpleGrid cols={{ base: 2, md: 4 }}>
      {KEYS.map((k) => {
        const t = METRICS[k], on = mk === k;
        return (
          <Card key={k} withBorder padding="sm" className={onPick ? "clickable" : undefined} onClick={() => onPick?.(k)}
            style={{ background: on ? "var(--mantine-color-gray-0)" : undefined, borderColor: on ? t.c : undefined, borderWidth: on ? 2 : 1 }}>
            <Cap>{t.t}, {t.u}</Cap>
            <Text fz={24} fw={700} mt={4} c={t.c}>{fm(k, total(c.T[k]))}</Text>
            <Text size="xs" c="dimmed">план 2027–2030</Text>
            <Group justify="space-between" mt={6}>
              <Text size="xs">2027: {fm(k, sum(c.T[k], c.y27))}</Text>
              <Text size="xs" c="dimmed">факт: —</Text>
            </Group>
          </Card>
        );
      })}
    </SimpleGrid>
  );
}

function YearCharts({ c, cols = { base: 1, sm: 2, lg: 4 }, height = 190 }: { c: Calc; cols?: number | Record<string, number>; height?: number }) {
  return (
    <SimpleGrid cols={cols}>
      {KEYS.map((k) => {
        const t = METRICS[k];
        const data = YEARS.map((y) => ({ q: y, v: sum(c.T[k], c.idx(y)) / t.k }));
        return (
          <Card key={k}>
            <Group justify="space-between">
              <Cap>{t.t}, {t.u}</Cap>
              <Text size="sm" fw={700}>{fmt(data.reduce((s, x) => s + x.v, 0), t.d)}</Text>
            </Group>
            <div style={{ height, marginTop: 10 }}>
              <ResponsiveContainer>
                <BarChart data={data} margin={{ top: 18, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#eceef2" />
                  <XAxis dataKey="q" tickLine={false} fontSize={11} />
                  <YAxis tickFormatter={(x: number) => fmt(x, 0)} fontSize={11} width={44} />
                  <Tooltip formatter={(x) => [`${fmt(Number(x), t.d)} ${t.u}`, t.t]} cursor={{ fill: "rgba(0,0,0,0.04)" }} />
                  <Bar dataKey="v" fill={t.c} radius={3} isAnimationActive={false}>
                    <LabelList dataKey="v" position="top" fontSize={10} formatter={(x) => fmt(Number(x), t.d)} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        );
      })}
    </SimpleGrid>
  );
}

function Monthly2027({ c }: { c: Calc }) {
  return (
    <Card>
      <Cap>План / факт 2027 по месяцам</Cap>
      <div style={{ overflowX: "auto" }}>
        <Table mt="xs" fz="sm" verticalSpacing={4}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Показатель</Table.Th><Table.Th />
              {MONTHS.map((x) => <Table.Th key={x} ta="right">{x}</Table.Th>)}
              <Table.Th ta="right">Итого</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {KEYS.flatMap((k) => [
              <Table.Tr key={k + "p"}>
                <Table.Td fw={600} rowSpan={2} style={nowrap}>{METRICS[k].t}, {METRICS[k].u}</Table.Td>
                <Table.Td c="dimmed">план</Table.Td>
                {c.y27.map((i) => <Table.Td key={i} ta="right" style={nowrap}>{fm(k, c.T[k][i])}</Table.Td>)}
                <Table.Td ta="right" fw={700} style={nowrap}>{fm(k, sum(c.T[k], c.y27))}</Table.Td>
              </Table.Tr>,
              // факта пока нет — строка оставлена под будущие данные
              <Table.Tr key={k + "f"}>
                <Table.Td c="dimmed">факт</Table.Td>
                {c.y27.map((i) => <Table.Td key={i} ta="right" c="dimmed">—</Table.Td>)}
                <Table.Td ta="right" c="dimmed">—</Table.Td>
              </Table.Tr>,
            ])}
          </Table.Tbody>
        </Table>
      </div>
    </Card>
  );
}

const columns = (c: Calc, per: Per) => per === "y" ? YEARS.map((y) => ({ l: y, ix: c.idx(y) }))
  : per === "m27" ? c.y27.map((i) => ({ l: MONTHS[i % 12], ix: [i] }))
  : c.MO.map((mo, i) => ({ l: `${MONTHS[+mo.slice(5) - 1]} ${mo.slice(2, 4)}`, ix: [i] }));

/** Показатель по проектам: столбики с разбивкой по проектам. */
function ByProjectsChart({ c, mk, per, height = 300 }: { c: Calc; mk: Metric; per: Per; height?: number }) {
  const m = METRICS[mk];
  const cols = columns(c, per);
  const active = c.P.filter((p) => p.m[mk].some((x) => x > 0));
  const stack = cols.map((col) => Object.fromEntries([["q", col.l], ...active.map((p) => {
    const x = sum(p.m[mk], col.ix) / m.k;
    return [p.name, x > 1e-9 ? x : null];
  })]));
  return (
    <div style={{ height, marginTop: 8 }}>
      <ResponsiveContainer>
        <BarChart data={stack} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#eceef2" />
          <XAxis dataKey="q" tickLine={false} fontSize={10} interval={per === "m" ? 2 : 0} />
          <YAxis tickFormatter={(x: number) => fmt(x, 0)} fontSize={11} width={48} />
          <Tooltip filterNull itemSorter={(it) => -(Number(it.value) || 0)}
            formatter={(x, n) => [`${fmt(Number(x), m.d)} ${m.u}`, n]} cursor={{ fill: "rgba(0,0,0,0.04)" }} />
          {active.map((p) => (
            <Bar key={p.name} dataKey={p.name} name={p.dash_name || p.name} stackId="s" fill={c.color(p)} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Показатель по проектам: таблица по периодам. */
function ByProjectsTable({ c, mk, per, ids, fz = "sm" }: { c: Calc; mk: Metric; per: Per; ids: Record<string, number>; fz?: string }) {
  const cols = columns(c, per);
  const pid = (p: SalesProject) => (p.dash_name ? ids[p.dash_name] : undefined);
  // часть площадей по договорам конца 2030 оплачивается в 2031 — показываем отдельно
  const after = (p: SalesProject) => (mk === "gba" ? p.a.gba_after : Math.max(0, p.a.gla - p.a.gla30));
  const showAfter = mk === "gba" || mk === "gla";
  return (
    <div style={{ overflowX: "auto", marginTop: fz === "sm" ? 12 : 0 }}>
      <Table fz={fz} verticalSpacing={fz === "sm" ? 6 : 2} highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Проект</Table.Th><Table.Th style={nowrap}>Старт продаж</Table.Th>
            {cols.map((col) => <Table.Th key={col.l} ta="right" style={nowrap}>{col.l}</Table.Th>)}
            <Table.Th ta="right">Итого</Table.Th>
            {showAfter && <Table.Th ta="right" style={nowrap}>После 2030</Table.Th>}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {c.P.map((p) => (
            <Table.Tr key={p.name}>
              <Table.Td>
                <Group gap={8} wrap="nowrap">
                  <div style={{ width: 8, height: 8, borderRadius: 2, background: c.color(p), flexShrink: 0 }} />
                  <div>
                    <ProjectName p={p} id={pid(p)} />
                    {!pid(p) ? <Text size="xs" c="orange">нет в дашборде</Text>
                      : p.dash_name !== p.name && <Text size="xs" c="dimmed">в плане: {p.name}</Text>}
                  </div>
                </Group>
              </Table.Td>
              <Table.Td style={nowrap}>{p.start}</Table.Td>
              {cols.map((col) => <Table.Td key={col.l} ta="right" style={nowrap}>{fm(mk, sum(p.m[mk], col.ix))}</Table.Td>)}
              <Table.Td ta="right" fw={700} style={nowrap}>{fm(mk, total(p.m[mk]))}</Table.Td>
              {showAfter && <Table.Td ta="right" c="dimmed" style={nowrap}>{fm(mk, after(p))}</Table.Td>}
            </Table.Tr>
          ))}
        </Table.Tbody>
        <Table.Tfoot>
          <Table.Tr>
            <Table.Td fw={700}>Итого PD North</Table.Td><Table.Td />
            {cols.map((col) => <Table.Td key={col.l} ta="right" fw={700} style={nowrap}>{fm(mk, sum(c.T[mk], col.ix))}</Table.Td>)}
            <Table.Td ta="right" fw={700} style={nowrap}>{fm(mk, total(c.T[mk]))}</Table.Td>
            {showAfter && <Table.Td ta="right" fw={700} style={nowrap}>{fm(mk, c.P.reduce((s, p) => s + after(p), 0))}</Table.Td>}
          </Table.Tr>
        </Table.Tfoot>
      </Table>
    </div>
  );
}

function Assumptions({ d, c, ids, notes = true, fz = "sm" }: { d: SalesPlan; c: Calc; ids: Record<string, number>; notes?: boolean; fz?: string }) {
  const pid = (p: SalesProject) => (p.dash_name ? ids[p.dash_name] : undefined);
  return (
    <Card>
      <Cap>Допущения расчёта</Cap>
      <div style={{ overflowX: "auto" }}>
        <Table mt="xs" fz={fz} verticalSpacing={fz === "sm" ? 6 : 4}>
          <Table.Thead>
            <Table.Tr>
              {["Проект", "Старт в расчёте"].map((x) => <Table.Th key={x} style={nowrap}>{x}</Table.Th>)}
              {["Цена, млн ₸/м²", "Аванс", "Рассрочка, мес", "GBA, м²", "GBA 2027–2030", "GLA, м²", "GLA/GBA"].map((x) => (
                <Table.Th key={x} ta="right" style={nowrap}>{x}</Table.Th>
              ))}
              <Table.Th>Источник площади / цены</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {c.P.map((p) => (
              <Table.Tr key={p.name}>
                <Table.Td style={nowrap}><ProjectName p={p} id={pid(p)} /></Table.Td>
                <Table.Td>{p.start_calc}</Table.Td>
                <Table.Td ta="right">{fmt(p.a.price, 2)}</Table.Td>
                <Table.Td ta="right">{pct(p.a.adv)}</Table.Td>
                <Table.Td ta="right">{money(p.a.inst)}</Table.Td>
                <Table.Td ta="right">{Math.abs(p.a.gba) < 0.5 ? "—" : money(p.a.gba)}</Table.Td>
                <Table.Td ta="right">{Math.abs(p.a.gba30) < 0.5 ? "—" : money(p.a.gba30)}</Table.Td>
                <Table.Td ta="right">{Math.abs(p.a.gla) < 0.5 ? "—" : money(p.a.gla)}</Table.Td>
                <Table.Td ta="right">{pct(p.a.eff)}</Table.Td>
                <Table.Td style={{ whiteSpace: "normal" }}><Text size="xs" c="dimmed">{p.a.src}</Text></Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </div>
      {notes && !!d.notes?.length && (
        <List size="sm" spacing={6} mt="md">{d.notes.map((x) => <List.Item key={x}>{x}</List.Item>)}</List>
      )}
    </Card>
  );
}

/** Колода «Продажи · Север»: обложка с итогами, графики по годам, помесячно 2027, по проектам, допущения. */
function salesSlides(d: SalesPlan, c: Calc, ids: Record<string, number>): Slide[] {
  const out: Slide[] = [
    {
      title: d.title, cover: true,
      body: (
        <Stack h="100%" gap="lg" p={36}>
          <div style={{ flex: 1, display: "flex", flexDirection: "column" }}><Hero d={d} minHeight={0} grow /></div>
          <KpiCards c={c} />
          <Text size="xs" c="dimmed">Суммы с НДС 16% · факт продаж появится, когда будут данные · gpp.biproperty.kz</Text>
        </Stack>
      ),
    },
    { title: "План по годам", body: <YearCharts c={c} cols={2} height={200} /> },
    { title: "План / факт 2027 по месяцам", body: <Monthly2027 c={c} /> },
  ];
  for (const k of ["contract", "cash", "gba"] as Metric[]) {
    const m = METRICS[k];
    out.push({
      title: `${m.t} по проектам, ${m.u}`,
      body: (
        <Card>
          <Group gap="md" mb="xs">
            {c.P.filter((p) => p.m[k].some((x) => x > 0)).map((p) => (
              <Group key={p.name} gap={6} wrap="nowrap">
                <div style={{ width: 10, height: 10, borderRadius: 2, background: c.color(p) }} />
                <Text size="xs">{p.dash_name || p.name}</Text>
              </Group>
            ))}
          </Group>
          <ByProjectsChart c={c} mk={k} per="y" height={440} />
        </Card>
      ),
    });
    out.push({ title: `${m.t} по проектам и годам, ${m.u}`, body: <Card padding="sm"><ByProjectsTable c={c} mk={k} per="y" ids={ids} fz="xs" /></Card> });
  }
  out.push({ title: "Допущения расчёта", body: <Assumptions d={d} c={c} ids={ids} notes={false} fz="xs" /> });
  if (d.notes?.length) {
    out.push({ title: "Примечания", body: <Card><List size="sm" spacing="sm">{d.notes.map((x) => <List.Item key={x}>{x}</List.Item>)}</List></Card> });
  }
  return out;
}

export default function SalesNorthPage() {
  const [d, setD] = useState<SalesPlan | null | undefined>(undefined);
  const [mk, setMk] = useState<Metric>("contract");
  const [per, setPer] = useState<Per>("y");

  const [ids, setIds] = useState<Record<string, number>>({});
  useEffect(() => {
    api.get<{ id: number; name: string }[]>("/projects/")
      .then((ps) => setIds(Object.fromEntries(ps.map((p) => [p.name, p.id]))))
      .catch(() => setIds({}));
    fetch(SRC, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(setD)
      .catch(() => setD(null));
  }, []);
  const c = useMemo(() => (d ? calc(d) : null), [d]);
  const slides = useMemo(() => (d && c ? salesSlides(d, c, ids) : null), [d, c, ids]);

  if (d === null) return <Alert color="red" title="Продажи · Север">Не удалось загрузить план продаж.</Alert>;
  if (!d || !c) return <Loader />;
  const m = METRICS[mk];

  return (
    <Stack>
      <Hero d={d} minHeight={170}>
        <Box visibleFrom="sm" style={{ position: "absolute", top: 16, right: 16 }}>
          <DeckButtons slides={slides} deck="Продажи · Север" file="ГПП — Продажи Север" variant="white" />
        </Box>
      </Hero>

      <KpiCards c={c} mk={mk} onPick={setMk} />
      <YearCharts c={c} />
      <Monthly2027 c={c} />

      <Card>
        <Group justify="space-between" wrap="wrap" gap="sm">
          <SegmentedControl value={mk} onChange={(v) => setMk(v as Metric)} data={KEYS.map((k) => ({ value: k, label: METRICS[k].t }))} />
          <SegmentedControl value={per} onChange={(v) => setPer(v as Per)}
            data={[{ value: "y", label: "По годам" }, { value: "m27", label: "2027 по месяцам" }, { value: "m", label: "Помесячно 2027–2030" }]} />
        </Group>
        <Text size="xs" fw={700} tt="uppercase" c="dimmed" mt={14}>{m.t} по проектам, {m.u}</Text>
        <ByProjectsChart c={c} mk={mk} per={per} />
        <ByProjectsTable c={c} mk={mk} per={per} ids={ids} />
      </Card>

      <Assumptions d={d} c={c} ids={ids} />
    </Stack>
  );
}
