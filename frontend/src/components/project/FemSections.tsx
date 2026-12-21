import { useEffect, useState } from "react";
import { Alert, Badge, Card, Group, List, Loader, Progress, SimpleGrid, Stack, Table, Text, Title } from "@mantine/core";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Cap, Kpi, money, pct, useFemSrc, type Fem, type FemBudget, type FemSales } from "./FinModel";
import { Stub } from "./Stub";

/** Загрузка JSON ФЭМ проекта: undefined — грузится, null — ошибка. */
export function useFem(src: string | null | undefined) {
  const [fem, setFem] = useState<Fem | null | undefined>(undefined);
  useEffect(() => {
    setFem(undefined);
    if (!src) return;
    fetch(src, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(setFem)
      .catch(() => setFem(null));
  }, [src]);
  return fem;
}

const share = (part: number, total: number) => (total ? part / total : null);
const bar = (x: number) => Math.max(0, Math.min(100, x * 100));

export function Notes({ items }: { items?: string[] }) {
  if (!items?.length) return null;
  return (
    <Card>
      <Cap>Комментарии сверки</Cap>
      <List size="sm" spacing={6} mt="xs">{items.map((x) => <List.Item key={x}>{x}</List.Item>)}</List>
    </Card>
  );
}

function Head({ fem, title, children }: { fem: Fem; title: string; children: React.ReactNode }) {
  return (
    <Card>
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <div>
          <Title order={4}>{title}</Title>
          <Text size="sm" c="dimmed">{[fem.scenario, `обновлено ${fem.updated}`].join(" · ")}</Text>
        </div>
        <Badge variant="light" color="teal" style={{ flexShrink: 0 }}>Данные ФЭМ</Badge>
      </Group>
      <SimpleGrid cols={{ base: 2, md: 4 }} mt="md">{children}</SimpleGrid>
    </Card>
  );
}

const budgetFacts = (b: FemBudget) => {
  const hasFact = b.total_paid != null;
  return { hasFact, factLabel: b.fact_label + (b.as_of ? ` (${b.as_of})` : ""), left: hasFact ? b.total_plan - b.total_paid! : null };
};

export function BudgetHead({ fem, b }: { fem: Fem; b: FemBudget }) {
  const { hasFact, factLabel, left } = budgetFacts(b);
  return (
    <Head fem={fem} title="Бюджет проекта">
      <Kpi cap={`Бюджет, ${b.basis}`} value={money(b.total_plan)} />
      <Kpi cap={factLabel} value={hasFact ? money(b.total_paid) : "нет в ФЭМ"} />
      <Kpi cap="Остаток к оплате" value={money(left)} />
      <Kpi cap="Освоение бюджета" value={hasFact ? pct(share(b.total_paid!, b.total_plan)) : "—"} />
    </Head>
  );
}

export function BudgetTable({ b }: { b: FemBudget }) {
  const { factLabel, left } = budgetFacts(b);
  return (
    <Card>
      <Cap>Бюджет по статьям, {b.basis}</Cap>
      <Table mt="xs" fz="sm" verticalSpacing={6} highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Статья</Table.Th><Table.Th ta="right">Бюджет</Table.Th><Table.Th ta="right">{factLabel}</Table.Th>
            <Table.Th ta="right">Остаток</Table.Th><Table.Th>Освоение</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {b.items.map((x) => {
            const p = x.paid != null ? share(x.paid, x.plan) : null;
            return (
              <Table.Tr key={x.label}>
                <Table.Td>{x.label}</Table.Td>
                <Table.Td ta="right">{money(x.plan)}</Table.Td>
                <Table.Td ta="right">{money(x.paid)}</Table.Td>
                <Table.Td ta="right">{x.paid == null ? "—" : money(x.plan - x.paid)}</Table.Td>
                <Table.Td w={160}>
                  {p == null ? <Text size="xs" c="dimmed">нет данных</Text> : (
                    <Group gap={6} wrap="nowrap">
                      <Progress value={bar(p)} color="teal" size="sm" style={{ flex: 1 }} />
                      <Text size="xs" w={42} ta="right">{pct(p)}</Text>
                    </Group>
                  )}
                </Table.Td>
              </Table.Tr>
            );
          })}
        </Table.Tbody>
        <Table.Tfoot>
          <Table.Tr>
            <Table.Td fw={700}>Итого</Table.Td>
            <Table.Td ta="right" fw={700}>{money(b.total_plan)}</Table.Td>
            <Table.Td ta="right" fw={700}>{money(b.total_paid)}</Table.Td>
            <Table.Td ta="right" fw={700}>{money(left)}</Table.Td>
            <Table.Td />
          </Table.Tr>
        </Table.Tfoot>
      </Table>
    </Card>
  );
}

export function BudgetDeviation({ b }: { b: FemBudget }) {
  if (!b.deviation) return null;
  return (
    <Card>
      <Cap>Отклонения от первоначального бюджета</Cap>
      <Table mt="xs" fz="sm" verticalSpacing={6}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Статья</Table.Th><Table.Th ta="right">{b.deviation.base_label}</Table.Th>
            <Table.Th ta="right">{b.deviation.cur_label}</Table.Th><Table.Th ta="right">Отклонение</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {b.deviation.items.map((x) => {
            const d = x.current - x.base;
            return (
              <Table.Tr key={x.label}>
                <Table.Td>{x.label}</Table.Td>
                <Table.Td ta="right">{money(x.base)}</Table.Td>
                <Table.Td ta="right">{money(x.current)}</Table.Td>
                {/* перерасход — красным, экономия — зелёным */}
                <Table.Td ta="right" fw={600} c={d < -0.05 ? "teal" : d > 0.05 ? "red" : undefined}>
                  {Math.abs(d) < 0.05 ? "—" : (d > 0 ? "+" : "") + money(d)}
                </Table.Td>
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
    </Card>
  );
}

function Budget({ fem, b }: { fem: Fem; b: FemBudget }) {
  return (
    <Stack>
      <BudgetHead fem={fem} b={b} />
      <BudgetTable b={b} />
      <BudgetDeviation b={b} />
      <Notes items={b.notes} />
    </Stack>
  );
}

export function SalesHead({ fem, s }: { fem: Fem; s: FemSales }) {
  const rent = s.mode === "rent";
  const first = s.items[0];
  return (
    <Head fem={fem} title={rent ? "Аренда (доходы по ФЭМ)" : "Продажи"}>
      <Kpi cap={rent ? "Поступления от аренды за горизонт ФЭМ" : "План продаж, с НДС"} value={money(s.total)} />
      <Kpi cap={rent ? "Площадь в аренду, м²" : "Площадь к продаже, м²"} value={money(s.area)} />
      <Kpi cap={rent ? "Ставка офисов, ₸/м² в мес." : "Цена офисов, ₸/м²"} value={money(first?.price ?? null)} />
      <Kpi cap={rent ? "Факт аренды" : "Факт продаж"} value={s.fact ? money(s.fact.total) : "нет в ФЭМ"} />
    </Head>
  );
}

export function SalesItems({ s }: { s: FemSales }) {
  const rent = s.mode === "rent";
  return (
    <Card>
      <Cap>{rent ? "Арендопригодные площади и ставки" : "Что продаём"}</Cap>
      <Table mt="xs" fz="sm" verticalSpacing={6}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Позиция</Table.Th><Table.Th ta="right">Количество</Table.Th>
            <Table.Th ta="right">{rent ? "Ставка, ₸ в мес." : "Цена за ед., ₸"}</Table.Th>
            <Table.Th ta="right">{rent ? "Годовой доход, млн ₸" : "Сумма, млн ₸"}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {s.items.map((x) => (
            <Table.Tr key={x.label}>
              <Table.Td>{x.label}</Table.Td>
              <Table.Td ta="right">{x.qty.toLocaleString("ru-RU", { maximumFractionDigits: 1 })} {x.unit}</Table.Td>
              <Table.Td ta="right">{money(x.price)}</Table.Td>
              <Table.Td ta="right" fw={600}>{money(x.amount)}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Card>
  );
}

export function SalesChart({ s, height = 240 }: { s: FemSales; height?: number }) {
  const rent = s.mode === "rent";
  const per = s.schedule.period === "month" ? "месяцам" : s.schedule.period === "quarter" ? "кварталам" : "годам";
  const data = s.schedule.labels.map((q, i) => ({ q, v: s.schedule.values[i] }));
  return (
    <Card>
      <Cap>{rent ? "Поступления от аренды" : "План поступлений от продаж"} по {per}, млн ₸</Cap>
      <div style={{ height, marginTop: 12 }}>
        <ResponsiveContainer>
          <BarChart data={data} margin={{ top: 16, right: 8, left: 8, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#eceef2" />
            <XAxis dataKey="q" tickLine={false} fontSize={11} />
            <YAxis tickFormatter={(x: number) => money(x)} fontSize={11} width={64} />
            <Tooltip formatter={(x) => [`${money(Number(x))} млн ₸`, rent ? "Аренда" : "Поступления"]} cursor={{ fill: "rgba(0,0,0,0.04)" }} />
            <Bar dataKey="v" fill="#1D9E75" radius={2} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

function Sales({ fem, s }: { fem: Fem; s: FemSales }) {
  return (
    <Stack>
      <SalesHead fem={fem} s={s} />
      <SalesItems s={s} />
      <SalesChart s={s} />
      <Notes items={s.notes} />
    </Stack>
  );
}

/** Разделы «Бюджет» и «Продажи» карточки проекта из ФЭМ; если в ФЭМ такого блока нет — заглушка. */
export function FemSection({ src, section }: { src: string; section: "budget" | "sales" }) {
  const fem = useFem(src);
  if (fem === null) return <Alert color="red" title="ФЭМ">Не удалось загрузить данные ФЭМ.</Alert>;
  if (!fem) return <Card><Loader size="sm" /></Card>;
  if (section === "budget") return fem.budget ? <Budget fem={fem} b={fem.budget} /> : <Stub section={section} />;
  return fem.sales ? <Sales fem={fem} s={fem.sales} /> : <Stub section={section} />;
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <Text size="xs" c="dimmed">{k}</Text>
      <Text size="sm" fw={600}>{v}</Text>
    </div>
  );
}

/** Карточка раздела экономики на «Обзоре»: четыре главные цифры из ФЭМ или короткое описание, если данных нет. */
export function FemMini({ name, section, fallback }: { name: string; section: string; fallback: string }) {
  const fem = useFem(useFemSrc(name));
  const none = <Text size="sm" c="dimmed">{fallback}</Text>;
  if (!fem) return none;
  const M = (x: number | null) => (x == null ? "—" : `${money(x)} млн ₸`);
  let rows: [string, string][];
  let progress: number | null = null;
  if (section === "finmodel") {
    const k = fem.kpi;
    rows = [
      [k.revenue_label ?? "Выручка", M(k.revenue)],
      ["Чистая прибыль · ROS", `${M(k.net_profit)} · ${pct(k.ros)}`],
      [k.irr_label ?? "IRR", pct(k.irr)],
      [k.wacc != null ? `NPV при ${pct(k.wacc)}` : "NPV", M(k.npv)],
    ];
  } else if (section === "budget") {
    const b = fem.budget;
    if (!b) return none;
    const hasFact = b.total_paid != null;
    rows = [
      [`Бюджет (${b.basis.replace("млн ₸ ", "")})`, M(b.total_plan)],
      [b.fact_label + (b.as_of ? ` на ${b.as_of}` : ""), hasFact ? M(b.total_paid) : "нет в ФЭМ"],
      ["Остаток к оплате", hasFact ? M(b.total_plan - b.total_paid!) : "—"],
      ["Освоение", hasFact ? pct(share(b.total_paid!, b.total_plan)) : "—"],
    ];
    if (hasFact) progress = share(b.total_paid!, b.total_plan);
  } else {
    const s = fem.sales;
    if (!s) return none;
    const price = money(s.items[0]?.price ?? null);
    // первый период с поступлениями — «аренда за первый год»
    const fy = s.schedule.values.findIndex((v) => v > 0);
    rows = s.mode === "rent"
      ? [
          ["Аренда за горизонт ФЭМ", M(s.total)],
          ["Площадь в аренду", `${money(s.area)} м²`],
          ["Ставка офисов", `${price} ₸/м² в мес.`],
          [`Аренда ${fy >= 0 ? s.schedule.labels[fy] : ""} г.`, fy >= 0 ? M(s.schedule.values[fy]) : "—"],
        ]
      : [
          ["План продаж, с НДС", M(s.total)],
          ["Площадь к продаже", `${money(s.area)} м²`],
          ["Цена офисов", `${price} ₸/м²`],
          ["Факт продаж", s.fact ? M(s.fact.total) : "нет в ФЭМ"],
        ];
  }
  return (
    <div>
      <SimpleGrid cols={2} spacing="xs" verticalSpacing={8}>{rows.map(([k, v]) => <KV key={k} k={k} v={v} />)}</SimpleGrid>
      {progress != null && <Progress value={bar(progress)} color="teal" size="sm" mt="sm" />}
      <Text size="xs" c="dimmed" mt="sm">ФЭМ · обновлено {fem.updated}</Text>
    </div>
  );
}
