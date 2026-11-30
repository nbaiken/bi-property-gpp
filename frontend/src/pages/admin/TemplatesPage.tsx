import { useEffect, useState } from "react";
import { Badge, Button, Card, Group, Loader, Select, Stack, Table, Text, TextInput, Title } from "@mantine/core";
import { modals } from "@mantine/modals";
import { useNavigate } from "react-router-dom";
import { api } from "../../api";
import { notifyError } from "../../components/common";
import { fmtDateTime } from "../../lib";
import type { ProjectType, Template } from "../../types";

function NewTemplate({ types, onDone }: { types: ProjectType[]; onDone: (t: Template) => void }) {
  const [type, setType] = useState<string | null>(null);
  const [name, setName] = useState("");
  return (
    <Stack>
      <Select label="Тип проекта" data={types.map((t) => ({ value: String(t.id), label: t.name }))} value={type} onChange={setType} />
      <TextInput label="Название шаблона" value={name} onChange={(e) => setName(e.currentTarget.value)} />
      <Button disabled={!type || !name} onClick={async () => {
        try { onDone(await api.post<Template>("/templates/", { project_type: Number(type), name })); } catch (e) { notifyError(e); }
      }}>Создать</Button>
    </Stack>
  );
}

export default function TemplatesPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<Template[] | null>(null);
  const [types, setTypes] = useState<ProjectType[]>([]);
  const load = () => api.get<Template[]>("/templates/").then(setRows).catch(notifyError);
  useEffect(() => {
    load();
    api.get<ProjectType[]>("/project-types/").then(setTypes).catch(notifyError);
  }, []);
  if (!rows) return <Loader />;
  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Шаблоны графиков</Title>
        <Button onClick={() => modals.open({
          title: "Новый шаблон",
          children: <NewTemplate types={types} onDone={(t) => { modals.closeAll(); navigate(`/admin/templates/${t.id}`); }} />,
        })}>+ Шаблон</Button>
      </Group>
      <Text size="sm" c="dimmed">
        Шаблон задаёт фазы, задачи, длительности в рабочих днях и связи. Новый проект копирует шаблон — правка шаблона не меняет идущие проекты.
      </Text>
      <Card>
        <Table highlightOnHover fz="sm">
          <Table.Thead>
            <Table.Tr><Table.Th>Шаблон</Table.Th><Table.Th>Тип</Table.Th><Table.Th>Задач</Table.Th><Table.Th>Статус</Table.Th><Table.Th>Изменён</Table.Th><Table.Th /></Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((t) => (
              <Table.Tr key={t.id}>
                <Table.Td fw={600} className="clickable" onClick={() => navigate(`/admin/templates/${t.id}`)}>{t.name}</Table.Td>
                <Table.Td>{t.project_type_name}</Table.Td>
                <Table.Td>{t.task_count}</Table.Td>
                <Table.Td>
                  {t.is_draft && <Badge color="orange" variant="light" mr={4}>черновик</Badge>}
                  {!t.is_active && <Badge color="gray" variant="light">выключен</Badge>}
                  {!t.is_draft && t.is_active && <Badge color="teal" variant="light">действует</Badge>}
                </Table.Td>
                <Table.Td>{fmtDateTime(t.updated_at)}</Table.Td>
                <Table.Td>
                  <Group gap={4} justify="flex-end">
                    <Button size="compact-xs" variant="light" onClick={() => navigate(`/admin/templates/${t.id}`)}>Открыть</Button>
                    <Button size="compact-xs" variant="default" onClick={async () => {
                      try { const c = await api.post<Template>(`/templates/${t.id}/duplicate/`); navigate(`/admin/templates/${c.id}`); } catch (e) { notifyError(e); }
                    }}>Копия</Button>
                    <Button size="compact-xs" variant="subtle" color="red" onClick={() => modals.openConfirmModal({
                      title: `Удалить шаблон «${t.name}»?`, children: <Text size="sm">Проекты, созданные по нему, не изменятся.</Text>,
                      onConfirm: async () => { try { await api.del(`/templates/${t.id}/`); load(); } catch (e) { notifyError(e); } },
                    })}>Удалить</Button>
                  </Group>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Card>
    </Stack>
  );
}
