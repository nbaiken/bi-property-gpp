import { useState } from "react";
import {
  Alert,
  Button,
  Group,
  List,
  NumberInput,
  Popover,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import { DateInput, DatePicker } from "@mantine/dates";
import { modals } from "@mantine/modals";
import { api } from "../api";
import { useAuth } from "../auth/AuthContext";
import { fmtDate, iso } from "../lib";
import type { Impact, Phase, Task } from "../types";
import { notifyError, notifyOk } from "./common";

/** «+5 дн» / «−3 дн» */
export const signedDays = (d: number) => `${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d)} дн`;

function ImpactView({ impact }: { impact: Impact }) {
  if (!impact.shifted) return <Alert color="teal">Другие задачи не сдвигаются.</Alert>;
  const later = impact.milestones.some((m) => m.days > 0);
  return (
    <Alert color={later ? "orange" : impact.milestones.length ? "teal" : "blue"} title={`Пересчитается задач: ${impact.shifted}`}>
      {impact.milestones.length ? (
        <List size="sm">
          {impact.milestones.map((m) => (
            <List.Item key={m.task}>
              {m.name}: {fmtDate(m.from)} → {fmtDate(m.to)} ({signedDays(m.days)})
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
    notifyOk(`Пересчитано задач: ${impact.shifted}. Вехи: ${impact.milestones.map((m) => `${m.name} ${signedDays(m.days)}`).join(", ")}`);
  }
}

type DateKind = "baseline" | "forecast" | "fact";

/** Ячейка даты: клик → календарь (+ причина) → сохранение и пересчёт. */
export function DateCell({ task, kind, field, editable, withReason, onDone }: {
  task: Task; kind: DateKind; field: "start" | "finish"; editable: boolean; withReason?: boolean; onDone: () => void;
}) {
  const value = kind === "baseline" ? task[`base_${field}`] : kind === "fact" ? task[`actual_${field}`] : task[`forecast_${field}`];
  const [opened, setOpened] = useState(false);
  const [date, setDate] = useState<string | null>(value);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const { user } = useAuth();
  const shown = value ? fmtDate(value) : kind === "fact" ? <Text span size="xs" c="dimmed">не указано</Text> : "—";
  if (!editable) return <>{shown}</>;
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ impact: Impact | null }>(`/tasks/${task.id}/${kind}/`, { [field]: iso(date), reason });
      notifyImpact(r.impact ?? undefined);
      setOpened(false);
      onDone();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  const clear = () => modals.openConfirmModal({
    title: `Стереть факт ${field === "start" ? "начала" : "окончания"} (${fmtDate(value)})?`,
    children: <Text size="sm">Задача вернётся в прежний статус, прогноз пересчитается. Запись останется в истории.</Text>,
    labels: { confirm: "Стереть", cancel: "Отмена" }, confirmProps: { color: "red" },
    onConfirm: async () => {
      try {
        const r = await api.post<{ impact: Impact | null }>(`/tasks/${task.id}/clear_fact/`, { field });
        notifyImpact(r.impact ?? undefined);
        setOpened(false);
        onDone();
      } catch (e) {
        notifyError(e);
      }
    },
  });
  return (
    <Popover opened={opened} onChange={setOpened} withinPortal trapFocus position="bottom" shadow="md">
      <Popover.Target>
        <Text span size="sm" className="clickable" style={{ borderBottom: "1px dashed var(--mantine-color-gray-5)" }}
          onClick={() => { setDate(value); setReason(""); setOpened((o) => !o); }}>{shown}</Text>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs">
          <DatePicker value={date} onChange={setDate} defaultDate={value ?? undefined} maxDate={kind === "fact" ? new Date() : undefined} />
          {withReason && <Textarea size="xs" placeholder="Причина изменения" value={reason} onChange={(e) => setReason(e.currentTarget.value)} />}
          <Group justify="flex-end" gap="xs">
            {kind === "fact" && value && user?.is_staff && (
              <Button size="xs" variant="subtle" color="red" mr="auto" onClick={clear}>Стереть</Button>
            )}
            <Button size="xs" variant="default" onClick={() => setOpened(false)}>Отмена</Button>
            <Button size="xs" loading={busy} disabled={!date || date === value} onClick={save}>Сохранить</Button>
          </Group>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

/** Перенос прогноза: на N рабочих дней или на дату, с превью влияния на вехи. */
function ShiftForm({ task, onDone }: { task: Task; onDone: () => void }) {
  const [how, setHow] = useState<"shift" | "date">("shift");
  const [shift, setShift] = useState<number | string>(5);
  const [start, setStart] = useState<string | null>(task.forecast_start);
  const [finish, setFinish] = useState<string | null>(task.forecast_finish);
  const [reason, setReason] = useState("");
  const [impact, setImpact] = useState<Impact | null>(null);
  const [busy, setBusy] = useState(false);
  // начало не меняли — сервер сам перенесёт задачу целиком, если срок раньше начала
  const startChanged = iso(start) !== iso(task.forecast_start);
  const body = (dry: boolean) => ({
    ...(how === "shift" ? { shift: Number(shift) } : { finish: iso(finish), ...(startChanged && { start: iso(start) }) }),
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
        data={[{ value: "shift", label: "Сдвинуть на N дней" }, { value: "date", label: "Новые даты" }]} />
      {how === "shift" ? (
        <NumberInput label="Рабочих дней (минус — раньше)" value={shift} onChange={(v) => { setShift(v); setImpact(null); }} />
      ) : (
        <Group grow>
          <DateInput label="Начало по прогнозу" valueFormat="DD.MM.YYYY" value={start} onChange={(v) => { setStart(v); setImpact(null); }} />
          <DateInput label="Окончание по прогнозу" valueFormat="DD.MM.YYYY" value={finish} onChange={(v) => { setFinish(v); setImpact(null); }} />
        </Group>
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
      const r = await api.post<{ impact: Impact }>(`/tasks/${task.id}/baseline/`, {
        ...(iso(start) !== iso(task.base_start) && { start: iso(start) }),
        finish: iso(finish),
        reason,
      });
      notifyOk("План изменён");
      notifyImpact(r.impact);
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

function StartForm({ task, onDone }: { task: Task; onDone: () => void }) {
  const [date, setDate] = useState<string | null>(iso(new Date()));
  return (
    <Stack>
      <Text size="sm">Когда фактически начали. Прогноз пересчитается: {task.duration} раб. дн. от этой даты.</Text>
      <DateInput valueFormat="DD.MM.YYYY" maxDate={new Date()} value={date} onChange={setDate} />
      <Group justify="flex-end">
        <Button onClick={async () => {
          try {
            const r = await api.post<{ impact: Impact }>(`/tasks/${task.id}/start/`, { date: iso(date) });
            notifyOk("Задача в работе, прогноз пересчитан");
            notifyImpact(r.impact);
            modals.closeAll();
            onDone();
          } catch (e) {
            notifyError(e);
          }
        }}>Взять в работу</Button>
      </Group>
    </Stack>
  );
}

export const openStartWithDate = (task: Task, onDone: () => void) =>
  modals.open({ title: task.name, children: <StartForm task={task} onDone={onDone} /> });

export const openCompleteWithDate = (task: Task, onDone: () => void) =>
  modals.open({ title: task.name, children: <CompleteForm task={task} onDone={onDone} /> });

function AddTaskForm({ projectId, phases, tasks, onDone }: { projectId: number; phases: Phase[]; tasks: Task[]; onDone: () => void }) {
  const [phase, setPhase] = useState<string | null>(null);
  const [after, setAfter] = useState<string | null>(null);
  const [then, setThen] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [duration, setDuration] = useState<number | string>(5);
  const byId = new Map(tasks.map((t) => [String(t.id), t]));
  const afterData = phases
    .map((p) => ({
      group: p.name,
      items: tasks.filter((t) => t.phase === p.id && !t.is_deleted)
        .map((t) => ({ value: String(t.id), label: `${t.code} ${t.name}`.trim() })),
    }))
    .filter((g) => g.items.length);
  return (
    <Stack>
      <TextInput label="Название задачи" value={name} onChange={(e) => setName(e.currentTarget.value)} required />
      <NumberInput label="Длительность, рабочих дней" min={1} value={duration} onChange={setDuration} />
      <Select label="Начать после задачи" clearable searchable placeholder="С даты старта проекта"
        description={after && byId.get(after)?.base_finish ? `По плану та задача кончается ${fmtDate(byId.get(after)!.base_finish)} — новая начнётся на следующий рабочий день` : undefined}
        data={afterData} value={after}
        onChange={(v) => {
          setAfter(v);
          const t = v && byId.get(v);
          if (!t) return;
          setPhase(String(t.phase)); // та же фаза — встанет сразу под ней
          const next = tasks.find((x) => !x.is_deleted && x.preds.some((l) => String(l.pred) === v && l.type === "FS"));
          setThen(next ? String(next.id) : null);
        }} />
      <Select label="Следующая задача" clearable searchable placeholder="Нет"
        description={then && after ? "Новая задача встанет между ними, следующая сдвинется по прогнозу" : "Какая задача должна начаться после новой"}
        data={afterData.map((g) => ({ ...g, items: g.items.filter((i) => i.value !== after) }))} value={then} onChange={setThen} />
      <Select label="Фаза" required description="В фазе предыдущей задачи — сразу под ней; в другой фазе — по дате начала"
        data={phases.map((p) => ({ value: String(p.id), label: p.name }))} value={phase} onChange={setPhase} />
      <Group justify="flex-end">
        <Button disabled={!phase || !name.trim()} onClick={async () => {
          try {
            await api.post("/tasks/add/", { project: projectId, phase, after, then, name, duration });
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
