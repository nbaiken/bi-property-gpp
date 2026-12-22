import { useEffect, useState } from "react";
import { Button, Card, Group, Loader, Stack, Text, Title } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { notifyError } from "../components/common";
import { fmtDateTime } from "../lib";
import type { Notice } from "../types";

export default function NotificationsPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<Notice[] | null>(null);
  const load = () =>
    api.get<{ items: Notice[] }>("/notifications/").then((r) => setItems(r.items)).catch(notifyError);
  useEffect(() => {
    load();
  }, []);
  if (!items) return <Loader />;
  return (
    <Stack maw={800}>
      <Group justify="space-between">
        <Title order={2}>Уведомления</Title>
        <Button variant="light" onClick={async () => { await api.post("/notifications/read/"); load(); }}>
          Отметить все прочитанными
        </Button>
      </Group>
      {items.map((n) => (
        <Card
          key={n.id}
          padding="sm"
          bg={n.is_read ? undefined : "indigo.0"}
          className={n.project ? "clickable" : undefined}
          onClick={async () => {
            if (!n.is_read) await api.post("/notifications/read/", { ids: [n.id] });
            if (n.project) navigate(`/projects/${n.project}`);
          }}
        >
          <Text size="sm" fw={n.is_read ? 400 : 600}>{n.text}</Text>
          <Text size="xs" c="dimmed">{fmtDateTime(n.created_at)}</Text>
        </Card>
      ))}
      {!items.length && <Text c="dimmed">Уведомлений нет.</Text>}
    </Stack>
  );
}
