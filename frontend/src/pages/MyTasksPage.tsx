import { useCallback, useEffect, useState } from "react";
import { Badge, Button, Card, Group, Loader, SegmentedControl, Stack, Text, Title } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { DelayBadge, notifyError } from "../components/common";
import { notifyImpact, openShift } from "../components/TaskDialogs";
import { fmtDate, iso } from "../lib";
import type { Impact, Task } from "../types";

/** Свои задачи исполнителя. Карточками — удобно и с телефона. */
export default function MyTasksPage() {
  const navigate = useNavigate();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [filter, setFilter] = useState("open");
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
    <Card key={t.id} padding="sm">
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <div style={{ minWidth: 0 }}>
          <Text size="xs" c="dimmed" className="clickable" onClick={() => navigate(`/projects/${t.project}`)}>
            {t.project_name} · {t.phase_name}
          </Text>
          <Text fw={t.milestone ? 700 : 500}>
            {t.milestone_code && <Badge size="xs" mr={6} color="royal">{t.milestone_code}</Badge>}
            {t.name}
          </Text>
          <Text size="sm" c="dimmed">
            срок {fmtDate(t.forecast_finish)} · план {fmtDate(t.base_finish)}
            {t.done && ` · выполнено ${fmtDate(t.actual_finish)}`}
          </Text>
        </div>
        <DelayBadge days={t.delay_days} done={t.done} />
      </Group>
      {!t.done && (
        <Group gap="xs" mt="xs">
          <Button
            size="xs"
            color="teal"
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
          <Button size="xs" variant="default" onClick={() => openShift(t, load)}>
            Перенести срок
          </Button>
        </Group>
      )}
    </Card>
  );

  return (
    <Stack maw={900}>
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
