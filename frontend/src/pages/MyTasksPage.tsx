import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActionIcon,
  Badge,
  Button,
  Card,
  Group,
  Loader,
  Menu,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
  Textarea,
  Title,
} from "@mantine/core";
import { DateInput } from "@mantine/dates";
import { useMediaQuery } from "@mantine/hooks";
import { modals } from "@mantine/modals";
import dayjs from "dayjs";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { notifyError } from "../components/common";
import { TaskDrawer } from "../components/TaskDrawer";
import { openShift } from "../components/TaskDialogs";
import { canUndo, taskAction, TaskDue, TaskMainAction } from "../components/taskui";
import { useAuth } from "../auth/AuthContext";
import { dueText, fmtDate, iso } from "../lib";
import type { PersonalTask, ProjectRow, Task } from "../types";

type Col = "overdue" | "todo" | "doing" | "done";

const COLS: { key: Col; title: string; color: string }[] = [
  { key: "overdue", title: "Просрочено", color: "red" },
  { key: "todo", title: "Запланировано", color: "gray" },
  { key: "doing", title: "В работе", color: "royal" },
  { key: "done", title: "Готово", color: "teal" },
];

/** Карточка доски: задача ГПР или личная задача. */
interface Item {
  key: string;
  col: Col;
  projectId: number | null;
  projectName: string;
  due: string | null;
  task?: Task;
  own?: PersonalTask;
}

const today = () => iso(new Date())!;

function taskCol(t: Task): Col {
  if (t.done) return "done";
  if (t.overdue_days > 0) return "overdue";
  return t.state === "in_progress" ? "doing" : "todo";
}

function ownCol(p: PersonalTask): Col {
  if (p.state === "done") return "done";
  if (p.due && p.due < today()) return "overdue";
  return p.state === "doing" ? "doing" : "todo";
}

function PersonalForm({ item, projects, onDone }: { item?: PersonalTask; projects: { value: string; label: string }[]; onDone: () => void }) {
  const [title, setTitle] = useState(item?.title ?? "");
  const [due, setDue] = useState<string | null>(item?.due ?? null);
  const [project, setProject] = useState<string | null>(item?.project ? String(item.project) : null);
  const [note, setNote] = useState(item?.note ?? "");
  const save = async () => {
    try {
      const body = { title, due: iso(due), project: project ? Number(project) : null, note };
      if (item) await api.patch(`/personal-tasks/${item.id}/`, body);
      else await api.post("/personal-tasks/", body);
      modals.closeAll();
      onDone();
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <Stack>
      <Text size="xs" c="dimmed">Личная задача — видна только вам. В ГПР проекта не попадает.</Text>
      <TextInput label="Что сделать" required value={title} onChange={(e) => setTitle(e.currentTarget.value)} data-autofocus />
      <Group grow>
        <DateInput label="Срок" valueFormat="DD.MM.YYYY" clearable value={due} onChange={setDue} />
        <Select label="Проект (необязательно)" clearable searchable data={projects} value={project} onChange={setProject} />
      </Group>
      <Textarea label="Заметка" autosize minRows={2} value={note} onChange={(e) => setNote(e.currentTarget.value)} />
      <Group justify="space-between">
        {item ? (
          <Button variant="subtle" color="red" onClick={async () => { await api.del(`/personal-tasks/${item.id}/`); modals.closeAll(); onDone(); }}>Удалить</Button>
        ) : <span />}
        <Button disabled={!title.trim()} onClick={save}>{item ? "Сохранить" : "Добавить"}</Button>
      </Group>
    </Stack>
  );
}

/** Мои задачи — канбан по проектам: просрочено → запланировано → в работе → готово. */
export default function MyTasksPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [own, setOwn] = useState<PersonalTask[]>([]);
  const [myProjects, setMyProjects] = useState<ProjectRow[]>([]);
  const [project, setProject] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [grouped, setGrouped] = useState(true);
  const [openLanes, setOpenLanes] = useState<Record<string, boolean>>({});
  const [openTask, setOpenTask] = useState<Task | null>(null);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const mobile = useMediaQuery("(max-width: 62em)");
  const [mobileCol, setMobileCol] = useState<Col | null>(null);

  const load = useCallback(() => {
    api.get<Task[]>("/my-tasks/?done=1").then(setTasks).catch(notifyError);
    api.get<PersonalTask[]>("/personal-tasks/").then(setOwn).catch(notifyError);
  }, []);
  useEffect(() => {
    load();
    api.get<{ projects: ProjectRow[] }>("/workspace/").then((w) => setMyProjects(w.projects)).catch(() => {});
  }, [load]);

  const monthAgo = dayjs().subtract(30, "day").format("YYYY-MM-DD");
  const items: Item[] = useMemo(() => {
    const all: Item[] = [
      ...(tasks ?? []).map((t) => ({ key: `t${t.id}`, col: taskCol(t), projectId: t.project, projectName: t.project_name, due: t.forecast_finish, task: t })),
      ...own.map((p) => ({ key: `p${p.id}`, col: ownCol(p), projectId: p.project, projectName: p.project_name ?? "Без проекта", due: p.due, own: p })),
    ];
    const ql = q.trim().toLowerCase();
    return all.filter((i) =>
      (i.col !== "done" || ((i.task?.actual_finish ?? i.own?.done_at ?? "") >= monthAgo)) &&
      (!project || String(i.projectId ?? "none") === project) &&
      (!ql || (i.task?.name ?? i.own?.title ?? "").toLowerCase().includes(ql)));
  }, [tasks, own, project, q, monthAgo]);
  if (!tasks) return <Loader />;

  const projectOptions = [
    ...new Map([...tasks.map((t) => [String(t.project), t.project_name] as const), ...own.filter((p) => p.project).map((p) => [String(p.project), p.project_name!] as const)]).entries(),
  ].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  const ownProjectOptions = [...new Map([...myProjects.map((p) => [String(p.id), p.name] as const), ...projectOptions.map((o) => [o.value, o.label] as const)]).entries()]
    .map(([value, label]) => ({ value, label }));
  const count = (c: Col, list = items) => list.filter((i) => i.col === c).length;

  const sortItems = (list: Item[], c: Col) =>
    [...list].sort((a, b) =>
      c === "done"
        ? (b.task?.actual_finish ?? b.own?.done_at ?? "").localeCompare(a.task?.actual_finish ?? a.own?.done_at ?? "")
        : (a.due ?? "9999").localeCompare(b.due ?? "9999"));

  const move = (i: Item, c: Col) => {
    if (i.col === c || c === "overdue") return;
    if (i.task) {
      if (c === "doing") taskAction(i.task, "start", load);
      else if (c === "done") taskAction(i.task, "complete", load);
      else if (i.task.done) taskAction(i.task, "reopen", load);
      else if (i.task.state === "in_progress") taskAction(i.task, "stop", load);
    } else if (i.own) {
      api.patch(`/personal-tasks/${i.own.id}/`, { state: c === "doing" ? "doing" : c === "done" ? "done" : "todo" }).then(load).catch(notifyError);
    }
  };
  const editOwn = (p?: PersonalTask) =>
    modals.open({ title: p ? "Личная задача" : "Новая личная задача", children: <PersonalForm item={p} projects={ownProjectOptions} onDone={load} /> });

  const ownCard = (p: PersonalTask, col: Col) => {
    const due = dueText(p.due, p.state === "done");
    return (
      <>
        <Group gap={6} mb={2}>
          <Badge size="xs" variant="outline" color="gray">личная</Badge>
        </Group>
        <Text size="sm" fw={600} lh={1.3}>{p.title}</Text>
        {p.due && <Text size="sm" fw={600} c={col === "overdue" ? "red" : undefined}>{p.state === "done" ? `выполнена ${fmtDate(p.done_at)}` : `до ${fmtDate(p.due)}`}</Text>}
        {due.text && <Text size="xs" c={due.color ?? "dimmed"}>{due.text}</Text>}
        {p.note && <Text size="xs" c="dimmed" lineClamp={2}>{p.note}</Text>}
        <Group justify="flex-end" mt="xs" gap={4} onClick={(e) => e.stopPropagation()}>
          {p.state === "todo" && <Button size="xs" variant="light" color="royal" leftSection="▶" onClick={() => move({ key: "", col, projectId: null, projectName: "", due: null, own: p }, "doing")}>Начать</Button>}
          {p.state !== "done" && <Button size="xs" color="teal" leftSection="✓" onClick={() => move({ key: "", col, projectId: null, projectName: "", due: null, own: p }, "done")}>Выполнено</Button>}
          {p.state === "done" && <Badge size="lg" color="teal" variant="light">✓ {fmtDate(p.done_at)}</Badge>}
          {p.state === "done" && (
            <Button size="xs" variant="subtle" color="gray" onClick={() => move({ key: "", col, projectId: null, projectName: "", due: null, own: p }, "todo")}>↩ Вернуть</Button>
          )}
        </Group>
      </>
    );
  };

  const card = (i: Item) => (
    <Card key={i.key} padding="sm" className="kanban-card" draggable={i.col !== "done"}
      onDragStart={() => setDragKey(i.key)} onDragEnd={() => setDragKey(null)}
      onClick={() => (i.task ? setOpenTask(i.task) : editOwn(i.own))}
      style={{ opacity: dragKey === i.key ? 0.5 : 1, borderLeft: `4px solid var(--mantine-color-${COLS.find((c) => c.key === i.col)!.color}-5)` }}>
      {i.task ? (
        <>
          {!grouped && (
            <Text size="xs" c="dimmed" truncate className="clickable" onClick={(e) => { e.stopPropagation(); navigate(`/projects/${i.task!.project}`); }}>
              {i.task.project_name}
            </Text>
          )}
          <Group gap={6} mb={2}>
            {i.task.milestone_code && <Badge size="xs" color="royal">{i.task.milestone_code}</Badge>}
            {i.task.escalation_level && <Badge size="xs" color="orange" variant="filled">Tier {i.task.escalation_level}</Badge>}
            {i.task.state === "should_start" && i.col === "todo" && <Badge size="xs" color="orange" variant="light">пора начать</Badge>}
            {i.col === "overdue" && i.task.state === "in_progress" && <Badge size="xs" color="royal" variant="light">в работе</Badge>}
          </Group>
          <Text size="sm" fw={600} lh={1.3}>{i.task.name}</Text>
          <Text size="xs" c="dimmed" mb={4}>{i.task.phase_name}</Text>
          <TaskDue t={i.task} />
          <Group justify="space-between" mt="xs" wrap="nowrap" onClick={(e) => e.stopPropagation()}>
            <Group gap={8}>
              {i.task.comments_count > 0 && <Text size="xs" c="indigo">💬 {i.task.comments_count}</Text>}
              {i.task.files_count > 0 && <Text size="xs" c="indigo">📎 {i.task.files_count}</Text>}
              {!i.task.done && <Text size="xs" c="dimmed" td="underline" className="clickable" onClick={() => openShift(i.task!, load)}>перенести</Text>}
            </Group>
            <TaskMainAction t={i.task} canEdit undo={canUndo(i.task, user?.id)} onDone={load} />
          </Group>
        </>
      ) : ownCard(i.own!, i.col)}
    </Card>
  );

  // одна «полоса»: 4 колонки (на телефоне — одна выбранная)
  const lane = (laneKey: string, list: Item[]) => {
    const visibleCols = mobile ? COLS.filter((c) => c.key === (mobileCol ?? "overdue")) : COLS;
    return (
      <SimpleGrid cols={{ base: 1, md: 4 }} spacing="sm">
        {visibleCols.map((c) => {
          const colItems = sortItems(list.filter((i) => i.col === c.key), c.key);
          const dropKey = `${laneKey}|${c.key}`;
          return (
            <div key={c.key} className={`kanban-col${over === dropKey && dragKey && c.key !== "overdue" ? " kanban-over" : ""}`}
              style={{ minHeight: 120 }}
              onDragOver={(e) => { if (c.key !== "overdue") { e.preventDefault(); setOver(dropKey); } }}
              onDragLeave={() => setOver(null)}
              onDrop={() => { const i = items.find((x) => x.key === dragKey); setDragKey(null); setOver(null); if (i) move(i, c.key); }}>
              {!grouped && (
                <Group gap={6} mb="sm">
                  <Badge color={c.color} variant={c.key === "overdue" || c.key === "doing" ? "filled" : "light"} circle>{colItems.length}</Badge>
                  <Text fw={700}>{c.title}</Text>
                </Group>
              )}
              <Stack gap="sm">
                {colItems.map(card)}
                {!colItems.length && <Text size="xs" c="dimmed" ta="center" py="sm">—</Text>}
              </Stack>
            </div>
          );
        })}
      </SimpleGrid>
    );
  };

  // полосы по проектам: сначала где есть просрочки и задачи в работе
  const lanes = [...new Map(items.map((i) => [String(i.projectId ?? "none"), i.projectName])).entries()]
    .map(([id, name]) => ({ id, name, list: items.filter((i) => String(i.projectId ?? "none") === id) }))
    .sort((a, b) => (a.id === "none" ? 1 : b.id === "none" ? -1 : 0) || count("overdue", b.list) - count("overdue", a.list) ||
      count("doing", b.list) - count("doing", a.list) || a.name.localeCompare(b.name));
  const isOpen = (l: { id: string; list: Item[] }) => openLanes[l.id] ?? (lanes.length <= 3 || count("overdue", l.list) + count("doing", l.list) > 0);

  return (
    <Stack>
      <TaskDrawer task={openTask && (tasks?.find((t) => t.id === openTask.id) ?? openTask)} onClose={() => setOpenTask(null)} onChanged={load} userId={user?.id} />
      <Group justify="space-between" align="flex-end">
        <div>
          <Title order={2}>Мои задачи</Title>
          <Group gap="xs" mt={6}>
            {COLS.map((c) => (
              <Badge key={c.key} color={c.color} size="lg" variant={c.key === "overdue" && count(c.key) ? "filled" : "light"}>
                {c.title}: {count(c.key)}
              </Badge>
            ))}
          </Group>
        </div>
        <Button onClick={() => editOwn()}>+ Личная задача</Button>
      </Group>

      <Group gap="sm">
        <TextInput placeholder="Поиск по задачам" value={q} onChange={(e) => setQ(e.currentTarget.value)} w={240} />
        <Select placeholder="Все проекты" clearable searchable w={260} value={project} onChange={setProject}
          data={[...projectOptions, ...(own.some((p) => !p.project) ? [{ value: "none", label: "Без проекта" }] : [])]} />
        <Switch label="По проектам" checked={grouped} onChange={(e) => setGrouped(e.currentTarget.checked)} />
        {grouped && (
          <Group gap={4}>
            <Button size="compact-xs" variant="subtle" onClick={() => setOpenLanes(Object.fromEntries(lanes.map((l) => [l.id, true])))}>Развернуть все</Button>
            <Button size="compact-xs" variant="subtle" onClick={() => setOpenLanes(Object.fromEntries(lanes.map((l) => [l.id, false])))}>Свернуть все</Button>
          </Group>
        )}
      </Group>

      {mobile && (
        <SegmentedControl fullWidth value={mobileCol ?? "overdue"} onChange={(v) => setMobileCol(v as Col)}
          data={COLS.map((c) => ({ value: c.key, label: `${c.key === "todo" ? "План" : c.key === "overdue" ? "Просроч." : c.title} · ${count(c.key)}` }))} />
      )}

      {grouped ? (
        <>
          {!mobile && (
            <SimpleGrid cols={4} spacing="sm" className="kanban-head">
              {COLS.map((c) => (
                <Group key={c.key} gap={6}>
                  <Badge color={c.color} variant={c.key === "overdue" || c.key === "doing" ? "filled" : "light"} circle>{count(c.key)}</Badge>
                  <Text fw={700}>{c.title}</Text>
                </Group>
              ))}
            </SimpleGrid>
          )}
          {lanes.map((l) => (
            <Card key={l.id} padding="sm" className="kanban-lane">
              <Group justify="space-between" className="clickable" onClick={() => setOpenLanes({ ...openLanes, [l.id]: !isOpen(l) })}>
                <Group gap="xs">
                  <Text fw={700}>{isOpen(l) ? "▾" : "▸"} {l.name}</Text>
                  {l.id !== "none" && (
                    <Menu position="bottom-start">
                      <Menu.Target>
                        <ActionIcon size="sm" variant="subtle" aria-label="Проект" onClick={(e) => e.stopPropagation()}>↗</ActionIcon>
                      </Menu.Target>
                      <Menu.Dropdown onClick={(e) => e.stopPropagation()}>
                        <Menu.Item onClick={() => navigate(`/projects/${l.id}`)}>Открыть карточку проекта</Menu.Item>
                      </Menu.Dropdown>
                    </Menu>
                  )}
                </Group>
                <Group gap={6}>
                  {COLS.map((c) => count(c.key, l.list) > 0 && (
                    <Badge key={c.key} size="sm" color={c.color} variant={c.key === "overdue" ? "filled" : "light"}>{c.title.toLowerCase()} {count(c.key, l.list)}</Badge>
                  ))}
                </Group>
              </Group>
              {isOpen(l) && <div style={{ marginTop: 10 }}>{lane(l.id, l.list)}</div>}
            </Card>
          ))}
          {!lanes.length && <Text c="dimmed">Задач нет.</Text>}
        </>
      ) : lane("all", items)}
    </Stack>
  );
}
