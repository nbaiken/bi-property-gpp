import { Fragment, useState } from "react";
import { ActionIcon, Badge, Card, Group, Loader, SegmentedControl, Tabs, Text, Title, Tooltip } from "@mantine/core";
import dayjs from "dayjs";
import { api } from "../api";
import { fmtDate, TASK_STATE } from "../lib";
import type { Health, ProjectRow, Roadmap, Segment, Task } from "../types";
import { DelayBadge, notifyError } from "./common";
import type { GanttMode } from "./Gantt";
import { TaskDrawer } from "./TaskDrawer";
import { LastComment } from "./TaskTable";

export type DashProject = ProjectRow & Roadmap;

const ORANGE = "#F08C00"; // СМР / строительство
const SALES = "#2FA36B"; // КТ7 старт продаж
const GRID = "minmax(220px, 300px) 1fr 64px 220px";

const STATUS: Record<Health, { color: string; text: (p: DashProject) => string }> = {
  ok: { color: "teal", text: () => "в графике" },
  late: { color: "orange", text: (p) => `отставание +${p.delay} дн` },
  over: { color: "red", text: (p) => `ГПП +${p.gpp_over_days} дн` },
  paused: { color: "gray", text: () => "приостановлен" },
  draft: { color: "indigo", text: () => "черновик" },
};

const segColor = (s: { group: string; color: string }) => (/смр|строит/i.test(s.group) ? ORANGE : s.color);
type Span = [string | null, string | null];

/** Шкала: позиция даты в % ширины дорожки. */
function useScale(rows: DashProject[]) {
  const ds = rows.flatMap((p) => p.segments.flatMap((s) => [...s.base, ...s.forecast])).filter(Boolean) as string[];
  const lo = dayjs(ds.length ? ds.reduce((a, b) => (a < b ? a : b)) : undefined).startOf("year");
  const hi = dayjs(ds.length ? ds.reduce((a, b) => (a > b ? a : b)) : undefined).endOf("year");
  const pct = (d: string | number) => ((dayjs(d).valueOf() - lo.valueOf()) / (hi.valueOf() - lo.valueOf())) * 100;
  const years: number[] = [];
  for (let y = lo.year(); y <= hi.year(); y++) years.push(y);
  return { pct, years };
}

function Bars({ items, mode, pct, title, marks }: {
  items: { color: string; base: Span; forecast: Span; label: string }[];
  mode: GanttMode; pct: (d: string | number) => number; title: string;
  marks?: DashProject["milestones"];
}) {
  const lane = (plan: boolean) => {
    const h = plan && mode === "both" ? 6 : 10;
    const top = mode === "both" ? (plan ? 4 : 13) : 7;
    return items.map((s, k) => {
      const [a, b] = plan ? s.base : s.forecast;
      if (!a || !b) return null;
      return (
        <Tooltip key={`${plan}${k}`} withinPortal multiline w={260} label={
          <>
            <b>{title} · {s.label}</b><br />
            План: {fmtDate(s.base[0])} – {fmtDate(s.base[1])}<br />
            Прогноз: {fmtDate(s.forecast[0])} – {fmtDate(s.forecast[1])}
            {marks?.filter((m) => ["КТ7", "КТ9"].includes(m.code)).map((m) => (
              <Fragment key={m.code}><br />{m.code} {m.name}: план {fmtDate(m.base)}, прогноз {fmtDate(m.forecast)}</Fragment>
            ))}
          </>
        }>
          <div style={{
            position: "absolute", left: `${pct(a)}%`, width: `max(3px, ${pct(b) - pct(a)}%)`, top, height: h, borderRadius: h,
            background: s.color, opacity: plan ? 0.3 : 1,
          }} />
        </Tooltip>
      );
    });
  };
  return (
    <>
      {mode !== "fc" && lane(true)}
      {mode !== "plan" && lane(false)}
      {marks?.map((m) => {
        const d = mode === "plan" ? m.base : m.forecast;
        if (!d || !["КТ7", "КТ9"].includes(m.code)) return null;
        const sales = m.code === "КТ7";
        return (
          <Tooltip key={m.code} withinPortal label={`${m.code} ${m.name}: план ${fmtDate(m.base)}, прогноз ${fmtDate(m.forecast)}`}>
            <div style={{
              position: "absolute", left: `calc(${pct(d)}% - 6px)`, top: mode === "both" ? 11 : 6, width: 12, height: 12,
              borderRadius: sales ? "50%" : 2, transform: sales ? undefined : "rotate(45deg) scale(0.85)",
              background: sales ? SALES : "#1E1E4F", border: "2px solid #fff", boxShadow: "0 0 0 1px #0002",
            }} />
          </Tooltip>
        );
      })}
    </>
  );
}

function Timeline({ children, years, pct, h = 26 }: { children?: React.ReactNode; years: number[]; pct: (d: string | number) => number; h?: number }) {
  const today = pct(Date.now());
  return (
    <div style={{ position: "relative", height: h }}>
      {years.map((y) => <div key={y} style={{ position: "absolute", left: `${pct(`${y}-01-01`)}%`, top: 0, bottom: 0, borderLeft: "1px solid #E9ECF3" }} />)}
      {today >= 0 && today <= 100 && <div style={{ position: "absolute", left: `${today}%`, top: 0, bottom: 0, borderLeft: "2px dashed #0922D6", opacity: 0.5 }} />}
      {children}
    </div>
  );
}

const NOWRAP = { whiteSpace: "nowrap", flexShrink: 0 } as const;

/** Сроки вместо шкалы в раскрытых строках: план и прогноз (или факт). */
function Dates({ base, fc, fact }: { base: Span; fc: Span; fact?: boolean }) {
  const r = ([a, b]: Span) => (a === b ? fmtDate(a) : `${fmtDate(a)} – ${fmtDate(b)}`);
  return (
    <Group gap="xl" wrap="nowrap" px="xs" style={{ flexShrink: 0 }}>
      <Text size="xs" c="dimmed" w={190} style={NOWRAP}>План: <Text span size="xs" c="dark">{r(base)}</Text></Text>
      <Text size="xs" c="dimmed" w={200} style={NOWRAP}>{fact ? "Факт" : "Прогноз"}: <Text span size="xs" c="dark">{r(fc)}</Text></Text>
    </Group>
  );
}

function ProjectBlock({ p, mode, scale, onOpen }: { p: DashProject; mode: GanttMode; scale: ReturnType<typeof useScale>; onOpen: () => void }) {
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [drawer, setDrawer] = useState<Task | null>(null);
  const load = () => api.get<Task[]>(`/dashboard/projects/${p.id}/tasks/`).then(setTasks).catch(notifyError);
  const toggle = () => {
    setOpen(!open);
    if (!tasks) load();
  };
  const st = STATUS[p.health];
  const segs = (ss: Segment[]) => ss.map((s) => ({ ...s, color: segColor(s), label: s.group }));
  return (
    <>
      <div className="roadmap-row clickable" style={{ display: "grid", gridTemplateColumns: GRID, alignItems: "center", borderTop: "1px solid #F1F3F5" }} onClick={toggle}>
        <Group gap={6} wrap="nowrap" px="xs">
          <Text size="sm" c="dimmed">{open ? "▾" : "▸"}</Text>
          {p.is_priority && <Text c="yellow.7">★</Text>}
          <Text fz={13} fw={600} lineClamp={1} title={p.name}>{p.name}</Text>
          <ActionIcon size="xs" variant="subtle" aria-label="Открыть карточку" onClick={(e) => { e.stopPropagation(); onOpen(); }}>→</ActionIcon>
        </Group>
        <Timeline years={scale.years} pct={scale.pct}>
          <Bars items={segs(p.segments)} mode={p.status === "paused" ? "plan" : mode} pct={scale.pct} title={p.name} marks={p.milestones} />
        </Timeline>
        <Text size="sm" ta="center">{p.tasks_done}/{p.tasks_total}</Text>
        <Badge color={st.color} variant="light" fullWidth>{st.text(p)}</Badge>
      </div>
      {open && !tasks && <Loader size="xs" m="xs" />}
      {open && tasks && p.segments.map((s) => {
        const ts = tasks.filter((t) => t.phase_group === s.group);
        if (!ts.length) return null;
        const isOpen = phase === s.group;
        return (
          <Fragment key={s.group}>
            <div className="clickable" style={{ display: "grid", gridTemplateColumns: GRID, alignItems: "center", background: "#FAFBFD", minHeight: 32 }}
              onClick={() => setPhase(isOpen ? null : s.group)}>
              <Text size="sm" pl={30} lineClamp={1}>{isOpen ? "▾" : "▸"} {s.group}</Text>
              <Dates base={s.base} fc={s.forecast} />
              <Text size="xs" ta="center" c="dimmed">{ts.filter((t) => t.done).length}/{ts.length}</Text>
              <Group gap={4} wrap="nowrap"><span style={{ width: 112, flexShrink: 0 }} /><DelayBadge days={s.delay} /></Group>
            </div>
            {isOpen && ts.map((t) => (
              <div key={t.id} style={{ display: "grid", gridTemplateColumns: GRID, alignItems: "center" }}>
                <div style={{ paddingLeft: 52 }}>
                  <Text size="xs" fw={t.milestone ? 600 : 400} lineClamp={2} title={t.name}>{t.milestone_code && `${t.milestone_code} · `}{t.name}</Text>
                </div>
                <Group gap="md" wrap="nowrap" py={4}>
                  <Dates base={[t.base_start, t.base_finish]} fact={t.done}
                    fc={[t.actual_start ?? t.forecast_start, t.actual_finish ?? t.forecast_finish]} />
                  <LastComment t={t} onOpen={() => setDrawer(t)} />
                </Group>
                <span />
                <Group gap={4} wrap="nowrap">
                  <span style={{ width: 112, flexShrink: 0 }}>
                    {!t.done && <Badge size="sm" variant="light" fullWidth color={TASK_STATE[t.state].color}>{TASK_STATE[t.state].label}</Badge>}
                  </span>
                  <DelayBadge days={t.delay_days} done={t.done} />
                </Group>
              </div>
            ))}
          </Fragment>
        );
      })}
      <TaskDrawer task={drawer} onClose={() => setDrawer(null)} onChanged={load} canEdit={false} />
    </>
  );
}

/** Дорожная карта портфеля: проект → фазы → задачи, с фильтром по городу и видом план/прогноз. */
export function PortfolioRoadmap({ rows, city, onCity, mode, onMode, onOpen }: {
  rows: DashProject[]; city: string; onCity: (c: string) => void; mode: GanttMode; onMode: (m: GanttMode) => void; onOpen: (id: number) => void;
}) {
  const cities = [...new Set(rows.map((p) => p.city))].sort();
  const shown = rows.filter((p) => city === "all" || p.city === city);
  const scale = useScale(shown);
  const legend = (color: string, text: string, opacity = 1, round = false) => (
    <Group gap={6} wrap="nowrap">
      <span style={{ width: round ? 10 : 22, height: round ? 10 : 8, borderRadius: 8, background: color, opacity, display: "inline-block" }} />
      <Text size="xs" c="dimmed">{text}</Text>
    </Group>
  );
  return (
    <Card>
      <Group justify="space-between" mb="xs" wrap="wrap">
        <Title order={4}>Дорожная карта: перспективные проекты</Title>
        <SegmentedControl size="xs" value={mode} onChange={(v) => onMode(v as GanttMode)}
          data={[{ value: "both", label: "План и прогноз" }, { value: "plan", label: "Только план (ГПП)" }, { value: "fc", label: "Только прогноз" }]} />
      </Group>
      <Tabs value={city} onChange={(v) => onCity(v ?? "all")} mb="xs">
        <Tabs.List>
          <Tabs.Tab value="all">Все города</Tabs.Tab>
          {cities.map((c) => <Tabs.Tab key={c} value={c}>{c}</Tabs.Tab>)}
        </Tabs.List>
      </Tabs>
      <Group gap="md" mb="sm" wrap="wrap">
        {mode !== "fc" && legend("#27348B", "план", 0.3)}
        {mode !== "plan" && legend("#27348B", "прогноз")}
        {legend(ORANGE, "СМР")}
        {legend(SALES, "старт продаж", 1, true)}
        {legend("#1E1E4F", "ввод", 1, true)}
      </Group>
      <div style={{ overflowX: "auto" }}>
        <div style={{ minWidth: 1240 }}>
          <div style={{ display: "grid", gridTemplateColumns: GRID, alignItems: "end", paddingBottom: 4 }}>
            <Text size="xs" c="dimmed" fw={600} px="xs">Проект</Text>
            <div style={{ position: "relative", height: 16 }}>
              {scale.years.map((y) => <Text key={y} size="xs" c="dimmed" style={{ position: "absolute", left: `calc(${scale.pct(`${y}-01-01`)}% + 4px)` }}>{y}</Text>)}
            </div>
            <Text size="xs" c="dimmed" fw={600} ta="center">Задач</Text>
            <Text size="xs" c="dimmed" fw={600}>Статус</Text>
          </div>
          {shown.map((p) => <ProjectBlock key={p.id} p={p} mode={mode} scale={scale} onOpen={() => onOpen(p.id)} />)}
          {!shown.length && <Text c="dimmed" size="sm" p="md">Нет проектов по фильтру.</Text>}
        </div>
      </div>
    </Card>
  );
}
