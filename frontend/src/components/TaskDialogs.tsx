import { useState } from "react";
import {
  Alert,
  Button,
  Group,
  List,
  NumberInput,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import { DateInput } from "@mantine/dates";
import { modals } from "@mantine/modals";
import { api } from "../api";
import { fmtDate, iso } from "../lib";
import type { Impact, Phase, Task } from "../types";
import { notifyError, notifyOk } from "./common";

function ImpactView({ impact }: { impact: Impact }) {
  if (!impact.shifted) return <Alert color="teal">Другие задачи не сдвигаются — запас по срокам есть.</Alert>;
  return (
    <Alert color={impact.milestones.length ? "orange" : "blue"} title={`Сдвинется задач: ${impact.shifted}`}>
      {impact.milestones.length ? (
        <List size="sm">
          {impact.milestones.map((m) => (
            <List.Item key={m.task}>
              {m.name}: {fmtDate(m.from)} → {fmtDate(m.to)} (+{m.days} дн)
            </List.Item>
          ))}
        </List>
      ) : (
        <Text size="sm">Ключевые вехи не затронуты.</Text>
      )}
    </Alert>
  );
}

export function notifyImpact(impact?: Impact) {
  if (impact?.milestones.length) {
    notifyOk(`Сдвинуто задач: ${impact.shifted}. Вехи: ${impact.milestones.map((m) => `${m.name} +${m.days} дн`).join(", ")}`);
  }
}

/** Перенос прогноза: на N рабочих дней или на дату, с превью влияния на вехи. */
function ShiftForm({ task, onDone }: { task: Task; onDone: () => void }) {
  const [how, setHow] = useState<"shift" | "date">("shift");
  const [shift, setShift] = useState<number | string>(5);
  const [finish, setFinish] = useState<string | null>(task.forecast_finish);
  const [reason, setReason] = useState("");
  const [impact, setImpact] = useState<Impact | null>(null);
  const [busy, setBusy] = useState(false);
  const body = (dry: boolean) => ({
    ...(how === "shift" ? { shift: Number(shift) } : { finish: iso(finish) }),
    reason,
    dry_run: dry,
  });
  const run = async (dry: boolean) => {
    setBusy(true);
    try {
      const r = await api.post<{ impact: Impact }>(`/tasks/${task.id}/forecast/`, body(dry));
      if (dry) setImpact(r.impact);
      else {
        notifyOk("Прогноз изменён");
        notifyImpact(r.impact);
        modals.closeAll();
        onDone();
      }
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack>
      <Text size="sm">
        Сейчас: {fmtDate(task.forecast_start)} – {fmtDate(task.forecast_finish)} · план до {fmtDate(task.base_finish)}
      </Text>
      <SegmentedControl value={how} onChange={(v) => { setHow(v as "shift" | "date"); setImpact(null); }}
        data={[{ value: "shift", label: "Сдвинуть на N дней" }, { value: "date", label: "Новая дата окончания" }]} />
      {how === "shift" ? (
        <NumberInput label="Рабочих дней (минус — раньше)" value={shift} onChange={(v) => { setShift(v); setImpact(null); }} />
      ) : (
        <DateInput label="Окончание по прогнозу" valueFormat="DD.MM.YYYY" value={finish} onChange={(v) => { setFinish(v); setImpact(null); }} />
      )}
      <Textarea label="Причина переноса" placeholder="Что случилось и кто отвечает" value={reason}
        onChange={(e) => setReason(e.currentTarget.value)} autosize minRows={2} />
      {impact && <ImpactView impact={impact} />}
      <Group justify="flex-end">
        <Button variant="default" loading={busy} onClick={() => run(true)}>Проверить влияние</Button>
        <Button loading={busy} onClick={() => run(false)}>Сохранить</Button>
      </Group>
    </Stack>
  );
}

export const openShift = (task: Task, onDone: () => void) =>
  modals.open({ title: `Прогноз: ${task.name}`, size: "lg", children: <ShiftForm task={task} onDone={onDone} /> });

function BaselineForm({ task, draft, onDone }: { task: Task; draft: boolean; onDone: () => void }) {
  const [start, setStart] = useState<string | null>(task.base_start);
  const [finish, setFinish] = useState<string | null>(task.base_finish);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.post(`/tasks/${task.id}/baseline/`, { start: iso(start), finish: iso(finish), reason });
      notifyOk("План изменён");
      modals.closeAll();
      onDone();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack>
      {!draft && <Alert color="orange">График утверждён: изменение плана сохранится новой версией с причиной.</Alert>}
      <Group grow>
        <DateInput label="Начало (план)" valueFormat="DD.MM.YYYY" value={start} onChange={setStart} />
        <DateInput label="Окончание (план)" valueFormat="DD.MM.YYYY" value={finish} onChange={setFinish} />
      </Group>
      {!draft && <Textarea label="Причина изменения плана" value={reason} onChange={(e) => setReason(e.currentTarget.value)} />}
      <Group justify="flex-end"><Button loading={busy} onClick={save}>Сохранить</Button></Group>
    </Stack>
  );
}

export const openBaseline = (task: Task, draft: boolean, onDone: () => void) =>
  modals.open({ title: `План: ${task.name}`, children: <BaselineForm task={task} draft={draft} onDone={onDone} /> });

function CompleteForm({ task, onDone }: { task: Task; onDone: () => void }) {
  const [date, setDate] = useState<string | null>(iso(new Date()));
  return (
    <Stack>
      <Text size="sm">Дата факта (задним числом — только владелец проекта или директор).</Text>
      <DateInput valueFormat="DD.MM.YYYY" maxDate={new Date()} value={date} onChange={setDate} />
      <Group justify="flex-end">
        <Button onClick={async () => {
          try {
            const r = await api.post<{ impact: Impact }>(`/tasks/${task.id}/complete/`, { date: iso(date) });
            notifyImpact(r.impact);
            modals.closeAll();
            onDone();
          } catch (e) {
            notifyError(e);
          }
        }}>Отметить выполненной</Button>
      </Group>
    </Stack>
  );
}

export const openCompleteWithDate = (task: Task, onDone: () => void) =>
  modals.open({ title: task.name, children: <CompleteForm task={task} onDone={onDone} /> });

function AddTaskForm({ projectId, phases, tasks, onDone }: { projectId: number; phases: Phase[]; tasks: Task[]; onDone: () => void }) {
  const [phase, setPhase] = useState<string | null>(phases[0] ? String(phases[0].id) : null);
  const [after, setAfter] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [duration, setDuration] = useState<number | string>(5);
  const inPhase = tasks.filter((t) => String(t.phase) === phase && !t.is_deleted);
  return (
    <Stack>
      <Select label="Фаза" data={phases.map((p) => ({ value: String(p.id), label: p.name }))} value={phase} onChange={(v) => { setPhase(v); setAfter(null); }} />
      <TextInput label="Название задачи" value={name} onChange={(e) => setName(e.currentTarget.value)} required />
      <NumberInput label="Длительность, рабочих дней" min={1} value={duration} onChange={setDuration} />
      <Select label="Начать после задачи" clearable placeholder="С даты старта проекта"
        data={inPhase.map((t) => ({ value: String(t.id), label: `${t.code} ${t.name}`.trim() }))} value={after} onChange={setAfter} />
      <Group justify="flex-end">
        <Button onClick={async () => {
          try {
            await api.post("/tasks/add/", { project: projectId, phase, after, name, duration });
            notifyOk("Задача добавлена");
            modals.closeAll();
            onDone();
          } catch (e) {
            notifyError(e);
          }
        }}>Добавить</Button>
      </Group>
    </Stack>
  );
}

function RaiseForm({ task, onDone }: { task: Task; onDone: () => void }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Stack>
      <Text size="sm">Вопрос попадёт на доску тиров к руководителю отдела развития (Tier 2). Если он не решит — поднимет выше.</Text>
      <Textarea label="Что мешает и какое решение нужно" autosize minRows={3} value={q} onChange={(e) => setQ(e.currentTarget.value)} />
      <Group justify="flex-end">
        <Button disabled={!q.trim()} loading={busy} onClick={async () => {
          setBusy(true);
          try {
            await api.post("/escalations/raise/", { task: task.id, question: q });
            notifyOk("Вопрос вынесен на доску тиров");
            modals.closeAll();
            onDone();
          } catch (e) {
            notifyError(e);
          } finally {
            setBusy(false);
          }
        }}>Вынести</Button>
      </Group>
    </Stack>
  );
}

export const openRaise = (task: Task, onDone: () => void) =>
  modals.open({ title: `Вынести вопрос: ${task.name}`, children: <RaiseForm task={task} onDone={onDone} /> });

export const openAddTask = (projectId: number, phases: Phase[], tasks: Task[], onDone: () => void) =>
  modals.open({ title: "Новая задача в проекте", children: <AddTaskForm projectId={projectId} phases={phases} tasks={tasks} onDone={onDone} /> });
