import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  Grid,
  Group,
  Loader,
  NavLink,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { modals } from "@mantine/modals";
import { api } from "../../api";
import { notifyError, notifyOk } from "../../components/common";

interface Perm { key: string; group: string; label: string; options: { value: string; label: string }[] }
interface AccessRole {
  id: number; code: string; name: string; permissions: Record<string, string>;
  tier_level: number | null; tier_by_directorate: boolean; is_system: boolean; users_count: number;
}

/** Конструктор ролей: права с уровнями доступа и тир на доске тиров. */
export default function RolesPage() {
  const [roles, setRoles] = useState<AccessRole[] | null>(null);
  const [catalog, setCatalog] = useState<Perm[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [draft, setDraft] = useState<AccessRole | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get<AccessRole[]>("/roles/").then((r) => {
    setRoles(r);
    setSel((s) => s ?? r[0]?.id ?? null);
  }).catch(notifyError), []);
  useEffect(() => {
    load();
    api.get<Perm[]>("/roles/catalog/").then(setCatalog).catch(notifyError);
  }, [load]);
  useEffect(() => {
    const r = roles?.find((x) => x.id === sel);
    setDraft(r ? { ...r, permissions: { ...r.permissions } } : null);
  }, [sel, roles]);
  if (!roles) return <Loader />;

  const dirty = draft && JSON.stringify(draft) !== JSON.stringify(roles.find((x) => x.id === draft.id));
  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      await api.patch(`/roles/${draft.id}/`, {
        name: draft.name, permissions: draft.permissions, tier_level: draft.tier_level, tier_by_directorate: draft.tier_by_directorate,
      });
      notifyOk("Роль сохранена — права действуют сразу");
      load();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  const create = async () => {
    try {
      const r = await api.post<AccessRole>("/roles/", { name: "Новая роль", permissions: { projects_view: "all" } });
      await load();
      setSel(r.id);
    } catch (e) {
      notifyError(e);
    }
  };
  const remove = () => draft && modals.openConfirmModal({
    title: `Удалить роль «${draft.name}»?`,
    onConfirm: async () => {
      try { await api.del(`/roles/${draft.id}/`); setSel(null); load(); } catch (e) { notifyError(e); }
    },
  });

  const groups = [...new Set(catalog.map((p) => p.group))];
  return (
    <Stack>
      <Title order={2}>Роли и права</Title>
      <Alert color="indigo" py="xs">
        Создайте роль и настройте, что она может. Области: <b>владелец</b> — свои проекты, где человек владелец;
        <b> команда проекта</b> — владелец или менеджер; <b>своё управление</b>; <b>все</b>. Галочка «Администратор» у
        пользователя даёт все права независимо от роли. Конкретных людей на тиры можно добавить и в «Тиры: доступ».
      </Alert>
      <Grid>
        <Grid.Col span={{ base: 12, md: 3 }}>
          <Card padding="xs">
            {roles.map((r) => (
              <NavLink key={r.id} active={r.id === sel} onClick={() => setSel(r.id)} label={r.name}
                description={`${r.users_count} польз.${r.tier_level ? ` · Tier ${r.tier_level}` : ""}`}
                rightSection={r.is_system ? <Badge size="xs" variant="light" color="gray">базовая</Badge> : null} />
            ))}
            <Button variant="light" fullWidth mt="xs" onClick={create}>+ Новая роль</Button>
          </Card>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 9 }}>
          {draft && (
            <Card>
              <Group justify="space-between" align="flex-end" mb="md">
                <TextInput label="Название роли" w={360} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })} />
                <Group gap="xs">
                  {!draft.is_system && <Button variant="subtle" color="red" onClick={remove}>Удалить</Button>}
                  <Button loading={busy} disabled={!dirty || !draft.name.trim()} onClick={save}>Сохранить</Button>
                </Group>
              </Group>

              <Text fw={700} size="sm" mb={4}>Доска тиров</Text>
              <Group mb="md" gap="md">
                <Select w={160} label="Тир роли" value={draft.tier_level ? String(draft.tier_level) : "0"}
                  data={[{ value: "0", label: "нет" }, ...[2, 3, 4, 5].map((l) => ({ value: String(l), label: `Tier ${l}` }))]}
                  onChange={(v) => setDraft({ ...draft, tier_level: v && v !== "0" ? Number(v) : null })} />
                <Switch mt={22} label="Только по своему управлению" disabled={!draft.tier_level} checked={draft.tier_by_directorate}
                  onChange={(e) => setDraft({ ...draft, tier_by_directorate: e.currentTarget.checked })} />
              </Group>

              {groups.map((g) => (
                <div key={g}>
                  <Text fw={700} size="sm" mt="md" mb={4}>{g}</Text>
                  <Table verticalSpacing={6} fz="sm">
                    <Table.Tbody>
                      {catalog.filter((p) => p.group === g).map((p) => (
                        <Table.Tr key={p.key}>
                          <Table.Td w="40%">{p.label}</Table.Td>
                          <Table.Td>
                            {p.options.length > 3 ? (
                              <Select size="xs" w={260} allowDeselect={false} value={draft.permissions[p.key] ?? p.options[0].value}
                                data={p.options.map((o) => ({ value: o.value, label: o.label }))}
                                onChange={(v) => v && setDraft({ ...draft, permissions: { ...draft.permissions, [p.key]: v } })} />
                            ) : (
                              <SegmentedControl size="xs" value={draft.permissions[p.key] ?? p.options[0].value}
                                data={p.options.map((o) => ({ value: o.value, label: o.label }))}
                                onChange={(v) => setDraft({ ...draft, permissions: { ...draft.permissions, [p.key]: v } })} />
                            )}
                          </Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                </div>
              ))}
            </Card>
          )}
        </Grid.Col>
      </Grid>
    </Stack>
  );
}
