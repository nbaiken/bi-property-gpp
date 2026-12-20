import { useEffect, useState } from "react";
import { Badge, Button, Card, Group, Loader, Select, SimpleGrid, Stack, Text, TextInput, Title } from "@mantine/core";
import { modals } from "@mantine/modals";
import { useNavigate } from "react-router-dom";
import { api } from "../../api";
import { notifyError } from "../../components/common";
import type { Milestone, ProjectType } from "../../types";

const msLabel = (m: Milestone) => `${m.code} ${m.name}`;

function NewType({ ms, onDone }: { ms: Milestone[]; onDone: (t: ProjectType) => void }) {
  const [name, setName] = useState("");
  const [km, setKm] = useState<string | null>(null);
  return (
    <Stack>
      <TextInput label="Название" placeholder="Например, Школа" data-autofocus value={name} onChange={(e) => setName(e.currentTarget.value)} />
      <Select label="Веха для срока ГПП" description="С ней сравнивается срок ГПП: прогноз позже срока — «Выход за срок ГПП»"
        data={ms.map((m) => ({ value: String(m.id), label: msLabel(m) }))} value={km} onChange={setKm} clearable />
      <Text size="xs" c="dimmed">Поля паспорта возьмутся те, что есть у всех типов. Дальше их можно поменять внутри типа.</Text>
      <Button disabled={!name.trim()} onClick={async () => {
        try { onDone(await api.post<ProjectType>("/project-types/", { name: name.trim(), key_milestone: km ? Number(km) : null })); } catch (e) { notifyError(e); }
      }}>Создать и настроить</Button>
    </Stack>
  );
}

export default function TypesPage() {
  const navigate = useNavigate();
  const [ms, setMs] = useState<Milestone[]>([]);
  const [types, setTypes] = useState<ProjectType[] | null>(null);
  useEffect(() => {
    api.get<Milestone[]>("/milestones/").then(setMs).catch(notifyError);
    api.get<ProjectType[]>("/project-types/").then(setTypes).catch(notifyError);
  }, []);
  if (!types) return <Loader />;
  const msById = new Map(ms.map((m) => [m.id, m]));
  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Типы проектов</Title>
        <Button onClick={() => modals.open({
          title: "Новый тип проекта",
          children: <NewType ms={ms} onDone={(t) => { modals.closeAll(); navigate(`/settings/types/${t.id}`); }} />,
        })}>+ Тип проекта</Button>
      </Group>
      <Text size="sm" c="dimmed">
        Тип задаёт три вещи: веху для срока ГПП, поля паспорта и шаблоны графика. Откройте тип, чтобы настроить их.
      </Text>
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
        {types.map((t) => {
          const km = t.key_milestone ? msById.get(t.key_milestone) : undefined;
          return (
            <Card key={t.id} className="clickable" onClick={() => navigate(`/settings/types/${t.id}`)} withBorder>
              <Group justify="space-between" align="flex-start" wrap="nowrap">
                <div>
                  <Text fw={700} size="lg">{t.name}</Text>
                  {t.description && <Text size="sm" c="dimmed">{t.description}</Text>}
                </div>
                {!t.ready_templates && <Badge color="orange" variant="light">нет шаблона</Badge>}
              </Group>
              <Stack gap={2} mt="sm">
                <Text size="sm"><Text span c="dimmed">Веха для срока ГПП: </Text>{km ? msLabel(km) : "не выбрана"}</Text>
                <Text size="sm"><Text span c="dimmed">Полей в паспорте: </Text>{t.passport_fields.length}</Text>
                <Text size="sm"><Text span c="dimmed">Шаблонов: </Text>{t.template_count} · <Text span c="dimmed">Проектов: </Text>{t.project_count}</Text>
              </Stack>
            </Card>
          );
        })}
      </SimpleGrid>
    </Stack>
  );
}
