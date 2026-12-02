import { useCallback, useEffect, useState } from "react";
import { ActionIcon, Alert, Badge, Button, Card, Group, Loader, Select, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { modals } from "@mantine/modals";
import { api } from "../../api";
import { notifyError, notifyOk, PersonSelect } from "../../components/common";
import { ROLE } from "../../lib";
import type { Named } from "../../types";

interface Member { id: number; level: number; user: number; user_name: string; user_role: string | null; directorate: number | null; directorate_name: string | null }

const LEVELS = [2, 3, 4, 5];
const COLOR: Record<number, string> = { 2: "yellow", 3: "orange", 4: "red", 5: "grape" };

function AddForm({ level, dirs, onDone }: { level: number; dirs: Named[]; onDone: () => void }) {
  const [user, setUser] = useState<number | null>(null);
  const [dir, setDir] = useState<string | null>(null);
  return (
    <Group align="flex-end" gap="xs" wrap="nowrap">
      <PersonSelect value={user} onChange={setUser} placeholder="Сотрудник" size="xs" w={240} />
      <Select size="xs" w={150} placeholder="Все управления" clearable value={dir} onChange={setDir}
        data={dirs.map((d) => ({ value: String(d.id), label: d.name }))} />
      <Button size="xs" disabled={!user} onClick={async () => {
        try {
          await api.post("/tier-members/", { level, user, directorate: dir ? Number(dir) : null });
          notifyOk(`Добавлен на Tier ${level}`);
          onDone();
        } catch (e) {
          notifyError(e, "Не удалось добавить (уже есть?)");
        }
      }}>Добавить</Button>
    </Group>
  );
}

/** Админка «Тиры: доступ» — кто решает вопросы на каждом уровне доски тиров. */
export default function TierAccessPage() {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [dirs, setDirs] = useState<Named[]>([]);
  const load = useCallback(() => api.get<Member[]>("/tier-members/").then(setMembers).catch(notifyError), []);
  useEffect(() => {
    load();
    api.get<Named[]>("/directorates/").then(setDirs).catch(() => {});
  }, [load]);
  if (!members) return <Loader />;

  return (
    <Stack>
      <Title order={2}>Тиры: доступ</Title>
      <Alert color="indigo" py="xs">
        Кто решает вопросы на каждом уровне доски тиров. Человек видит свой тир (может решать, поднимать, ставить на стоп)
        и следующий — только просмотр. Область: все управления или одно. Tier 2 по своим проектам владелец проекта получает
        автоматически, добавлять его не нужно.
      </Alert>
      <SimpleGrid cols={{ base: 1, lg: 2 }}>
        {LEVELS.map((l) => {
          const list = members.filter((m) => m.level === l);
          return (
            <Card key={l}>
              <Group justify="space-between" mb="xs">
                <Badge color={COLOR[l]} variant="filled" size="lg">Tier {l}</Badge>
                <Text size="sm" c="dimmed">{list.length ? `людей: ${list.length}` : l === 2 ? "только владельцы проектов" : "никого"}</Text>
              </Group>
              <Stack gap={6} mb="sm">
                {list.map((m) => (
                  <Group key={m.id} justify="space-between" wrap="nowrap">
                    <div>
                      <Text size="sm" fw={600}>{m.user_name}</Text>
                      <Text size="xs" c="dimmed">
                        {m.directorate_name ?? "все управления"}{m.user_role ? ` · ${ROLE[m.user_role as keyof typeof ROLE] ?? m.user_role}` : ""}
                      </Text>
                    </div>
                    <ActionIcon variant="subtle" color="red" aria-label="Убрать доступ" onClick={() => modals.openConfirmModal({
                      title: `Убрать ${m.user_name} с Tier ${l}?`,
                      children: <Text size="sm">Открытые вопросы этого уровня он больше не увидит и не сможет решать.</Text>,
                      onConfirm: async () => { try { await api.del(`/tier-members/${m.id}/`); load(); } catch (e) { notifyError(e); } },
                    })}>✕</ActionIcon>
                  </Group>
                ))}
              </Stack>
              <AddForm level={l} dirs={dirs} onDone={load} />
            </Card>
          );
        })}
      </SimpleGrid>
    </Stack>
  );
}
