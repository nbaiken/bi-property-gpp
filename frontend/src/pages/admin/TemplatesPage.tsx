import { useEffect, useState } from "react";
import { Alert, Badge, Button, Card, FileButton, Group, List, Loader, Select, Stack, Table, Text, TextInput, Title } from "@mantine/core";
import { modals } from "@mantine/modals";
import { useNavigate } from "react-router-dom";
import { api, apiFetch } from "../../api";
import { notifyError, notifyOk } from "../../components/common";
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

interface ImportResult {
  errors: string[];
  total_errors?: number;
  applied?: boolean;
  templates?: { template: string; created: boolean; added: number; updated: number; deleted: number; phases: number }[];
}

/** Загрузка «Шаблоны ГПР.xlsx»: сначала проверка (dry_run), потом применение. */
async function importXlsx(file: File, dry: boolean): Promise<ImportResult> {
  const fd = new FormData();
  fd.append("file", file);
  const res = await apiFetch(`/api/templates/import/${dry ? "?dry_run=1" : ""}`, { method: "POST", body: fd });
  const body = await res.json().catch(() => ({ errors: [`Ошибка сервера: ${res.status}`] }));
  return body.errors ? body : { errors: [body.detail ?? "Нет прав на изменение шаблонов"] };
}

function ImportPreview({ file, res, onDone }: { file: File; res: ImportResult; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  if (res.errors.length) {
    return (
      <Stack>
        <Alert color="red" title={`Найдены ошибки: ${res.total_errors ?? res.errors.length}. Ничего не загружено.`}>
          Исправьте строки в файле и загрузите снова.
        </Alert>
        <List size="sm" spacing={4} style={{ maxHeight: 360, overflow: "auto" }}>
          {res.errors.map((e, i) => <List.Item key={i}>{e}</List.Item>)}
        </List>
      </Stack>
    );
  }
  const total = res.templates!.reduce((s, t) => s + t.added + t.updated + t.deleted, 0);
  return (
    <Stack>
      <Text size="sm">Файл проверен, ошибок нет. Что изменится:</Text>
      <Table fz="sm" withTableBorder>
        <Table.Thead>
          <Table.Tr><Table.Th>Шаблон</Table.Th><Table.Th>Фаз</Table.Th><Table.Th>Добавится</Table.Th><Table.Th>Изменится</Table.Th><Table.Th>Удалится</Table.Th></Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {res.templates!.map((t) => (
            <Table.Tr key={t.template}>
              <Table.Td fw={600}>{t.template}{t.created && <Badge size="xs" ml={6} color="teal">новый</Badge>}</Table.Td>
              <Table.Td>{t.phases}</Table.Td>
              <Table.Td c={t.added ? "teal" : "dimmed"}>{t.added}</Table.Td>
              <Table.Td c={t.updated ? "indigo" : "dimmed"}>{t.updated}</Table.Td>
              <Table.Td c={t.deleted ? "red" : "dimmed"}>{t.deleted}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Text size="xs" c="dimmed">
        Связи между задачами перестраиваются по столбцу «Зависит от». Шаблоны, которых нет в файле, и уже созданные проекты не меняются.
      </Text>
      <Group justify="flex-end">
        <Button variant="default" onClick={() => modals.closeAll()}>Отмена</Button>
        <Button loading={busy} disabled={!total && !res.templates!.some((t) => t.created)} onClick={async () => {
          setBusy(true);
          try {
            const r = await importXlsx(file, false);
            if (r.errors.length) throw new Error(r.errors.join("; "));
            notifyOk("Шаблоны загружены");
            modals.closeAll();
            onDone();
          } catch (e) {
            notifyError(e);
          } finally {
            setBusy(false);
          }
        }}>{total ? "Загрузить изменения" : "Изменений нет"}</Button>
      </Group>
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
        <Group gap="xs">
        <Button variant="default" onClick={() => api.download("/templates/export/", "Шаблоны ГПР.xlsx").catch(notifyError)}>
          Выгрузить в Excel
        </Button>
        <FileButton accept=".xlsx" onChange={async (f) => {
          if (!f) return;
          try {
            const res = await importXlsx(f, true);
            modals.open({ title: `Загрузка: ${f.name}`, size: "lg", children: <ImportPreview file={f} res={res} onDone={load} /> });
          } catch (e) {
            notifyError(e);
          }
        }}>
          {(props) => <Button {...props} variant="default">Загрузить из Excel</Button>}
        </FileButton>
        <Button onClick={() => modals.open({
          title: "Новый шаблон",
          children: <NewTemplate types={types} onDone={(t) => { modals.closeAll(); navigate(`/settings/templates/${t.id}`); }} />,
        })}>+ Шаблон</Button>
        </Group>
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
                <Table.Td fw={600} className="clickable" onClick={() => navigate(`/settings/templates/${t.id}`)}>{t.name}</Table.Td>
                <Table.Td>{t.project_type_name}</Table.Td>
                <Table.Td>{t.task_count}</Table.Td>
                <Table.Td>
                  <Badge color={t.version === 2 ? "indigo" : "gray"} variant="light" mr={4}>ver. {t.version}</Badge>
                  {t.is_draft && <Badge color="orange" variant="light" mr={4}>черновик</Badge>}
                  {!t.is_active && <Badge color="gray" variant="light">выключен</Badge>}
                  {!t.is_draft && t.is_active && <Badge color="teal" variant="light">действует</Badge>}
                </Table.Td>
                <Table.Td>{fmtDateTime(t.updated_at)}</Table.Td>
                <Table.Td>
                  <Group gap={4} justify="flex-end">
                    <Button size="compact-xs" variant="light" onClick={() => navigate(`/settings/templates/${t.id}`)}>Открыть</Button>
                    <Button size="compact-xs" variant="default" onClick={async () => {
                      try { const c = await api.post<Template>(`/templates/${t.id}/duplicate/`); navigate(`/settings/templates/${c.id}`); } catch (e) { notifyError(e); }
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
