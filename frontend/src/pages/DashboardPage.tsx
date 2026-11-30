import { useEffect, useState } from "react";
import { Badge, Card, Group, SimpleGrid, Table, Text, Title } from "@mantine/core";
import { Calendar } from "@mantine/dates";
import { AreaChart } from "@mantine/charts";
import { getHealth } from "../api";

type Status = "loading" | "ok" | "error";

const stats = [
  { label: "Студенты", value: "1 248", diff: "+12%" },
  { label: "Активные курсы", value: "37", diff: "+3" },
  { label: "Завершаемость", value: "82%", diff: "+5%" },
  { label: "Доход, месяц", value: "₸ 4.6M", diff: "+8%" },
];

const enrollmentData = [
  { month: "Янв", Новые: 120, Активные: 880 },
  { month: "Фев", Новые: 160, Активные: 940 },
  { month: "Мар", Новые: 140, Активные: 1010 },
  { month: "Апр", Новые: 210, Активные: 1080 },
  { month: "Май", Новые: 190, Активные: 1160 },
  { month: "Июн", Новые: 240, Активные: 1248 },
];

const courses = [
  { name: "Data Science", students: 312, progress: "74%" },
  { name: "Frontend React", students: 268, progress: "81%" },
  { name: "Python Backend", students: 254, progress: "69%" },
  { name: "UI/UX Design", students: 198, progress: "88%" },
];

export default function DashboardPage() {
  const [status, setStatus] = useState<Status>("loading");

  useEffect(() => {
    getHealth()
      .then((data) => setStatus(data.status === "ok" ? "ok" : "error"))
      .catch(() => setStatus("error"));
  }, []);

  const healthBadge = {
    loading: <Badge color="gray">проверка…</Badge>,
    ok: <Badge color="teal">backend подключён</Badge>,
    error: <Badge color="red">backend недоступен</Badge>,
  }[status];

  return (
    <>
      <Group mb="md" justify="space-between">
        <Title order={2}>Дашборд</Title>
        {healthBadge}
      </Group>

      <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} mb="md">
        {stats.map((s) => (
          <Card key={s.label} withBorder padding="lg" radius="md">
            <Text size="xs" c="dimmed" tt="uppercase" fw={700}>
              {s.label}
            </Text>
            <Group align="flex-end" gap="xs" mt="xs">
              <Text size="xl" fw={700}>
                {s.value}
              </Text>
              <Text size="sm" c="teal" fw={600}>
                {s.diff}
              </Text>
            </Group>
          </Card>
        ))}
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, lg: 2 }} mb="md">
        <Card withBorder padding="lg" radius="md">
          <Text fw={600} mb="md">
            Динамика по студентам
          </Text>
          <AreaChart
            h={260}
            data={enrollmentData}
            dataKey="month"
            series={[
              { name: "Активные", color: "indigo.6" },
              { name: "Новые", color: "teal.6" },
            ]}
            curveType="natural"
            withLegend
          />
        </Card>

        <Card withBorder padding="lg" radius="md">
          <Text fw={600} mb="md">
            Календарь
          </Text>
          <Group justify="center">
            <Calendar />
          </Group>
        </Card>
      </SimpleGrid>

      <Card withBorder padding="lg" radius="md">
        <Text fw={600} mb="md">
          Курсы
        </Text>
        <Table striped highlightOnHover withTableBorder>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Курс</Table.Th>
              <Table.Th>Студентов</Table.Th>
              <Table.Th>Прогресс</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {courses.map((c) => (
              <Table.Tr key={c.name}>
                <Table.Td>{c.name}</Table.Td>
                <Table.Td>{c.students}</Table.Td>
                <Table.Td>
                  <Badge variant="light">{c.progress}</Badge>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Card>
    </>
  );
}
