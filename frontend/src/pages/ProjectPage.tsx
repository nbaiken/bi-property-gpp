import { signedDays } from "../components/TaskDialogs";
import { useCallback, useEffect, useState } from "react";
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Card,
  FileButton,
  Flex,
  Grid,
  Group,
  Loader,
  Menu,
  MultiSelect,
  NavLink,
  Select,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Textarea,
  Timeline,
  Title,
} from "@mantine/core";
import { DateInput } from "@mantine/dates";
import { modals } from "@mantine/modals";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth/AuthContext";
import { Gantt, GanttLegend, type GanttMode } from "../components/Gantt";
import { HealthBadge, notifyError, notifyOk, PersonSelect, usePeople } from "../components/common";
import { TaskTable } from "../components/TaskTable";
import { TaskGantt } from "../components/TaskGantt";
import { fmtDate, fmtDateTime, iso, STAGE, STATUS } from "../lib";
import type { Change, ProjectDetail } from "../types";
import { Overview } from "../components/project/Overview";
import { ECONOMY, Stub } from "../components/project/Stub";
import { FinModel, useFemSrc } from "../components/project/FinModel";
import { FemSection } from "../components/project/FemSections";

const SECTIONS = [
  { group: "Проект", items: [{ key: "overview", label: "Обзор" }, { key: "gpr", label: "ГПР" }, { key: "gantt", label: "График и КТ" }] },
  { group: "Экономика", items: ECONOMY.map((e) => ({ key: e.key as string, label: e.title as string })) },
  { group: "Прочее", items: [{ key: "files", label: "Документы" }, { key: "comments", label: "Комментарии" }, { key: "history", label: "История" }] },
];
const SECTION_KEYS = new Set(SECTIONS.flatMap((g) => g.items.map((i) => i.key)));

interface Attachment { id: number; name: string; size: number; uploaded_by_name: string | null; created_at: string }
interface CommentT { id: number; task: number | null; task_name: string | null; text: string; author_name: string | null; created_at: string }

function Kv({ k, v, c }: { k: string; v: React.ReactNode; c?: string }) {
  return (
    <div>
      <Text size="xs" c="dimmed">{k}</Text>
      <Text size="sm" fw={600} c={c}>{v ?? "—"}</Text>
    </div>
  );
}

export function Passport({ p, reload }: { p: ProjectDetail; reload: () => void }) {
  const [edit, setEdit] = useState(false);
  const [vals, setVals] = useState<Record<string, string>>(p.passport);
  const [plan, setPlan] = useState(p.action_plan);
  const [gpp, setGpp] = useState<string | null>(p.gpp_deadline);
  const [managers, setManagers] = useState<string[]>(p.managers.map((m) => String(m.id)));
  const [owner, setOwner] = useState<number | null>(p.owner_id);
  const people = usePeople();
  const save = async () => {
    try {
      const body: Record<string, unknown> = { passport: vals, action_plan: plan, managers: managers.map(Number) };
      if (gpp !== p.gpp_deadline) body.gpp_deadline = iso(gpp);
      if (owner !== p.owner_id) body.owner = owner;
      await api.patch(`/projects/${p.id}/`, body);
      notifyOk("Карточка сохранена");
      setEdit(false);
      reload();
    } catch (e) {
      notifyError(e);
    }
  };
  const blocks = [...new Set(p.passport_fields.map((f) => f.block))];
  return (
    <Card>
      <Group justify="space-between" mb="sm">
        <Text size="xs" fw={700} tt="uppercase" c="dimmed">Паспорт проекта</Text>
        {p.can.edit && (edit
          ? <Group gap="xs"><Button size="xs" variant="default" onClick={() => setEdit(false)}>Отмена</Button><Button size="xs" onClick={save}>Сохранить</Button></Group>
          : <Button size="xs" variant="light" onClick={() => setEdit(true)}>Редактировать</Button>)}
      </Group>
      <SimpleGrid cols={{ base: 1, sm: 3 }} mb="md">
        <Kv k="Город · управление" v={`${p.city} · ${p.directorate}`} />
        <Kv k="Старт проекта" v={fmtDate(p.start_date)} />
        {edit && p.can.manage
          ? <DateInput size="xs" label="Срок ГПП" valueFormat="DD.MM.YYYY" clearable value={gpp} onChange={setGpp} />
          : <Kv k="Срок ГПП" v={fmtDate(p.gpp_deadline)} />}
        <Kv k={`Ключевая веха (${p.key_milestone ?? "—"})`} v={`${fmtDate(p.key_base)} → ${fmtDate(p.key_forecast)}`}
          c={p.gpp_over_days && p.gpp_over_days > 0 ? "red" : undefined} />
        {edit && p.can.manage
          ? <PersonSelect size="xs" label="Владелец" owners value={owner} onChange={setOwner} />
          : <Kv k="Владелец" v={p.owner} />}
        {edit
          ? <MultiSelect size="xs" label="Менеджеры" searchable data={people.map((x) => ({ value: String(x.id), label: x.name }))} value={managers} onChange={setManagers} />
          : <Kv k="Менеджеры" v={p.managers.map((m) => m.name).join(", ") || "—"} />}
      </SimpleGrid>
      {blocks.map((b) => (
        <div key={b}>
          <Text size="xs" fw={700} tt="uppercase" c="dimmed" mt="sm" mb={4}>{b}</Text>
          <SimpleGrid cols={{ base: 1, sm: 3 }}>
            {p.passport_fields.filter((f) => f.block === b).map((f) => edit
              ? <TextInput key={f.id} size="xs" label={f.label} required={f.required} value={vals[f.id] ?? ""}
                  onChange={(e) => setVals({ ...vals, [f.id]: e.currentTarget.value })} />
              : <Kv key={f.id} k={f.label} v={p.passport[f.id] || "—"} />)}
          </SimpleGrid>
        </div>
      ))}
      <Text size="xs" fw={700} tt="uppercase" c="dimmed" mt="md" mb={4}>Action Plan</Text>
      {edit ? <Textarea autosize minRows={3} value={plan} onChange={(e) => setPlan(e.currentTarget.value)} />
        : <Text size="sm" style={{ whiteSpace: "pre-line" }}>{p.action_plan || "—"}</Text>}
    </Card>
  );
}

function Files({ p }: { p: ProjectDetail }) {
  const [files, setFiles] = useState<Attachment[] | null>(null);
  const load = useCallback(() => api.get<Attachment[]>(`/projects/${p.id}/files/`).then(setFiles).catch(notifyError), [p.id]);
  useEffect(() => { load(); }, [load]);
  return (
    <Card>
      <Group justify="space-between" mb="sm">
        <Title order={5}>Документы</Title>
        <FileButton onChange={async (f) => {
          if (!f) return;
          try { setFiles(await api.upload<Attachment[]>(`/projects/${p.id}/files/`, f)); notifyOk("Файл загружен"); } catch (e) { notifyError(e); }
        }}>
          {(props) => <Button {...props} size="xs">Загрузить файл</Button>}
        </FileButton>
      </Group>
      {!files ? <Loader size="sm" /> : files.length === 0 ? <Text c="dimmed" size="sm">Файлов пока нет.</Text> : (
        <Table>
          <Table.Tbody>
            {files.map((f) => (
              <Table.Tr key={f.id}>
                <Table.Td><Text className="clickable" c="indigo" onClick={() => api.download(`/attachments/${f.id}/download/`, f.name).catch(notifyError)}>{f.name}</Text></Table.Td>
                <Table.Td c="dimmed">{(f.size / 1024 / 1024).toFixed(2)} МБ</Table.Td>
                <Table.Td c="dimmed">{f.uploaded_by_name}</Table.Td>
                <Table.Td c="dimmed">{fmtDateTime(f.created_at)}</Table.Td>
                <Table.Td>
                  <ActionIcon variant="subtle" color="red" aria-label="Удалить" onClick={() => modals.openConfirmModal({
                    title: `Удалить файл «${f.name}»?`, onConfirm: async () => { try { await api.del(`/attachments/${f.id}/`); load(); } catch (e) { notifyError(e); } },
                  })}>✕</ActionIcon>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
    </Card>
  );
}

function Comments({ p }: { p: ProjectDetail }) {
  const [items, setItems] = useState<CommentT[]>([]);
  const [text, setText] = useState("");
  useEffect(() => { api.get<CommentT[]>(`/projects/${p.id}/comments/`).then(setItems).catch(notifyError); }, [p.id]);
  return (
    <Card>
      <Title order={5} mb="sm">Комментарии</Title>
      <Group align="flex-end" mb="md">
        <Textarea style={{ flex: 1 }} autosize minRows={2} placeholder="Что мешает, какое решение нужно, кто отвечает и к какому сроку"
          value={text} onChange={(e) => setText(e.currentTarget.value)} />
        <Button disabled={!text.trim()} onClick={async () => {
          try { setItems(await api.post<CommentT[]>(`/projects/${p.id}/comments/`, { text })); setText(""); } catch (e) { notifyError(e); }
        }}>Отправить</Button>
      </Group>
      <Stack gap="sm">
        {items.map((c) => (
          <div key={c.id}>
            <Text size="xs" c="dimmed">{c.author_name ?? "Из исходного дашборда"} · {fmtDateTime(c.created_at)}{c.task_name ? ` · ${c.task_name}` : ""}</Text>
            <Text size="sm" style={{ whiteSpace: "pre-line" }}>{c.text}</Text>
          </div>
        ))}
        {!items.length && <Text c="dimmed" size="sm">Комментариев пока нет.</Text>}
      </Stack>
    </Card>
  );
}

function History({ p }: { p: ProjectDetail }) {
  const [h, setH] = useState<{ changes: Change[]; baselines: { id: number; number: number; reason: string; created_by_name: string; created_at: string }[] } | null>(null);
  useEffect(() => { api.get<typeof h>(`/projects/${p.id}/history/`).then(setH).catch(notifyError); }, [p.id]);
  if (!h) return <Loader size="sm" />;
  return (
    <Grid>
      <Grid.Col span={{ base: 12, md: 8 }}>
        <Card>
          <Title order={5} mb="sm">История изменений</Title>
          <Timeline bulletSize={10} lineWidth={2}>
            {h.changes.map((c) => (
              <Timeline.Item key={c.id} title={<Text size="sm" fw={600}>{c.action}{c.task_name ? ` · ${c.task_name}` : ""}</Text>}>
                {c.details && <Text size="sm">{c.details}</Text>}
                {c.reason && <Text size="sm" c="orange">Причина: {c.reason}</Text>}
                <Text size="xs" c="dimmed">{c.user_name ?? "система"} · {fmtDateTime(c.created_at)}</Text>
              </Timeline.Item>
            ))}
          </Timeline>
        </Card>
      </Grid.Col>
      <Grid.Col span={{ base: 12, md: 4 }}>
        <Card>
          <Title order={5} mb="sm">Версии плана</Title>
          {h.baselines.map((b) => (
            <div key={b.id} style={{ marginBottom: 10 }}>
              <Text size="sm" fw={600}>Версия {b.number}</Text>
              <Text size="sm">{b.reason}</Text>
              <Text size="xs" c="dimmed">{b.created_by_name ?? "импорт"} · {fmtDateTime(b.created_at)}</Text>
            </div>
          ))}
          {!h.baselines.length && <Text size="sm" c="dimmed">План ещё не утверждён.</Text>}
        </Card>
      </Grid.Col>
    </Grid>
  );
}

export default function ProjectPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [p, setP] = useState<ProjectDetail | null>(null);
  const [mode, setMode] = useState<GanttMode>("both");
  // раздел живёт в адресе (?s=gpr) — «Назад» и ссылка на проект возвращают в тот же раздел
  const [q, setQ] = useSearchParams();
  const section = SECTION_KEYS.has(q.get("s") ?? "") ? q.get("s")! : "overview";
  const go = (s: string) => setQ((prev) => {
    const n = new URLSearchParams(prev);
    if (s === "overview") n.delete("s"); else n.set("s", s);
    return n;
  });
  const [view, setView] = useState<"phases" | "tasks">("phases");
  const load = useCallback(() => api.get<ProjectDetail>(`/projects/${id}/`).then(setP).catch(notifyError), [id]);
  useEffect(() => { load(); }, [load]);
  const femSrc = useFemSrc(p?.name);
  if (!p || !user) return <Loader />;

  const act = async (path: string, body: object = {}, ok = "Готово") => {
    try { setP(await api.post<ProjectDetail>(`/projects/${p.id}/${path}/`, body)); notifyOk(ok); } catch (e) { notifyError(e); }
  };
  const lifecycle = (action: string, label: string) => modals.openConfirmModal({
    title: `${label}?`, children: <Text size="sm">Проект «{p.name}»</Text>,
    onConfirm: () => act("lifecycle", { action }, label),
  });

  // строки Gantt: группы фаз
  const groups = p.roadmap.segments.map((s, i) => ({
    id: i, label: s.group, segments: [{ color: s.color, label: s.group, base: s.base, forecast: s.forecast }],
    marks: p.roadmap.milestones.filter((m) => p.tasks.some((t) => t.milestone_code === m.code &&
      p.phases.find((ph) => ph.id === t.phase)?.group === s.group))
      .map((m) => ({ label: `${m.code} ${m.name}`, base: m.base, forecast: m.forecast, done: m.done })),
  }));

  return (
    <Stack>
      <Group justify="space-between" align="flex-start">
        <div>
          <Group gap="xs" mb={4}>
            <Badge variant="light">{p.type}</Badge>
            <Badge variant="outline" color="gray">{STATUS[p.status]}</Badge>
            <Badge variant="outline" color="royal">{STAGE[p.stage]}{p.stage_manual ? " (вручную)" : ""}</Badge>
            <HealthBadge health={p.health} />
            {p.imported && <Badge variant="light" color="gray">импорт из дашборда</Badge>}
          </Group>
          <Title order={2}>{p.name}</Title>
          <Text c="dimmed" size="sm">
            {p.city} · владелец {p.owner} · выполнено {p.tasks_done} из {p.tasks_total}
            {p.delay !== 0 && <Text span c={p.delay > 0 ? "red" : "teal"}> · {p.delay > 0 ? "отставание" : "опережение"} {signedDays(p.delay)}</Text>}
          </Text>
        </div>
        <Group gap="xs">
          {p.can.approve && <Button onClick={() => modals.openConfirmModal({
            title: "Утвердить график?",
            children: <Text size="sm">План зафиксируется. Дальше менеджеры меняют только прогноз и факт, план — владелец или директор с причиной.</Text>,
            onConfirm: () => act("approve", {}, "График утверждён"),
          })}>Утвердить график</Button>}
          {(p.can.work || p.can.lifecycle || p.can.archive) && (
            <Menu position="bottom-end">
              <Menu.Target><Button variant="default">Действия</Button></Menu.Target>
              <Menu.Dropdown>
                {p.status === "draft" && p.can.work && <Menu.Item onClick={() => modals.open({
                  title: "Пересчитать план от даты старта", children: <RecalcForm start={p.start_date} onSave={(d) => act("recalc", { start_date: d }, "План пересчитан")} />,
                })}>Пересчитать от даты старта…</Menu.Item>}
                {p.can.work && <Menu.Item onClick={() => act("stage", { stage: p.stage === "prospect" ? "construction" : "prospect" }, "Стадия изменена")}>
                  Стадия → {p.stage === "prospect" ? "Строительство" : "Перспективный"}</Menu.Item>}
                {p.can.lifecycle && p.status === "active" && <Menu.Item onClick={() => lifecycle("pause", "Приостановить проект")}>Приостановить</Menu.Item>}
                {p.can.lifecycle && p.status === "paused" && <Menu.Item onClick={() => lifecycle("resume", "Возобновить проект")}>Возобновить</Menu.Item>}
                {p.can.lifecycle && ["active", "paused"].includes(p.status) && <Menu.Item onClick={() => lifecycle("complete", "Завершить проект")}>Завершить</Menu.Item>}
                {p.can.archive && p.status !== "archived" && <Menu.Item onClick={() => lifecycle("archive", "Отправить в архив")}>В архив</Menu.Item>}
                {p.can.archive && p.status === "archived" && <Menu.Item onClick={() => lifecycle("unarchive", "Вернуть из архива")}>Из архива</Menu.Item>}
                {p.status === "draft" && p.can.work && <Menu.Item color="red" onClick={() => modals.openConfirmModal({
                  title: "Удалить черновик?", onConfirm: async () => { try { await api.del(`/projects/${p.id}/`); navigate("/workspace"); } catch (e) { notifyError(e); } },
                })}>Удалить черновик</Menu.Item>}
              </Menu.Dropdown>
            </Menu>
          )}
        </Group>
      </Group>

      {p.status === "draft" && (
        <Alert color="indigo" title="Черновик графика">
          Плановые сроки можно свободно менять (меню «⋯» у задачи → «Изменить план»). После утверждения план фиксируется.
        </Alert>
      )}

      <Flex gap="lg" align={{ base: "stretch", md: "flex-start" }} direction={{ base: "column", md: "row" }}>
        <div>
          <Select hiddenFrom="md" value={section} onChange={(v) => v && go(v)} allowDeselect={false}
            data={SECTIONS.map((g) => ({ group: g.group, items: g.items.map((i) => ({ value: i.key, label: i.label })) }))} />
          <Card visibleFrom="md" w={220} p="xs" style={{ position: "sticky", top: 76 }}>
            {SECTIONS.map((g) => (
              <div key={g.group}>
                <Text size="xs" fw={700} tt="uppercase" c="dimmed" px="sm" mt={g.group === SECTIONS[0].group ? 4 : "sm"} mb={4}>{g.group}</Text>
                {g.items.map((i) => (
                  <NavLink key={i.key} label={i.label} active={section === i.key} onClick={() => go(i.key)} style={{ borderRadius: 10 }}
                    fw={section === i.key ? 700 : 500} rightSection={i.key === "gpr" ? <Text size="xs" c="dimmed" fw={600}>{p.tasks_done}/{p.tasks_total}</Text>
                      : ECONOMY.some((e) => e.key === i.key) && !femSrc ? <Badge size="xs" variant="light" color="peach">скоро</Badge> : null} />
                ))}
              </div>
            ))}
          </Card>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          {section === "overview" && (
            <Overview p={p} userId={user.id} hasFem={!!femSrc} go={go} onProject={setP} onPhotos={(photos) => setP({ ...p, photos })}
              passport={<Passport key={p.id} p={p} reload={load} />} />
          )}
          {section === "gpr" && <Card><TaskTable project={p} userId={user.id} onChanged={load} /></Card>}
          {section === "gantt" && (
            <Card>
              <Group gap="sm" mb="sm">
                <SegmentedControl size="xs" value={view} onChange={(v) => setView(v as "phases" | "tasks")}
                  data={[{ value: "phases", label: "По фазам" }, { value: "tasks", label: "Гант по задачам" }]} />
                {view === "phases" && <SegmentedControl size="xs" value={mode} onChange={(v) => setMode(v as GanttMode)}
                  data={[{ value: "both", label: "План и прогноз" }, { value: "plan", label: "Только план" }, { value: "fc", label: "Только прогноз" }]} />}
              </Group>
              {view === "phases" ? (
                <>
                  <GanttLegend groups={p.roadmap.segments} mode={mode} marksLabel="Ключевые вехи" />
                  <Gantt rows={groups} mode={mode} labelWidth={200} />
                </>
              ) : <TaskGantt tasks={p.tasks} phases={p.phases} critical={p.critical} showCritical={p.schedule_version === 2} onChanged={load} />}
            </Card>
          )}
          {section === "finmodel" && femSrc ? <FinModel src={femSrc} />
            : (section === "budget" || section === "sales") && femSrc ? <FemSection src={femSrc} section={section} />
            : ECONOMY.some((e) => e.key === section) && <Stub section={section} />}
          {section === "files" && <Files p={p} />}
          {section === "comments" && <Comments p={p} />}
          {section === "history" && <History p={p} />}
        </div>
      </Flex>
    </Stack>
  );
}

function RecalcForm({ start, onSave }: { start: string; onSave: (d: string | null) => void }) {
  const [d, setD] = useState<string | null>(start);
  return (
    <Stack>
      <Text size="sm">Все плановые сроки будут пересчитаны по шаблону и связям. Ручные правки плана потеряются.</Text>
      <DateInput label="Дата старта" valueFormat="DD.MM.YYYY" value={d} onChange={setD} />
      <Button onClick={() => { modals.closeAll(); onSave(iso(d)); }}>Пересчитать</Button>
    </Stack>
  );
}
