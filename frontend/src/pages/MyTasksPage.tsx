import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, Group, Loader, SegmentedControl, Stack, Text, Title } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { DelayBadge, notifyError } from "../components/common";
import { notifyImpact, openShift } from "../components/TaskDialogs";
import { TaskDrawer } from "../components/TaskDrawer";
import { fmtDate, iso } from "../lib";
import type { Impact, Task } from "../types";

/** Свои задачи исполнителя. Карточками — удобно и с телефона. */
export default function MyTasksPage() {
  const navigate = useNavigate();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [filter, setFilter] = useState("open");
  const [openTask, setOpenTask] = useState<Task | null>(null);
  const load = useCallback(
    () => api.get<Task[]>(`/my-tasks/${filter === "done" ? "?done=1" : ""}`).then(setTasks).catch(notifyError),
    [filter],
  );
  useEffect(() => {
    load();
  }, [load]);
  if (!tasks) return <Loader />;
  const today = iso(new Date())!;
  const list = tasks.filter((t) => (filter === "done" ? t.done : !t.done));
  const overdue = list.filter((t) => !t.done && t.forecast_finish && t.forecast_finish < today);
  const rest = list.filter((t) => !overdue.includes(t));

  const card = (t: Task) => (
    <Card key={t.id} padding="sm" style={t.done ? undefined : { borderLeft: `4px solid var(--mantine-color-${t.delay_days > 0 ? "red" : "teal"}-5)` }}>
      <Group justify="space-between" wrap="nowrap" align="center">
        <div style={{ minWidth: 0, flex: 1 }}>
          <Text size="xs" c="dimmed" className="clickable" onClick={() => navigate(`/projects/${t.project}`)}>
            {t.project_name} · {t.phase_name}
          </Text>
          <Text fw={t.milestone ? 700 : 500} className="clickable" onClick={() => setOpenTask(t)}>
            {t.milestone_code && <Badge size="xs" mr={6} color="royal">{t.milestone_code}</Badge>}
            {t.name}
          </Text>
          <Text size="sm" c="dimmed">
            срок {fmtDate(t.forecast_finish)} · план {fmtDate(t.base_finish)}
            {t.done && ` · выполнено ${fmtDate(t.actual_finish)}`}
          </Text>
          <Group gap="sm" mt={4}>
            <DelayBadge days={t.delay_days} done={t.done} />
            <Text size="xs" c="indigo" className="clickable" onClick={() => setOpenTask(t)}>
              💬 {t.comments_count} · 📎 {t.files_count} · открыть
            </Text>
            {!t.done && (
              <Text size="xs" c="dimmed" className="clickable" td="underline" onClick={() => openShift(t, load)}>
                перенести срок
              </Text>
            )}
          </Group>
        </div>
        {!t.done && (
          <Button
            size="md"
            color="teal"
            leftSection="✓"
            style={{ flex: "none" }}
            onClick={async () => {
              try {
                const r = await api.post<{ impact: Impact }>(`/tasks/${t.id}/complete/`, {});
                notifyImpact(r.impact);
                load();
              } catch (e) {
                notifyError(e);
              }
            }}
          >
            Выполнено
          </Button>
        )}
      </Group>
    </Card>
  );

  return (
    <Stack maw={900}>
      <TaskDrawer task={openTask} onClose={() => setOpenTask(null)} onChanged={load} />
      <Group justify="space-between">
        <Title order={2}>Мои задачи</Title>
        <SegmentedControl
          value={filter}
          onChange={setFilter}
          data={[{ value: "open", label: "Открытые" }, { value: "done", label: "Выполненные" }]}
        />
      </Group>
      {overdue.length > 0 && <Text fw={700} c="red">Просрочено: {overdue.length}</Text>}
      {overdue.map(card)}
      {overdue.length > 0 && rest.length > 0 && <Text fw={700} mt="sm">Остальные</Text>}
      {rest.map(card)}
      {!list.length && <Text c="dimmed">Задач нет.</Text>}
    </Stack>
  );
}
