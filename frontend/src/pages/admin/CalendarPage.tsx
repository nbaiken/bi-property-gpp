import { useCallback, useEffect, useState } from "react";
import { ActionIcon, Button, Card, Group, Select, Stack, Switch, Table, Text, TextInput, Title } from "@mantine/core";
import { DateInput } from "@mantine/dates";
import dayjs from "dayjs";
import { api } from "../../api";
import { notifyError, notifyOk } from "../../components/common";
import { iso } from "../../lib";

interface Day { id: number; date: string; is_working: boolean; note: string }

/** Исключения из правила «пн–пт рабочие»: праздники РК и перенесённые рабочие дни. */
export default function CalendarPage() {
  const [year, setYear] = useState(String(dayjs().year()));
  const [days, setDays] = useState<Day[]>([]);
  const [d, setD] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [note, setNote] = useState("");
  const load = useCallback(() => api.get<Day[]>(`/calendar/?year=${year}`).then(setDays).catch(notifyError), [year]);
  useEffect(() => { load(); }, [load]);
  const years = Array.from({ length: 9 }, (_, i) => String(2024 + i));
  return (
    <Stack maw={800}>
      <Title order={2}>Производственный календарь</Title>
      <Text size="sm" c="dimmed">
        По умолчанию рабочие дни — понедельник–пятница. Здесь праздники РК и переносы выходных:
        выходной в будний день или рабочая суббота. Сроки всех новых расчётов учитывают этот календарь.
      </Text>
      <Card>
        <Group align="flex-end">
          <DateInput label="Дата" valueFormat="DD.MM.YYYY" value={d} onChange={setD} w={150} />
          <TextInput label="Примечание" value={note} onChange={(e) => setNote(e.currentTarget.value)} w={260} />
          <Switch label="Рабочий день" checked={working} onChange={(e) => setWorking(e.currentTarget.checked)} mb={8} />
          <Button disabled={!d} onClick={async () => {
            try { await api.post("/calendar/", { date: iso(d), is_working: working, note }); notifyOk("Добавлено"); setD(null); setNote(""); load(); } catch (e) { notifyError(e); }
          }}>Добавить</Button>
        </Group>
      </Card>
      <Card>
        <Group mb="sm"><Select data={years} value={year} onChange={(v) => v && setYear(v)} w={110} /></Group>
        <Table fz="sm">
          <Table.Tbody>
            {days.map((x) => (
              <Table.Tr key={x.id}>
                <Table.Td>{dayjs(x.date).format("DD.MM.YYYY, dd")}</Table.Td>
                <Table.Td c={x.is_working ? "teal" : "red"}>{x.is_working ? "рабочий" : "выходной"}</Table.Td>
                <Table.Td>{x.note}</Table.Td>
                <Table.Td w={40}>
                  <ActionIcon variant="subtle" color="red" aria-label="Удалить" onClick={async () => { await api.del(`/calendar/${x.id}/`); load(); }}>✕</ActionIcon>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Card>
    </Stack>
  );
}
