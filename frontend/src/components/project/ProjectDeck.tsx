import { useEffect, useMemo, useState } from "react";
import { Badge, Card, Group, SimpleGrid, Stack, Table, Text, Title } from "@mantine/core";
import { api } from "../../api";
import { heroStyle } from "../../brand/assets";
import { BODY_H, chunk, DeckButtons, part, type Slide } from "../../export/Deck";
import { fmtDate, HEALTH, STAGE, STATUS, TASK_STATE } from "../../lib";
import type { ProjectDetail, Task } from "../../types";
import { Gantt, GanttLegend, type GanttRow } from "../Gantt";
import { BudgetDeviation, BudgetHead, BudgetTable, Notes, SalesChart, SalesHead, SalesItems, useFem } from "./FemSections";
import { CashFlow, FinHead, Split } from "./FinModel";

/** Строки графика по фазам: группа фаз и её контрольные точки. */
export function phaseRows(p: ProjectDetail): GanttRow[] {
  return p.roadmap.segments.map((s, i) => ({
    id: i, label: s.group, segments: [{ color: s.color, label: s.group, base: s.base, forecast: s.forecast }],
    marks: p.roadmap.milestones.filter((m) => p.tasks.some((t) => t.milestone_code === m.code &&
      p.phases.find((ph) => ph.id === t.phase)?.group === s.group))
      .map((m) => ({ label: `${m.code} ${m.name}`, base: m.base, forecast: m.forecast, done: m.done })),
  }));
}

const Cap = ({ children }: { children: React.ReactNode }) => <Text size="xs" fw={700} tt="uppercase" c="dimmed">{children}</Text>;

function Kv({ k, v, c }: { k: string; v: React.ReactNode; c?: string }) {
  return (
    <div>
      <Text size="xs" c="dimmed">{k}</Text>
      <Text size="sm" fw={600} c={c}>{v || "—"}</Text>
    </div>
  );
}

function Big({ cap, value, sub, c }: { cap: string; value: string; sub?: string; c?: string }) {
  return (
    <Card withBorder padding="md">
      <Cap>{cap}</Cap>
      <Text fz={26} fw={700} mt={4} c={c}>{value}</Text>
      {sub && <Text size="sm" c="dimmed">{sub}</Text>}
    </Card>
  );
}

const delayText = (d: number) => (d > 0 ? `+${d}` : d < 0 ? `−${-d}` : "0");
const delayColor = (d: number) => (d > 0 ? "red" : d < 0 ? "teal" : undefined);

/** Обложка: название, статус, главные сроки и фото площадки. */
function Cover({ p, photo }: { p: ProjectDetail; photo: string | null }) {
  const pct = p.tasks_total ? Math.round((p.tasks_done / p.tasks_total) * 100) : 0;
  const h = HEALTH[p.health];
  return (
    <div style={{ display: "flex", height: "100%" }}>
      <div style={{ flex: 1, padding: "40px 40px 32px", display: "flex", flexDirection: "column" }}>
        <Text size="sm" fw={700} tt="uppercase" c="dimmed">Паспорт проекта · BI Property</Text>
        <Title order={1} fz={44} lh={1.1} mt="sm">{p.name}</Title>
        <Group gap="xs" mt="md">
          <Badge size="lg" variant="light">{p.type}</Badge>
          <Badge size="lg" variant="outline" color="gray">{STATUS[p.status]}</Badge>
          <Badge size="lg" variant="outline" color="royal">{STAGE[p.stage]}</Badge>
          <Badge size="lg" variant="filled" color={h.color}>{p.health === "ok" ? h.label : p.health_label}</Badge>
        </Group>
        <Text size="lg" c="dimmed" mt="md">{p.city} · {p.directorate} · владелец {p.owner}</Text>
        <SimpleGrid cols={2} mt="auto" spacing="md">
          <Big cap="Выполнение ГПР" value={`${pct}%`} sub={`${p.tasks_done} из ${p.tasks_total} задач`} />
          <Big cap={`Ключевая веха · ${p.key_milestone ?? "—"}`} value={fmtDate(p.key_forecast)} sub={`план ${fmtDate(p.key_base)}`}
            c={p.delay > 0 ? "red" : undefined} />
          <Big cap="Срок ГПП" value={fmtDate(p.gpp_deadline)}
            sub={p.gpp_over_days && p.gpp_over_days > 0 ? `прогноз позже на ${p.gpp_over_days} дн` : p.gpp_deadline ? "прогноз в сроке" : undefined}
            c={p.gpp_over_days && p.gpp_over_days > 0 ? "red" : undefined} />
          <Big cap="Отклонение ключевой вехи" value={`${delayText(p.delay)} дн`} c={delayColor(p.delay)}
            sub={p.delay > 0 ? "отставание от плана" : p.delay < 0 ? "опережение плана" : "в графике"} />
        </SimpleGrid>
        <Text size="xs" c="dimmed" mt="md">Данные на {fmtDate(new Date().toISOString())} · gpp.biproperty.kz</Text>
      </div>
      <div style={{ width: 500, flexShrink: 0, ...(photo ? { background: `url(${photo}) center/cover no-repeat` } : heroStyle(0)) }} />
    </div>
  );
}

/** Паспорт: общие сведения и поля по блокам; блоки раскладываем по слайдам, чтобы влезли. */
function passportSlides(p: ProjectDetail): Slide[] {
  const COLS = 4, ROW = 44, HEADER = 28, CARD_PAD = 32, GAP = 16;
  const main = (
    <Card key="main">
      <SimpleGrid cols={COLS}>
        <Kv k="Город · управление" v={`${p.city} · ${p.directorate}`} />
        <Kv k="Старт проекта" v={fmtDate(p.start_date)} />
        <Kv k="Срок ГПП" v={fmtDate(p.gpp_deadline)} />
        <Kv k={`Ключевая веха (${p.key_milestone ?? "—"})`} v={`${fmtDate(p.key_base)} → ${fmtDate(p.key_forecast)}`} c={p.gpp_over_days && p.gpp_over_days > 0 ? "red" : undefined} />
        <Kv k="Владелец" v={p.owner} />
        <Kv k="Менеджеры" v={p.managers.map((m) => m.name).join(", ")} />
      </SimpleGrid>
    </Card>
  );
  const blocks = [...new Set(p.passport_fields.map((f) => f.block))].map((b) => {
    const fields = p.passport_fields.filter((f) => f.block === b);
    return {
      h: HEADER + Math.ceil(fields.length / COLS) * ROW + CARD_PAD,
      node: (
        <Card key={b}>
          <Cap>{b}</Cap>
          <SimpleGrid cols={COLS} mt="xs" verticalSpacing="sm">
            {fields.map((f) => <Kv key={f.id} k={f.label} v={p.passport[f.id]} />)}
          </SimpleGrid>
        </Card>
      ),
    };
  });
  // раскладка «сколько влезет»: первый слайд начинается с общих сведений
  const pages: React.ReactNode[][] = [[main]];
  let used = 2 * ROW + CARD_PAD;
  for (const b of blocks) {
    if (used + GAP + b.h > BODY_H - 12 && pages[pages.length - 1].length) { pages.push([]); used = 0; }
    pages[pages.length - 1].push(b.node);
    used += b.h + GAP;
  }
  const out = pages.map((nodes, i) => ({ title: part("Паспорт проекта", i, pages.length), body: <Stack gap="md">{nodes}</Stack> }));
  if (p.action_plan.trim()) {
    out.push({
      title: "Action Plan",
      body: <Card h="100%"><Text fz="lg" style={{ whiteSpace: "pre-line" }}>{p.action_plan}</Text></Card>,
    });
  }
  return out;
}

function milestoneSlides(p: ProjectDetail): Slide[] {
  const ms = p.roadmap.milestones;
  if (!ms.length) return [];
  const parts = chunk(ms, 11);
  return parts.map((rows, i) => ({
    title: part("Контрольные точки", i, parts.length),
    body: (
      <Card>
        <Table fz="sm" verticalSpacing={8}>
          <Table.Thead>
            <Table.Tr><Table.Th>КТ</Table.Th><Table.Th>План</Table.Th><Table.Th>Прогноз / факт</Table.Th><Table.Th ta="right">Отклонение, дн</Table.Th><Table.Th>Статус</Table.Th></Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((m) => (
              <Table.Tr key={m.code}>
                <Table.Td style={{ whiteSpace: "normal" }}><Badge size="sm" mr={8}>{m.code}</Badge>{m.name}</Table.Td>
                <Table.Td>{fmtDate(m.base)}</Table.Td>
                <Table.Td>{fmtDate(m.forecast)}</Table.Td>
                <Table.Td ta="right" fw={600} c={delayColor(m.delay)}>{delayText(m.delay)}</Table.Td>
                <Table.Td>{m.done ? <Badge color="teal" variant="light">выполнена</Badge> : <Text size="sm" c="dimmed">впереди</Text>}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Card>
    ),
  }));
}

function ganttSlides(p: ProjectDetail): Slide[] {
  const rows = phaseRows(p);
  if (!rows.length) return [];
  const parts = chunk(rows, 9);
  return parts.map((rs, i) => ({
    title: part("График по фазам: план и прогноз", i, parts.length),
    body: (
      <Card>
        <GanttLegend groups={p.roadmap.segments} mode="both" marksLabel="Ключевые вехи" />
        <Gantt rows={rs} mode="both" labelWidth={220} />
      </Card>
    ),
  }));
}

/** ГПР целиком: фазы и задачи, по ~20 строк на слайд. */
function gprSlides(p: ProjectDetail): Slide[] {
  type Line = { header: string; done: number; total: number } | Task;
  const lines: Line[] = [];
  const live = p.tasks.filter((t) => !t.is_deleted);
  for (const ph of p.phases) {
    const ts = live.filter((t) => t.phase === ph.id);
    if (!ts.length) continue;
    lines.push({ header: ph.name, done: ts.filter((t) => t.done).length, total: ts.length });
    lines.push(...ts);
  }
  // задачи без фазы из списка (на всякий случай) — в конец
  const seen = new Set(lines.filter((l): l is Task => !("header" in l)).map((t) => t.id));
  lines.push(...live.filter((t) => !seen.has(t.id)));
  if (!lines.length) return [];
  const parts = chunk(lines, 16);
  return parts.map((ls, i) => ({
    title: part(`ГПР · выполнено ${p.tasks_done} из ${p.tasks_total}`, i, parts.length),
    body: (
      <Card padding="sm">
        <Table fz="xs" verticalSpacing={5} layout="fixed">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Задача</Table.Th><Table.Th w={170}>Ответственный</Table.Th>
              <Table.Th w={160}>План</Table.Th><Table.Th w={160}>Прогноз / факт</Table.Th>
              <Table.Th w={56} ta="right">Откл.</Table.Th><Table.Th w={130}>Статус</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {ls.map((l, k) => "header" in l ? (
              <Table.Tr key={`ph${k}`} className="row-phase">
                <Table.Td colSpan={5}>{l.header}</Table.Td><Table.Td>{l.done}/{l.total}</Table.Td>
              </Table.Tr>
            ) : (
              <Table.Tr key={l.id} className={l.done ? "row-done" : l.overdue_days > 0 ? "row-late" : undefined}>
                <Table.Td style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={l.name}>
                  {l.milestone_code && <Badge size="xs" mr={6}>{l.milestone_code}</Badge>}{l.name}
                </Table.Td>
                <Table.Td style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{l.assignee_name || l.function_name || "—"}</Table.Td>
                <Table.Td>{fmtDate(l.base_start)} – {fmtDate(l.base_finish)}</Table.Td>
                <Table.Td>{fmtDate(l.actual_start ?? l.forecast_start)} – {fmtDate(l.actual_finish ?? l.forecast_finish)}</Table.Td>
                <Table.Td ta="right" c={delayColor(l.delay_days)} fw={l.delay_days ? 600 : undefined}>{delayText(l.delay_days)}</Table.Td>
                <Table.Td><Badge size="sm" variant={l.state === "in_progress" ? "filled" : "light"} color={TASK_STATE[l.state].color}>{TASK_STATE[l.state].label}</Badge></Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Card>
    ),
  }));
}

/** Кнопки «Презентация» / «Скачать PDF» карточки проекта: всё о проекте одним файлом. */
export function ProjectDeckButtons({ p, femSrc }: { p: ProjectDetail; femSrc: string | null | undefined }) {
  const fem = useFem(femSrc);
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  const cover = p.photos[0]?.id;
  useEffect(() => {
    if (!cover) { setPhoto(null); return; }
    let url: string | null = null;
    api.blobUrl(`/project-photos/${cover}/file/`).then((u) => setPhoto((url = u))).catch(() => setPhoto(null));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [cover]);

  // ждём ФЭМ (если он есть) и фото — иначе в PDF попадут «загрузка…»
  const ready = femSrc !== undefined && (!femSrc || fem !== undefined) && photo !== undefined;

  const slides = useMemo<Slide[] | null>(() => {
    if (!ready) return null;
    const out: Slide[] = [{ title: "Обложка", cover: true, body: <Cover p={p} photo={photo ?? null} /> }];
    out.push(...passportSlides(p), ...milestoneSlides(p), ...ganttSlides(p), ...gprSlides(p));
    if (fem) {
      out.push({
        title: "Финмодель",
        body: (
          <Stack>
            <FinHead fem={fem} />
            <SimpleGrid cols={2}>
              <Split title="Источники" total={fem.sources.total} items={fem.sources.items} color="#1D9E75" />
              <Split title="Использование" total={fem.uses.total} items={fem.uses.items} color="#878787" />
            </SimpleGrid>
          </Stack>
        ),
      });
      out.push({ title: "Финмодель: денежный поток", body: <Stack><FinHead fem={fem} /><CashFlow cf={fem.cashflow} height={340} /></Stack> });
      if (fem.budget) {
        out.push({ title: "Бюджет", body: <Stack><BudgetHead fem={fem} b={fem.budget} /><BudgetTable b={fem.budget} /></Stack> });
        if (fem.budget.deviation || fem.budget.notes?.length) {
          out.push({ title: "Бюджет: отклонения", body: <Stack><BudgetDeviation b={fem.budget} /><Notes items={fem.budget.notes} /></Stack> });
        }
      }
      if (fem.sales) {
        const rent = fem.sales.mode === "rent";
        out.push({ title: rent ? "Аренда" : "Продажи", body: <Stack><SalesHead fem={fem} s={fem.sales} /><SalesItems s={fem.sales} /></Stack> });
        out.push({ title: rent ? "Аренда: поступления" : "Продажи: план поступлений", body: <Stack><SalesChart s={fem.sales} height={330} /><Notes items={fem.sales.notes} /></Stack> });
      }
    }
    return out;
  }, [ready, p, fem, photo]);

  return <DeckButtons slides={slides} deck={p.name} file={`ГПП — ${p.name}`} />;
}
