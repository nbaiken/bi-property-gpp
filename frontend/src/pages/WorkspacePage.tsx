import { useEffect, useState } from "react";
import { Button, Card, Grid, Group, Loader, Stack, Table, Text, Title } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { DelayBadge, HealthBadge, notifyError, HScroll } from "../components/common";
import { fmtDate, STATUS } from "../lib";
import type { ProjectRow, Task } from "../types";

interface Workspace {
  projects: ProjectRow[];
  overdue: Task[];
  upcoming: Task[];
  can_create: boolean;
}

function TaskList({ title, tasks, color }: { title: string; tasks: Task[]; color?: string }) {
  const navigate = useNavigate();
  return (
    <Card h="100%">
      <Title order={5} c={color} mb="xs">
        {title}: {tasks.length}
      </Title>
      <Stack gap={6}>
        {tasks.slice(0, 30).map((t) => (
          <Group key={t.id} justify="space-between" wrap="nowrap" className="clickable" onClick={() => navigate(`/projects/${t.project}`)}>
            <div style={{ minWidth: 0 }}>
              <Text size="sm" fw={500} truncate>{t.name}</Text>
              <Text size="xs" c="dimmed">
                {t.project_name} · {t.assignee_name ?? "не назначен"} · {fmtDate(t.forecast_finish)}
              </Text>
            </div>
            <DelayBadge days={t.delay_days} />
          </Group>
        ))}
        {!tasks.length && <Text size="sm" c="dimmed">Нет.</Text>}
      </Stack>
    </Card>
  );
}

export default function WorkspacePage() {
  const navigate = useNavigate();
  const [w, setW] = useState<Workspace | null>(null);
  useEffect(() => {
    api.get<Workspace>("/workspace/").then(setW).catch(notifyError);
  }, []);
  if (!w) return <Loader />;
  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Рабочее место</Title>
        {w.can_create && <Button onClick={() => navigate("/projects/new")}>+ Новый проект</Button>}
      </Group>
      <Card>
        <Title order={5} mb="xs">Мои проекты (владелец или менеджер): {w.projects.length}</Title>
        <HScroll minWidth={800}>
          <Table highlightOnHover fz="sm">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Проект</Table.Th>
                <Table.Th>Тип</Table.Th>
                <Table.Th>Статус</Table.Th>
                <Table.Th>Состояние</Table.Th>
                <Table.Th>Ключевая веха</Table.Th>
                <Table.Th>Выполнено</Table.Th>
                <Table.Th>Просрочено</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {w.projects.map((p) => (
                <Table.Tr key={p.id} className="clickable" onClick={() => navigate(`/projects/${p.id}`)}>
                  <Table.Td fw={600}>{p.is_priority && <Text span c="yellow.7">★ </Text>}{p.name}</Table.Td>
                  <Table.Td>{p.type}</Table.Td>
                  <Table.Td>{STATUS[p.status]}</Table.Td>
                  <Table.Td><HealthBadge health={p.health} /></Table.Td>
                  <Table.Td>{p.key_milestone ?? "—"} · {fmtDate(p.key_forecast)}</Table.Td>
                  <Table.Td>{p.tasks_done}/{p.tasks_total}</Table.Td>
                  <Table.Td c={p.overdue ? "red" : undefined}>{p.overdue}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </HScroll>
        {!w.projects.length && <Text c="dimmed" size="sm">Вы пока не ведёте проектов.</Text>}
      </Card>
      <Grid>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <TaskList title="Просрочено" color="red" tasks={w.overdue} />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <TaskList title="Ближайшие 2 недели" tasks={w.upcoming} />
        </Grid.Col>
      </Grid>
    </Stack>
  );
}
