import { useEffect, useState } from "react";
import { ActionIcon, Button, Group, Stack, Table, Text, Title, Tooltip } from "@mantine/core";
import { api } from "../../api";
import { notifyError, notifyOk } from "../../components/common";
import type { ProjectRow } from "../../types";

/** Порядок проектов компании: ★ приоритетные сверху, остальные — по перетаскиванию. */
export default function PriorityPage() {
  const [rows, setRows] = useState<ProjectRow[]>([]);
  const [drag, setDrag] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const load = () => api.get<ProjectRow[]>("/projects/").then((r) => { setRows(r); setDirty(false); }).catch(notifyError);
  useEffect(() => { load(); }, []);

  // ★ всегда держим блоком сверху, чтобы порядок на экране совпадал с сохранённым
  const update = (next: ProjectRow[]) => {
    setRows([...next.filter((p) => p.is_priority), ...next.filter((p) => !p.is_priority)]);
    setDirty(true);
  };
  const drop = (to: number) => {
    if (drag === null || drag === to) return;
    const next = [...rows];
    const [moved] = next.splice(drag, 1);
    next.splice(to, 0, moved);
    setDrag(null);
    update(next);
  };
  const save = async () => {
    try {
      await api.post("/projects/priority/", { order: rows.map((p) => p.id), priority: rows.filter((p) => p.is_priority).map((p) => p.id) });
      notifyOk("Порядок сохранён");
      load();
    } catch (e) {
      notifyError(e);
    }
  };

  return (
    <Stack>
      <Group justify="space-between">
        <div>
          <Title order={2}>Приоритет проектов</Title>
          <Text size="sm" c="dimmed">Перетащите строки. ★ — приоритетный, такие проекты идут первыми на дашборде, в реестре и рабочем месте.</Text>
        </div>
        <Group>
          {dirty && <Button variant="default" onClick={load}>Отменить</Button>}
          <Button disabled={!dirty} onClick={save}>Сохранить</Button>
        </Group>
      </Group>
      <Table withTableBorder verticalSpacing={6} maw={900}>
        <Table.Thead><Table.Tr><Table.Th w={40} /><Table.Th w={50}>№</Table.Th><Table.Th w={50} /><Table.Th>Проект</Table.Th><Table.Th>Город</Table.Th></Table.Tr></Table.Thead>
        <Table.Tbody>
          {rows.map((p, i) => (
            <Table.Tr key={p.id} draggable onDragStart={(e) => { e.dataTransfer.setData("text/plain", String(p.id)); setDrag(i); }} onDragEnd={() => setDrag(null)} onDragOver={(e) => e.preventDefault()} onDrop={() => drop(i)}
              style={{ cursor: "grab", opacity: drag === i ? 0.4 : 1 }}>
              <Table.Td c="dimmed">⋮⋮</Table.Td>
              <Table.Td>{i + 1}</Table.Td>
              <Table.Td>
                <Tooltip label={p.is_priority ? "Снять приоритет" : "Сделать приоритетным"}>
                  <ActionIcon variant="subtle" color="yellow" aria-label="Приоритет"
                    onClick={() => update(rows.map((x) => (x.id === p.id ? { ...x, is_priority: !x.is_priority } : x)))}>
                    {p.is_priority ? "★" : "☆"}
                  </ActionIcon>
                </Tooltip>
              </Table.Td>
              <Table.Td fw={p.is_priority ? 700 : 500}>{p.name}</Table.Td>
              <Table.Td c="dimmed">{p.city}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Stack>
  );
}
