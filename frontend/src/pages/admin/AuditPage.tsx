import { useEffect, useState } from "react";
import { Anchor, Card, Loader, Stack, Table, TextInput, Title } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import { api } from "../../api";
import { notifyError } from "../../components/common";
import { fmtDateTime } from "../../lib";
import type { Change } from "../../types";

export default function AuditPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<Change[] | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => { api.get<Change[]>("/audit/").then(setRows).catch(notifyError); }, []);
  if (!rows) return <Loader />;
  const list = rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q.toLowerCase()));
  return (
    <Stack>
      <Title order={2}>Журнал действий</Title>
      <TextInput placeholder="Поиск по журналу" value={q} onChange={(e) => setQ(e.currentTarget.value)} w={340} />
      <Card>
        <Table.ScrollContainer minWidth={900}>
          <Table fz="sm">
            <Table.Thead>
              <Table.Tr><Table.Th>Когда</Table.Th><Table.Th>Кто</Table.Th><Table.Th>Проект</Table.Th><Table.Th>Действие</Table.Th><Table.Th>Детали</Table.Th><Table.Th>Причина</Table.Th></Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {list.map((r) => (
                <Table.Tr key={r.id}>
                  <Table.Td>{fmtDateTime(r.created_at)}</Table.Td>
                  <Table.Td>{r.user_name ?? "система"}</Table.Td>
                  <Table.Td>{r.project ? <Anchor size="sm" onClick={() => navigate(`/projects/${r.project}`)}>{r.project_name}</Anchor> : "—"}</Table.Td>
                  <Table.Td>{r.action}{r.task_name ? ` · ${r.task_name}` : ""}</Table.Td>
                  <Table.Td style={{ whiteSpace: "normal" }}>{r.details}</Table.Td>
                  <Table.Td style={{ whiteSpace: "normal" }}>{r.reason}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Card>
    </Stack>
  );
}
