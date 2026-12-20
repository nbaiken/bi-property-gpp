import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Group,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  Stepper,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { DateInput } from "@mantine/dates";
import { useNavigate } from "react-router-dom";
import { api, hasPerm } from "../api";
import { useAuth } from "../auth/AuthContext";
import { notifyError, PersonSelect, HScroll } from "../components/common";
import { fmtDate, iso } from "../lib";
import type { City, ProjectDetail, ProjectType, Template } from "../types";

interface PreviewRow {
  template_task: number;
  phase: string;
  code: string;
  name: string;
  duration: number;
  milestone: string | null;
  start: string;
  finish: string;
}

interface TeamRow {
  function: number;
  function_name: string;
  tasks: number;
  user: number | null;
}

export default function NewProjectPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [types, setTypes] = useState<ProjectType[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [f, setF] = useState({
    type: null as string | null, template: null as string | null, name: "", city: null as string | null,
    owner: (hasPerm(user, "project_create") ? user!.id : null) as number | null, gpp: null as string | null,
    area: "" as number | string, volume: "" as number | string,
  });
  const [start, setStart] = useState<string | null>(null);
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [overrides, setOverrides] = useState<Record<number, [string, string]>>({});
  const [busy, setBusy] = useState(false);
  const [team, setTeam] = useState<TeamRow[]>([]);

  const loadTeam = async () => {
    try {
      setTeam(await api.post<TeamRow[]>(`/templates/${f.template}/team/`, { city: Number(f.city), owner: f.owner }));
      setStep(1);
    } catch (e) {
      notifyError(e);
    }
  };

  useEffect(() => {
    api.get<ProjectType[]>("/project-types/").then(setTypes).catch(notifyError);
    api.get<Template[]>("/templates/").then(setTemplates).catch(notifyError);
    api.get<City[]>("/cities/").then(setCities).catch(notifyError);
  }, []);
  const tpls = templates.filter((t) => String(t.project_type) === f.type && t.is_active && t.version === 2); // ver. 1 — только для старых проектов
  useEffect(() => {
    if (tpls.length && !tpls.some((t) => String(t.id) === f.template)) setF((x) => ({ ...x, template: String(tpls[0].id) }));
  }, [f.type, templates]); // eslint-disable-line react-hooks/exhaustive-deps

  const preview = async () => {
    if (!start || !f.template) return;
    try {
      setRows(await api.post<PreviewRow[]>(`/templates/${f.template}/preview/`, { start_date: iso(start) }));
      setOverrides({});
      setStep(3);
    } catch (e) {
      notifyError(e);
    }
  };
  const row = (r: PreviewRow) => overrides[r.template_task] ?? [r.start, r.finish];
  const end = useMemo(() => rows.reduce((m, r) => (row(r)[1] > m ? row(r)[1] : m), ""), [rows, overrides]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (approve: boolean) => {
    setBusy(true);
    try {
      const p = await api.post<ProjectDetail>("/projects/", {
        template: Number(f.template), name: f.name, city: Number(f.city), owner: f.owner, start_date: iso(start),
        gpp_deadline: iso(f.gpp), area_m2: f.area || null, volume_bn: f.volume || null, overrides, approve,
        team: Object.fromEntries(team.map((r) => [r.function, r.user])),
      });
      navigate(`/projects/${p.id}`);
    } catch (e) {
      notifyError(e, "Не удалось создать проект");
    } finally {
      setBusy(false);
    }
  };

  const step1ok = f.type && f.template && f.name.trim() && f.city && f.owner;
  // точное право проверит сервер; здесь — чтобы не показывать заведомо недоступную кнопку
  const canApprove = user?.perms?.plan_manage === "all" || user?.perms?.plan_manage === "directorate" || (user?.id === f.owner && hasPerm(user, "plan_manage"));

  return (
    <Stack>
      <Title order={2}>Новый проект</Title>
      <Stepper active={step} onStepClick={(s) => s < step && setStep(s)}>
        <Stepper.Step label="Проект" description="тип, город, владелец">
          <Card mt="md">
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <Select label="Тип проекта" required data={types.map((t) => ({ value: String(t.id), label: t.name }))}
                value={f.type} onChange={(v) => setF({ ...f, type: v })} />
              <Select label="Шаблон" required data={tpls.map((t) => ({ value: String(t.id), label: `${t.name}${t.is_draft ? " (черновик)" : ""}` }))}
                value={f.template} onChange={(v) => setF({ ...f, template: v })} disabled={!f.type}
                error={f.type && !tpls.length ? "У этого типа нет шаблона — заведите его в «Шаблоны»" : undefined} />
              <TextInput label="Название" required value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} />
              <Select label="Город" required data={cities.map((c) => ({ value: String(c.id), label: `${c.name} · ${c.directorate_name}` }))}
                value={f.city} onChange={(v) => setF({ ...f, city: v })} />
              <PersonSelect label="Владелец проекта" required owners
                value={f.owner} onChange={(v) => setF({ ...f, owner: v })} />
              <DateInput label="Срок ГПП (необязательно)" valueFormat="DD.MM.YYYY" clearable value={f.gpp} onChange={(v) => setF({ ...f, gpp: v })} />
              <NumberInput label="Площадь, м²" value={f.area} onChange={(v) => setF({ ...f, area: v })} thousandSeparator=" " />
              <NumberInput label="Потенциал, млрд ₸" value={f.volume} onChange={(v) => setF({ ...f, volume: v })} decimalScale={2} />
            </SimpleGrid>
            <Group justify="flex-end" mt="md"><Button disabled={!step1ok} onClick={loadTeam}>Далее</Button></Group>
          </Card>
        </Stepper.Step>

        <Stepper.Step label="Команда" description="кто по каким ролям">
          <Card mt="md" maw={720}>
            <Text size="sm" c="dimmed" mb="sm">
              Подобрано автоматически: единственный по роли → из управления проекта → у кого меньше открытых задач → владелец. Можно поменять.
            </Text>
            <Table verticalSpacing={6}>
              <Table.Thead><Table.Tr><Table.Th>Роль</Table.Th><Table.Th>Задач</Table.Th><Table.Th>Исполнитель</Table.Th></Table.Tr></Table.Thead>
              <Table.Tbody>
                {team.map((r, i) => (
                  <Table.Tr key={r.function}>
                    <Table.Td fw={500}>{r.function_name}</Table.Td>
                    <Table.Td>{r.tasks}</Table.Td>
                    <Table.Td>
                      <PersonSelect value={r.user} functionId={r.function}
                        onChange={(v) => setTeam(team.map((x, j) => (j === i ? { ...x, user: v } : x)))} />
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            {!team.length && <Text size="sm" c="dimmed">В шаблоне не указаны роли у задач.</Text>}
            <Group justify="flex-end" mt="md">
              <Button variant="default" onClick={() => setStep(0)}>Назад</Button>
              <Button onClick={() => setStep(2)}>Далее</Button>
            </Group>
          </Card>
        </Stepper.Step>

        <Stepper.Step label="Дата старта" description="остальное посчитается">
          <Card mt="md" maw={420}>
            <DateInput label="Дата старта проекта" required valueFormat="DD.MM.YYYY" value={start} onChange={setStart} />
            <Text size="xs" c="dimmed" mt="xs">Сроки считаются в рабочих днях с учётом праздников РК, по длительностям и связям шаблона.</Text>
            <Group justify="flex-end" mt="md">
              <Button variant="default" onClick={() => setStep(1)}>Назад</Button>
              <Button disabled={!start} onClick={preview}>Рассчитать график</Button>
            </Group>
          </Card>
        </Stepper.Step>

        <Stepper.Step label="График" description="проверить и поправить">
          <Card mt="md">
            <Group justify="space-between" mb="sm">
              <Text>Задач: {rows.length} · старт {fmtDate(iso(start))} · окончание {fmtDate(end)}</Text>
              <Group>
                <Button variant="default" onClick={() => setStep(2)}>Назад</Button>
                <Button variant="light" loading={busy} onClick={() => save(false)}>Сохранить черновик</Button>
                {canApprove && <Button loading={busy} onClick={() => save(true)}>Создать и утвердить</Button>}
              </Group>
            </Group>
            {!canApprove && <Alert mb="sm" color="indigo">Проект сохранится черновиком — график утверждает владелец проекта.</Alert>}
            <HScroll minWidth={800}>
              <Table fz="sm" verticalSpacing={4}>
                <Table.Thead>
                  <Table.Tr><Table.Th>Фаза</Table.Th><Table.Th>Задача</Table.Th><Table.Th>Дн.</Table.Th><Table.Th>Начало</Table.Th><Table.Th>Окончание</Table.Th></Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {rows.map((r) => {
                    const [s, e] = row(r);
                    const set = (i: 0 | 1, v: string | null) => v && setOverrides({ ...overrides, [r.template_task]: i ? [s, iso(v)!] : [iso(v)!, e] });
                    return (
                      <Table.Tr key={r.template_task}>
                        <Table.Td c="dimmed">{r.phase}</Table.Td>
                        <Table.Td fw={r.milestone ? 700 : 400}>{r.milestone ? `${r.milestone} · ` : ""}{r.name}</Table.Td>
                        <Table.Td>{r.duration}</Table.Td>
                        <Table.Td><DateInput size="xs" w={130} valueFormat="DD.MM.YYYY" value={s} onChange={(v) => set(0, v)} /></Table.Td>
                        <Table.Td><DateInput size="xs" w={130} valueFormat="DD.MM.YYYY" value={e} onChange={(v) => set(1, v)} /></Table.Td>
                      </Table.Tr>
                    );
                  })}
                </Table.Tbody>
              </Table>
            </HScroll>
          </Card>
        </Stepper.Step>
      </Stepper>
    </Stack>
  );
}
