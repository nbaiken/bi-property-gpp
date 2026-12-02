import { Fragment, useEffect, useMemo, useState } from "react";
import {
  Anchor,
  Badge,
  Button,
  Card,
  Group,
  Loader,
  Popover,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Textarea,
  Title,
} from "@mantine/core";
import { modals } from "@mantine/modals";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth/AuthContext";
import { Gantt, GanttLegend, type GanttMode, type GanttRow } from "../components/Gantt";
import { DelayBadge, HealthBadge, notifyError, HScroll } from "../components/common";
import { LastComment } from "../components/TaskTable";
import { fmtDate, signed } from "../lib";
import type { Health, ProjectRow, Roadmap, Task, WorkloadRow } from "../types";
import { brand } from "../theme";

type DashProject = ProjectRow & Roadmap;

const BADGE: Record<Health, { bg: string; color: string }> = {
  ok: { bg: "#E7F6EE", color: "#2FA36B" },
  late: { bg: "#FFF5E1", color: "#B07400" },
  over: { bg: "#FDECEC", color: "#E5484D" },
  paused: { bg: "#F1F3F5", color: "#6B7280" },
  draft: { bg: "#EEF0FA", color: brand.indigo },
};

const LEGEND_STATUSES = [
  { text: "в графике", ...BADGE.ok },
  { text: "отставание +N дн", ...BADGE.late },
  { text: "ГПП +N дн — прогноз позже срока ГПП", ...BADGE.over },
  { text: "приостановлен", ...BADGE.paused },
];

function badgeText(p: DashProject) {
  if (p.health === "over") return `ГПП +${p.gpp_over_days} дн`;
  if (p.health === "late") return `отставание +${p.max_delay} дн`;
  return p.health_label.toLowerCase();
}

function toRow(p: DashProject): GanttRow {
  return {
    id: p.id,
    label: p.name,
    muted: p.status === "paused",
    segments: p.segments.map((s) => ({ color: s.color, label: s.group, base: s.base, forecast: s.forecast })),
    marks: p.milestones.filter((m) => ["КТ7", "КТ9"].includes(m.code)).map((m) => ({ label: `${m.code} ${m.name}`, base: m.base, forecast: m.forecast, done: m.done })),
    badge: { text: badgeText(p), ...BADGE[p.health] },
  };
}

function Kpi({ label, value, note, color }: { label: string; value: React.ReactNode; note?: string; color?: string }) {
  return (
    <Card padding="md">
      <Text size="xs" c="dimmed" fw={600} tt="uppercase">{label}</Text>
      <Text fz={28} fw={700} c={color} lh={1.2} mt={4}>{value}</Text>
      {note && <Text size="xs" c="dimmed">{note}</Text>}
    </Card>
  );
}

/** Ячейка комментария: последний комментарий + по клику поле для нового прямо на месте. */
function CommentCell({ t, onSaved }: { t: Task; onSaved: () => void }) {
  const [opened, setOpened] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await api.post(`/projects/${t.project}/comments/`, { task: t.id, text });
      setText("");
      setOpened(false);
      onSaved();
    } catch (e) {
      notifyError(e, "Не удалось отправить");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Popover opened={opened} onChange={setOpened} position="left" width={340} withArrow shadow="md" trapFocus>
      <Popover.Target>
        <div className="clickable comment-cell" onClick={() => setOpened((o) => !o)} title="Добавить комментарий">
          {t.last_comment ? <LastComment t={t} /> : <Text size="xs" c="indigo">+ добавить</Text>}
        </div>
      </Popover.Target>
      <Popover.Dropdown>
        <Text size="xs" c="dimmed" mb={4} lineClamp={1}>{t.name}</Text>
        <Textarea autosize minRows={3} placeholder="Что мешает, какое решение нужно, кто отвечает и к какому сроку"
          value={text} onChange={(e) => setText(e.currentTarget.value)} data-autofocus
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && text.trim()) send(); }} />
        <Group justify="space-between" mt="xs">
          <Text size="xs" c="dimmed">Ctrl+Enter — отправить</Text>
          <Button size="xs" disabled={!text.trim()} loading={busy} onClick={send}>Отправить</Button>
        </Group>
      </Popover.Dropdown>
    </Popover>
  );
}

/** Раскрывающаяся строка: проект → фазы → задачи. */
function DrillRow({ p, onOpen }: { p: DashProject; onOpen: () => void }) {
  const [open, setOpen] = useState(false);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [openPhase, setOpenPhase] = useState<string | null>(null);
  const loadTasks = () => api.get<Task[]>(`/dashboard/projects/${p.id}/tasks/`).then(setTasks).catch(notifyError);
  const toggle = () => {
    setOpen(!open);
    if (!tasks) loadTasks();
  };
  return (
    <>
      <Table.Tr className="clickable" onClick={toggle}>
        <Table.Td fw={600}>{open ? "▾" : "▸"} {p.name}</Table.Td>
        <Table.Td><Badge variant="light" size="sm">{p.type}</Badge></Table.Td>
        <Table.Td>{p.city}</Table.Td>
        <Table.Td><HealthBadge health={p.health} /></Table.Td>
        <Table.Td>{p.key_milestone ?? "—"}</Table.Td>
        <Table.Td>{fmtDate(p.gpp_deadline)}</Table.Td>
        <Table.Td c={p.gpp_over_days && p.gpp_over_days > 0 ? "red" : undefined}>{fmtDate(p.key_forecast)}</Table.Td>
        <Table.Td>{p.tasks_done}/{p.tasks_total}</Table.Td>
        <Table.Td c={p.overdue ? "red" : "dimmed"}>{p.overdue}</Table.Td>
        <Table.Td><Anchor size="sm" onClick={(e) => { e.stopPropagation(); onOpen(); }}>Карточка →</Anchor></Table.Td>
      </Table.Tr>
      {open && (
        <Table.Tr>
          <Table.Td colSpan={10} p="xs" bg="gray.0">
            {!tasks ? <Loader size="xs" /> : (
              <HScroll minWidth={1100}>
                {/* вложенная таблица задач проекта: фазы → задачи, как в ГПР */}
                <Table fz="sm" verticalSpacing={6} withTableBorder bg="white" className="drill">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th w={70}>Код</Table.Th><Table.Th>Задача</Table.Th><Table.Th w={110}>Отставание</Table.Th>
                      <Table.Th w={110}>План, финиш</Table.Th><Table.Th w={120}>Прогноз, финиш</Table.Th>
                      <Table.Th w={170}>Ответственный</Table.Th><Table.Th w={150}>Исполнитель</Table.Th><Table.Th w={240}>Комментарий</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {p.segments.map((s) => {
                      const inGroup = tasks.filter((t) => t.phase_group === s.group);
                      if (!inGroup.length) return null;
                      const late = inGroup.filter((t) => !t.done && t.delay_days > 0).length;
                      const isOpen = openPhase === s.group;
                      return (
                        <Fragment key={s.group}>
                          <Table.Tr className="row-phase" onClick={() => setOpenPhase(isOpen ? null : s.group)}>
                            <Table.Td colSpan={8}>
                              {isOpen ? "▾" : "▸"} {s.group}
                              <Text span c="dimmed" fw={400} ml="sm" size="xs">задач {inGroup.length} · выполнено {inGroup.filter((t) => t.done).length}</Text>
                              {late > 0 && <Text span c="red" fw={600} ml="sm" size="xs">с отставанием {late}</Text>}
                              <Text span c="dimmed" fw={400} ml="sm" size="xs">· {fmtDate(s.forecast[0])} – {fmtDate(s.forecast[1])}</Text>
                            </Table.Td>
                          </Table.Tr>
                          {isOpen && inGroup.map((t) => (
                            <Table.Tr key={t.id} className={t.done ? "row-done" : t.overdue_days ? "row-overdue" : undefined}>
                              <Table.Td c="dimmed">{t.code}</Table.Td>
                              <Table.Td fw={t.milestone ? 700 : 400} style={{ whiteSpace: "normal" }}>
                                {t.milestone_code && <Badge size="xs" mr={6} color="royal">{t.milestone_code}</Badge>}{t.name}
                              </Table.Td>
                              <Table.Td><DelayBadge days={t.delay_days} done={t.done} /></Table.Td>
                              <Table.Td>{fmtDate(t.base_finish)}</Table.Td>
                              <Table.Td c={t.overdue_days ? "red" : undefined}>{fmtDate(t.actual_finish ?? t.forecast_finish)}</Table.Td>
                              <Table.Td style={{ whiteSpace: "normal" }}>{t.function_name ?? "—"}</Table.Td>
                              <Table.Td style={{ whiteSpace: "normal" }}>{t.assignee_name ?? "—"}</Table.Td>
                              <Table.Td><CommentCell t={t} onSaved={loadTasks} /></Table.Td>
                            </Table.Tr>
                          ))}
                        </Fragment>
                      );
                    })}
                  </Table.Tbody>
                </Table>
              </HScroll>
            )}
          </Table.Td>
        </Table.Tr>
      )}
    </>
  );
}

function PersonTasks({ id }: { id: number }) {
  const [ts, setTs] = useState<Task[] | null>(null);
  useEffect(() => { api.get<Task[]>(`/people/${id}/tasks/`).then(setTs).catch(notifyError); }, [id]);
  if (!ts) return <Loader size="sm" />;
  return (
    <Table fz="sm">
      <Table.Tbody>
        {ts.map((t) => (
          <Table.Tr key={t.id}>
            <Table.Td>{t.project_name}</Table.Td>
            <Table.Td style={{ whiteSpace: "normal" }}>{t.name}</Table.Td>
            <Table.Td>{fmtDate(t.forecast_finish)}</Table.Td>
            <Table.Td><DelayBadge days={t.delay_days} /></Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<{ projects: DashProject[]; workload: WorkloadRow[] } | null>(null);
  const [dir, setDir] = useState<string | null>(user?.role === "region_director" && user.directorate ? String(user.directorate) : null);
  const [city, setCity] = useState<string | null>(null);
  const [type, setType] = useState<string | null>(null);
  const [owner, setOwner] = useState<string | null>(null);
  const [stage, setStage] = useState<string>("all");
  const [mode, setMode] = useState<GanttMode>("both");

  useEffect(() => {
    api.get<{ projects: DashProject[]; workload: WorkloadRow[] }>("/dashboard/").then(setData).catch(notifyError);
  }, []);

  const rows = useMemo(() => (data?.projects ?? []).filter((p) =>
    (!dir || String(p.directorate_id) === dir) && (!city || p.city === city) && (!type || p.type === type) &&
    (!owner || String(p.owner_id) === owner) && (stage === "all" || p.stage === stage)), [data, dir, city, type, owner, stage]);

  if (!data) return <Loader />;
  const uniq = <T,>(xs: T[]) => [...new Set(xs)];
  const all = data.projects;
  const area = (ps: DashProject[]) => (ps.reduce((s, p) => s + Number(p.area_m2 || 0), 0) / 1000).toFixed(1).replace(".", ",");
  const byType = (t: string) => rows.filter((p) => p.type === t);
  const construction = rows.filter((p) => p.stage === "construction").sort((a, b) => (a.key_base ?? "").localeCompare(b.key_base ?? ""));
  const prospect = rows.filter((p) => p.stage === "prospect").sort((a, b) => (a.key_base ?? "").localeCompare(b.key_base ?? ""));
  const open = (id: number | string) => navigate(`/projects/${id}`);

  return (
    <Stack>
      <Card p="xl" style={{ background: `linear-gradient(110deg, ${brand.navy} 0%, ${brand.indigo} 60%, ${brand.violet} 100%)`, color: "#fff", border: 0 }}>
        <Text size="xs" fw={600} tt="uppercase" opacity={0.8}>Daily Management</Text>
        <Title order={1} c="white">Портфель BI Property</Title>
        <Text opacity={0.85}>Проектов: {rows.length} из {all.length} · данные на {fmtDate(new Date().toISOString())}</Text>
      </Card>

      <Group gap="sm" wrap="wrap">
        <Select placeholder="Все управления" clearable data={uniq(all.map((p) => `${p.directorate_id}|${p.directorate}`)).map((s) => ({ value: s.split("|")[0], label: s.split("|")[1] }))} value={dir} onChange={setDir} w={180} />
        <Select placeholder="Все города" clearable data={uniq(all.map((p) => p.city))} value={city} onChange={setCity} w={160} />
        <Select placeholder="Все типы" clearable data={uniq(all.map((p) => p.type))} value={type} onChange={setType} w={150} />
        <Select placeholder="Все владельцы" clearable data={uniq(all.map((p) => `${p.owner_id}|${p.owner}`)).map((s) => ({ value: s.split("|")[0], label: s.split("|")[1] }))} value={owner} onChange={setOwner} w={240} />
        <SegmentedControl value={stage} onChange={setStage} data={[{ value: "all", label: "Все" }, { value: "prospect", label: "Перспективные" }, { value: "construction", label: "Строительство" }]} />
      </Group>

      <SimpleGrid cols={{ base: 2, sm: 3, lg: 6 }}>
        <Kpi label="Проектов" value={rows.length} note={`${area(rows)} тыс. м²`} />
        <Kpi label="Продажа" value={byType("Продажа").length} note={`${area(byType("Продажа"))} тыс. м²`} />
        <Kpi label="Asset" value={byType("Asset").length} note={`${area(byType("Asset"))} тыс. м²`} />
        <Kpi label="CI" value={byType("CI").length} note={`${area(byType("CI"))} тыс. м²`} />
        <Kpi label="В графике" value={rows.filter((p) => p.health === "ok").length} color="teal" />
        <Kpi label="Отстают" value={rows.filter((p) => p.health === "late" || p.health === "over").length} color="red"
          note={`за срок ГПП: ${rows.filter((p) => p.health === "over").length}`} />
      </SimpleGrid>

      <Group justify="flex-end">
        <SegmentedControl size="xs" value={mode} onChange={(v) => setMode(v as GanttMode)}
          data={[{ value: "both", label: "План и прогноз" }, { value: "plan", label: "Только план (ГПП)" }, { value: "fc", label: "Только прогноз" }]} />
      </Group>
      {construction.length > 0 && (
        <Card>
          <Title order={4} mb="xs">Дорожная карта: проекты в стадии СМР</Title>
          <GanttLegend groups={construction.flatMap((p) => p.segments)} mode={mode} marksLabel="Старт продаж (КТ7) / ввод (КТ9)" statuses={LEGEND_STATUSES} />
          <Gantt rows={construction.map(toRow)} mode={mode} onRowClick={open} />
        </Card>
      )}
      {prospect.length > 0 && (
        <Card>
          <Title order={4} mb="xs">Дорожная карта: перспективные проекты</Title>
          <GanttLegend groups={prospect.flatMap((p) => p.segments)} mode={mode} marksLabel="Старт продаж (КТ7) / ввод (КТ9)" statuses={LEGEND_STATUSES} />
          <Gantt rows={prospect.map(toRow)} mode={mode} onRowClick={open} />
        </Card>
      )}

      <Card>
        <Title order={4}>Портфель по уровням</Title>
        <Text size="sm" c="dimmed" mb="sm">Нажмите на проект, чтобы раскрыть группы фаз, затем фазу — чтобы увидеть задачи.</Text>
        <HScroll minWidth={1000} tall>
          <Table stickyHeader fz="sm" highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Проект</Table.Th><Table.Th>Тип</Table.Th><Table.Th>Город</Table.Th><Table.Th>Статус</Table.Th>
                <Table.Th>Ключевая веха</Table.Th><Table.Th>Срок ГПП</Table.Th><Table.Th>Прогноз вехи</Table.Th>
                <Table.Th>Задач</Table.Th><Table.Th>Просрочено</Table.Th><Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {[...rows].sort((a, b) => (b.gpp_over_days ?? -1e9) - (a.gpp_over_days ?? -1e9) || b.max_delay - a.max_delay)
                .map((p) => <DrillRow key={p.id} p={p} onOpen={() => open(p.id)} />)}
            </Table.Tbody>
          </Table>
        </HScroll>
      </Card>

      <Card>
        <Title order={4}>Загрузка исполнителей</Title>
        <Text size="sm" c="dimmed" mb="sm">Открытые задачи по людям во всех проектах. Нажмите на строку — список задач.</Text>
        <Table fz="sm" highlightOnHover>
          <Table.Thead>
            <Table.Tr><Table.Th>Исполнитель</Table.Th><Table.Th>Функция</Table.Th><Table.Th>В работе</Table.Th><Table.Th>Просрочено</Table.Th><Table.Th>Ближайшие 2 нед.</Table.Th><Table.Th>Проектов</Table.Th></Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {data.workload.map((w) => (
              <Table.Tr key={w.user_id} className="clickable" onClick={() => modals.open({ title: w.name, size: "xl", children: <PersonTasks id={w.user_id} /> })}>
                <Table.Td fw={600}>{w.name}</Table.Td>
                <Table.Td c="dimmed">{w.function || "—"}</Table.Td>
                <Table.Td>{w.open}</Table.Td>
                <Table.Td c={w.overdue ? "red" : undefined} fw={w.overdue ? 700 : 400}>{w.overdue}</Table.Td>
                <Table.Td>{w.soon}</Table.Td>
                <Table.Td>{w.projects}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Card>
      <Text size="xs" c="dimmed" ta="right">Отставание считается от утверждённого плана: {signed(1)} дн = на день позже плана.</Text>
    </Stack>
  );
}
