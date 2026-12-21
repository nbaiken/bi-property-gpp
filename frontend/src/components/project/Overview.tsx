import { Badge, Card, Group, Progress, SimpleGrid, Stack, Table, Text, UnstyledButton } from "@mantine/core";
import { fmtDate, TASK_STATE } from "../../lib";
import type { ProjectDetail, ProjectPhoto, Task } from "../../types";
import { PhotoGallery } from "./PhotoGallery";
import { ProjectMap } from "./ProjectMap";
import { ECONOMY } from "./Stub";
import { FemMini } from "./FemSections";

const Cap = ({ children }: { children: React.ReactNode }) => <Text size="xs" fw={700} tt="uppercase" c="dimmed">{children}</Text>;

function Head({ title, link, onClick }: { title: string; link?: string; onClick?: () => void }) {
  return (
    <Group justify="space-between" mb="sm">
      <Cap>{title}</Cap>
      {link && <UnstyledButton onClick={onClick}><Text size="sm" fw={600} c="indigo">{link} →</Text></UnstyledButton>}
    </Group>
  );
}

/** «на N дн раньше» / «на N дн позже» / «в срок»: days > 0 — позже. */
function Shift({ days }: { days: number | null }) {
  if (days === null) return null;
  const [text, color] = days > 0 ? [`на ${days} дн позже`, "red"] : days < 0 ? [`на ${-days} дн раньше`, "teal"] : ["в срок", "teal"];
  return <Badge variant="light" color={color}>{text}</Badge>;
}

function DateCard({ cap, date, sub, days }: { cap: string; date: string | null; sub: string; days: number | null }) {
  return (
    <Card withBorder bg="gray.0" padding="sm">
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <Cap>{cap}</Cap>
        <Shift days={days} />
      </Group>
      <Text fz={22} fw={700} mt={4}>{fmtDate(date)}</Text>
      <Text size="xs" c="dimmed">{sub}</Text>
    </Card>
  );
}

const diff = (a: string | null, b: string | null) =>
  a && b ? Math.round((new Date(a).getTime() - new Date(b).getTime()) / 86400000) : null;

/** Первая страница карточки проекта: сроки, фото и карта, паспорт, КТ, ближайшие задачи, экономика. */
export function Overview({ p, userId, hasFem, passport, go, onProject, onPhotos }: {
  p: ProjectDetail; userId: number; hasFem: boolean; passport: React.ReactNode; go: (section: string) => void;
  onProject: (p: ProjectDetail) => void; onPhotos: (photos: ProjectPhoto[]) => void;
}) {
  const live = p.tasks.filter((t) => !t.is_deleted);
  const pct = p.tasks_total ? Math.round((p.tasks_done / p.tasks_total) * 100) : 0;
  const count = (s: Task["state"]) => live.filter((t) => t.state === s).length;
  const ms = p.roadmap.milestones;
  const keyCode = p.key_milestone?.split(" ")[0];
  // вторая карточка — последняя КТ (обычно ввод), если она не ключевая
  const last = [...ms].reverse().find((m) => m.code !== keyCode);
  const rank: Record<string, number> = { in_progress: 0, should_start: 1, planned: 2 };
  const next = live.filter((t) => !t.done)
    .sort((a, b) => rank[a.state] - rank[b.state] || (a.forecast_finish ?? "").localeCompare(b.forecast_finish ?? ""))
    .slice(0, 5);

  return (
    <Stack>
      <Card>
        <Group justify="space-between" mb={4}>
          <Cap>Выполнение ГПР</Cap>
          <Text size="xs" c="dimmed">данные на {fmtDate(new Date().toISOString())}</Text>
        </Group>
        <Group gap="sm" align="baseline">
          <Text fz={30} fw={700}>{pct}%</Text>
          <Text c="dimmed" size="sm">{p.tasks_done} из {p.tasks_total} задач · в работе {count("in_progress")} · пора начать {count("should_start")}</Text>
        </Group>
        <Progress value={pct} size="md" radius="xl" mt={8} />
        <SimpleGrid cols={{ base: 1, sm: 2 }} mt="md">
          <DateCard cap={`Ключевая веха · ${p.key_milestone ?? "не задана"}`} date={p.key_forecast}
            sub={p.gpp_deadline ? `срок ГПП ${fmtDate(p.gpp_deadline)}` : `план ${fmtDate(p.key_base)}`}
            days={p.gpp_deadline ? p.gpp_over_days : diff(p.key_forecast, p.key_base)} />
          {last && <DateCard cap={`Прогноз · ${last.code} ${last.name}`} date={last.forecast ?? last.base}
            sub={`план ${fmtDate(last.base)}`} days={diff(last.forecast, last.base)} />}
        </SimpleGrid>
      </Card>

      <SimpleGrid cols={{ base: 1, lg: 2 }}>
        <PhotoGallery p={p} userId={userId} onChanged={onPhotos} />
        <ProjectMap p={p} onSaved={onProject} />
      </SimpleGrid>

      {passport}

      <SimpleGrid cols={{ base: 1, lg: 2 }}>
        <Card>
          <Head title="Контрольные точки" link="График и КТ" onClick={() => go("gantt")} />
          {ms.length === 0 ? <Text size="sm" c="dimmed">В графике нет контрольных точек.</Text> : (
            <Table>
              <Table.Thead><Table.Tr><Table.Th>КТ</Table.Th><Table.Th>План</Table.Th><Table.Th>Прогноз</Table.Th><Table.Th>Откл.</Table.Th></Table.Tr></Table.Thead>
              <Table.Tbody>
                {ms.map((m) => (
                  <Table.Tr key={m.code}>
                    <Table.Td><Badge size="xs" mr={6}>{m.code}</Badge>{m.name}</Table.Td>
                    <Table.Td>{fmtDate(m.base)}</Table.Td>
                    <Table.Td>{fmtDate(m.forecast)}{m.done && <Text span size="xs" c="teal"> ✓</Text>}</Table.Td>
                    <Table.Td c={m.delay > 0 ? "red" : m.delay < 0 ? "teal" : undefined} fw={m.delay ? 600 : undefined}>
                      {m.delay > 0 ? `+${m.delay}` : m.delay < 0 ? `−${-m.delay}` : 0}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          )}
        </Card>
        <Card>
          <Head title="Ближайшие задачи" link="ГПР" onClick={() => go("gpr")} />
          {next.length === 0 ? <Text size="sm" c="dimmed">Открытых задач нет.</Text> : (
            <Table layout="fixed">
              <Table.Thead><Table.Tr><Table.Th>Задача</Table.Th><Table.Th w={100}>Срок</Table.Th><Table.Th w={130}>Статус</Table.Th></Table.Tr></Table.Thead>
              <Table.Tbody>
                {next.map((t) => (
                  <Table.Tr key={t.id}>
                    <Table.Td>{t.name}</Table.Td>
                    <Table.Td>{fmtDate(t.forecast_finish)}</Table.Td>
                    <Table.Td><Badge size="sm" maw="100%" variant={t.state === "in_progress" ? "filled" : "light"} color={TASK_STATE[t.state].color}>{TASK_STATE[t.state].label}</Badge></Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          )}
        </Card>
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, md: 3 }}>
        {ECONOMY.map((e) => (
          <Card key={e.key} className="clickable" onClick={() => go(e.key)}>
            <Group justify="space-between" mb={6}><Cap>{e.title}</Cap>{!hasFem && <Badge size="sm" variant="light" color="peach">скоро</Badge>}</Group>
            {hasFem ? <FemMini name={p.name} section={e.key} fallback={e.short} /> : <Text size="sm" c="dimmed">{e.short}</Text>}
          </Card>
        ))}
      </SimpleGrid>
    </Stack>
  );
}
