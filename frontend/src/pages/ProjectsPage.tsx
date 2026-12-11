import { useEffect, useState } from "react";
import { Button, Card, Group, Loader, Stack, Switch, Table, Text, TextInput, Title } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import { api, hasPerm } from "../api";
import { useAuth } from "../auth/AuthContext";
import { HealthBadge, notifyError, HScroll } from "../components/common";
import { fmtDate, STAGE, STATUS } from "../lib";
import type { ProjectRow } from "../types";

export default function ProjectsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [rows, setRows] = useState<ProjectRow[] | null>(null);
  const [q, setQ] = useState("");
  const [archived, setArchived] = useState(false);
  useEffect(() => {
    api.get<ProjectRow[]>(`/projects/${archived ? "?archived=1" : ""}`).then(setRows).catch(notifyError);
  }, [archived]);
  if (!rows) return <Loader />;
  const list = rows.filter((p) => `${p.name} ${p.city} ${p.owner} ${p.type}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Реестр проектов</Title>
        <Group gap="xs">
          <Button variant="default" onClick={() => api.download("/projects/export/", "Сроки проектов.xlsx").catch(notifyError)}>
            Выгрузить сроки в Excel
          </Button>
          {hasPerm(user, "project_create") && (
            <Button onClick={() => navigate("/projects/new")}>+ Новый проект</Button>
          )}
        </Group>
      </Group>
      <Group>
        <TextInput placeholder="Поиск: название, город, владелец" value={q} onChange={(e) => setQ(e.currentTarget.value)} w={340} />
        <Switch label="Показать архив" checked={archived} onChange={(e) => setArchived(e.currentTarget.checked)} />
      </Group>
      <Card>
        <HScroll minWidth={1000} tall>
          <Table stickyHeader highlightOnHover fz="sm">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Проект</Table.Th>
                <Table.Th>Тип</Table.Th>
                <Table.Th>Город</Table.Th>
                <Table.Th>Стадия</Table.Th>
                <Table.Th>Статус</Table.Th>
                <Table.Th>Состояние</Table.Th>
                <Table.Th>Владелец</Table.Th>
                <Table.Th>Старт</Table.Th>
                <Table.Th>Срок ГПП</Table.Th>
                <Table.Th>Выполнено</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {list.map((p) => (
                <Table.Tr key={p.id} className="clickable" onClick={() => navigate(`/projects/${p.id}`)}>
                  <Table.Td fw={600}>{p.is_priority && <Text span c="yellow.7">★ </Text>}{p.name}</Table.Td>
                  <Table.Td>{p.type}</Table.Td>
                  <Table.Td>{p.city}</Table.Td>
                  <Table.Td>{STAGE[p.stage]}</Table.Td>
                  <Table.Td>{STATUS[p.status]}</Table.Td>
                  <Table.Td><HealthBadge health={p.health} /></Table.Td>
                  <Table.Td>{p.owner}</Table.Td>
                  <Table.Td>{fmtDate(p.start_date)}</Table.Td>
                  <Table.Td>{fmtDate(p.gpp_deadline)}</Table.Td>
                  <Table.Td>{p.tasks_done}/{p.tasks_total}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </HScroll>
      </Card>
    </Stack>
  );
}
