import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge, Card, Group, Loader, SegmentedControl, Select, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import dayjs from "dayjs";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { notifyError } from "../components/common";
import { TaskDrawer } from "../components/TaskDrawer";
import { openShift } from "../components/TaskDialogs";
import { taskAction, TaskDue, TaskMainAction } from "../components/taskui";
import type { Task } from "../types";

type Col = "todo" | "doing" | "done";

const COLS: { key: Col; title: string; hint: string; color: string }[] = [
  { key: "todo", title: "Запланировано", hint: "Перетащите в «В работе» или нажмите «Начать»", color: "gray" },
  { key: "doing", title: "В работе", hint: "Когда готово — «Выполнено»", color: "royal" },
  { key: "done", title: "Готово", hint: "Выполнено за последние 30 дней", color: "teal" },
];

const colOf = (t: Task): Col => (t.done ? "done" : t.state === "in_progress" ? "doing" : "todo");

/** Мои задачи — канбан: запланировано → в работе → готово. Карточки можно перетаскивать. */
export default function MyTasksPage() {
  const navigate = useNavigate();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [project, setProject] = useState<string | null>(null);
  const [openTask, setOpenTask] = useState<Task | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [over, setOver] = useState<Col | null>(null);
  const [showAll, setShowAll] = useState(false);
  const mobile = useMediaQuery("(max-width: 62em)");
  const [mobileCol, setMobileCol] = useState<Col | null>(null);
  const load = useCallback(() => api.get<Task[]>("/my-tasks/?done=1").then(setTasks).catch(notifyError), []);
  useEffect(() => {
    load();
  }, [load]);

  const monthAgo = dayjs().subtract(30, "day").format("YYYY-MM-DD");
  const list = useMemo(
    () => (tasks ?? []).filter((t) => (!project || String(t.project) === project) && (!t.done || (t.actual_finish ?? "") >= monthAgo)),
    [tasks, project, monthAgo],
  );
  if (!tasks) return <Loader />;

  const projects = [...new Map(tasks.map((t) => [t.project, t.project_name])).entries()];
  const open = list.filter((t) => !t.done);
  const overdue = open.filter((t) => t.overdue_days > 0).length;
  const week = open.filter((t) => t.forecast_finish && dayjs(t.forecast_finish).diff(dayjs(), "day") <= 7 && !t.overdue_days).length;
  const toStart = open.filter((t) => t.state === "should_start").length;

  // просроченные и «пора начать» — наверх, дальше по сроку
  const sorted = (c: Col) =>
    list
      .filter((t) => colOf(t) === c)
      .sort((a, b) =>
        c === "done"
          ? (b.actual_finish ?? "").localeCompare(a.actual_finish ?? "")
          : b.overdue_days - a.overdue_days ||
            Number(b.state === "should_start") - Number(a.state === "should_start") ||
            (a.forecast_finish ?? "").localeCompare(b.forecast_finish ?? ""),
      );

  // на телефоне одна колонка; по умолчанию «В работе», если там что-то есть
  const activeCol: Col = mobileCol ?? (sorted("doing").length ? "doing" : "todo");

  const drop = (c: Col) => {
    const t = tasks.find((x) => x.id === dragId);
    setDragId(null);
    setOver(null);
    if (!t || colOf(t) === c) return;
    if (c === "doing") taskAction(t, "start", load);
    else if (c === "done") taskAction(t, "complete", load);
    else if (c === "todo" && t.state === "in_progress") taskAction(t, "stop", load);
  };

  const card = (t: Task) => (
    <Card key={t.id} padding="sm" draggable={!t.done} onDragStart={() => setDragId(t.id)} onDragEnd={() => setDragId(null)}
      className="kanban-card" onClick={() => setOpenTask(t)}
      style={{
        opacity: dragId === t.id ? 0.5 : 1,
        borderLeft: `4px solid var(--mantine-color-${t.done ? "teal" : t.overdue_days ? "red" : t.state === "should_start" ? "orange" : t.state === "in_progress" ? "royal" : "gray"}-5)`,
      }}>
      <Text size="xs" c="dimmed" truncate className="clickable" onClick={(e) => { e.stopPropagation(); navigate(`/projects/${t.project}`); }}>
        {t.project_name} · {t.phase_name}
      </Text>
      <Text size="sm" fw={t.milestone ? 700 : 600} lh={1.3} my={4}>
        {t.milestone_code && <Badge size="xs" mr={6} color="royal">{t.milestone_code}</Badge>}
        {t.name}
      </Text>
      <TaskDue t={t} />
      <Group justify="space-between" mt="xs" wrap="nowrap" onClick={(e) => e.stopPropagation()}>
        <Group gap={8}>
          {t.state === "should_start" && <Badge size="xs" color="orange" variant="light">пора начать</Badge>}
          {t.comments_count > 0 && <Text size="xs" c="indigo">💬 {t.comments_count}</Text>}
          {t.files_count > 0 && <Text size="xs" c="indigo">📎 {t.files_count}</Text>}
          {!t.done && <Text size="xs" c="dimmed" td="underline" className="clickable" onClick={() => openShift(t, load)}>перенести</Text>}
        </Group>
        <TaskMainAction t={t} canEdit onDone={load} />
      </Group>
    </Card>
  );

  return (
    <Stack>
      <TaskDrawer task={openTask} onClose={() => setOpenTask(null)} onChanged={load} />
      <Group justify="space-between" align="flex-end">
        <div>
          <Title order={2}>Мои задачи</Title>
          <Group gap="xs" mt={6}>
            {overdue > 0 && <Badge color="red" size="lg">Просрочено: {overdue}</Badge>}
            {toStart > 0 && <Badge color="orange" variant="light" size="lg">Пора начать: {toStart}</Badge>}
            <Badge color="indigo" variant="light" size="lg">Срок в ближайшие 7 дней: {week}</Badge>
          </Group>
        </div>
        <Select placeholder="Все проекты" clearable searchable w={280} value={project} onChange={setProject}
          data={projects.map(([id, name]) => ({ value: String(id), label: name }))} />
      </Group>

      {mobile && (
        <SegmentedControl fullWidth value={activeCol} onChange={(v) => setMobileCol(v as Col)}
          data={COLS.map((c) => ({ value: c.key, label: `${c.key === "todo" ? "План" : c.title} · ${sorted(c.key).length}` }))} />
      )}
      <SimpleGrid cols={{ base: 1, md: 3 }} spacing="md">
        {COLS.filter((c) => !mobile || c.key === activeCol).map((c) => {
          const items = sorted(c.key);
          const limit = c.key === "todo" && !showAll ? 15 : items.length;
          return (
            <div key={c.key}
              onDragOver={(e) => { e.preventDefault(); setOver(c.key); }}
              onDragLeave={() => setOver(null)}
              onDrop={() => drop(c.key)}
              className={`kanban-col${over === c.key && dragId ? " kanban-over" : ""}`}>
              <Group justify="space-between" mb={4}>
                <Group gap={6}>
                  <Badge color={c.color} variant={c.key === "doing" ? "filled" : "light"} circle>{items.length}</Badge>
                  <Text fw={700}>{c.title}</Text>
                </Group>
              </Group>
              <Text size="xs" c="dimmed" mb="sm">{c.hint}</Text>
              <Stack gap="sm">
                {items.slice(0, limit).map(card)}
                {items.length > limit && (
                  <Text size="sm" c="indigo" ta="center" className="clickable" onClick={() => setShowAll(true)}>
                    Показать ещё {items.length - limit}
                  </Text>
                )}
                {!items.length && <Text size="sm" c="dimmed" ta="center" py="lg">Пусто</Text>}
              </Stack>
            </div>
          );
        })}
      </SimpleGrid>
    </Stack>
  );
}
