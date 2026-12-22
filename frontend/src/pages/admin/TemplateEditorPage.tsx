import { useCallback, useEffect, useState } from "react";
import {
  ActionIcon,
  Badge,
  Button,
  Card,
  ColorInput,
  Group,
  Loader,
  NumberInput,
  Select,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { DateInput } from "@mantine/dates";
import { modals } from "@mantine/modals";
import { TaskGantt, type GanttTask } from "../../components/TaskGantt";
import { useParams } from "react-router-dom";
import { api } from "../../api";
import { HScroll, notifyError, notifyOk } from "../../components/common";
import { fmtDate, iso } from "../../lib";
import type { Link, Milestone, Named, Template, TemplatePhase, TemplateTask } from "../../types";

const LINK_KIND: Record<Link["type"], string> = { FS: "после", SS: "параллельно", FF: "окончить вместе", SF: "окончить до начала" };
const LINK_LABEL = (l: Link) => `${LINK_KIND[l.type]}${l.lag ? ` ${l.lag > 0 ? "+" : ""}${l.lag} дн` : ""}`;

function LinkForm({ task, all, link, onDone }: { task: TemplateTask; all: TemplateTask[]; link?: Link; onDone: () => void }) {
  const [pred, setPred] = useState<string | null>(link ? String(link.pred) : null);
  const [type, setType] = useState<string>(link?.type ?? "FS");
  const [lag, setLag] = useState<number | string>(link?.lag ?? 0);
  return (
    <Stack>
      <Select label="Предыдущая задача" searchable disabled={!!link} value={pred} onChange={setPred}
        data={all.filter((t) => t.id !== task.id).map((t) => ({ value: String(t.id), label: `${t.code} ${t.name}`.trim() }))} />
      <Select label="Тип связи" value={type} onChange={(v) => v && setType(v)} data={[
        { value: "FS", label: "Строго после окончания" },
        { value: "SS", label: "Параллельно — от начала предыдущей" },
        { value: "FF", label: "Окончание к окончанию — закончить не раньше предыдущей" },
        { value: "SF", label: "Начало к окончанию — закончить к началу предыдущей" },
      ]} />
      <NumberInput label="Сдвиг, рабочих дней" description="Плюс — пауза, минус — нахлёст (например, −5: начать за 5 дней до конца предыдущей)" value={lag} onChange={setLag} />
      <Group justify="space-between">
        {link ? <Button color="red" variant="subtle" onClick={async () => { await api.del(`/template-links/${link.id}/`); modals.closeAll(); onDone(); }}>Удалить связь</Button> : <span />}
        <Button disabled={!pred} onClick={async () => {
          try {
            const body = { pred: Number(pred), succ: task.id, type, lag: Number(lag) || 0 };
            if (link) await api.patch(`/template-links/${link.id}/`, body); else await api.post("/template-links/", body);
            modals.closeAll();
            onDone();
          } catch (e) { notifyError(e); }
        }}>Сохранить</Button>
      </Group>
    </Stack>
  );
}

export default function TemplateEditorPage() {
  const { id } = useParams();
  const [t, setT] = useState<Template | null>(null);
  const [fns, setFns] = useState<Named[]>([]);
  const [ms, setMs] = useState<Milestone[]>([]);
  const [start, setStart] = useState<string | null>(iso(new Date()));
  const [end, setEnd] = useState<string | null>(null);
  const [plan, setPlan] = useState<{ template_task: number; start: string; finish: string; milestone: string | null; critical: boolean }[]>([]);
  const load = useCallback(() => api.get<Template>(`/templates/${id}/`).then(setT).catch(notifyError), [id]);
  useEffect(() => {
    load();
    api.get<Named[]>("/functions/").then(setFns).catch(() => {});
    api.get<Milestone[]>("/milestones/").then(setMs).catch(() => {});
  }, [load]);
  useEffect(() => {  // Гант строится сразу при открытии шаблона
    if (t?.id && start) api.post<typeof plan>(`/templates/${t.id}/preview/`, { start_date: iso(start) })
      .then((rows) => { setPlan(rows); setEnd(rows.reduce((m, r) => (r.finish > m ? r.finish : m), "")); }).catch(() => {});
  }, [t?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!t?.phases) return <Loader />;
  const all = t.phases.flatMap((p) => p.tasks);
  const byId = new Map(all.map((x) => [x.id, x]));

  const patch = async (path: string, body: object, reload = false) => {
    try { await api.patch(path, body); if (reload) load(); } catch (e) { notifyError(e); load(); }
  };
  const move = async (kind: "phases" | "tasks", list: { id: number }[], i: number, dir: -1 | 1) => {
    const ids = list.map((x) => x.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await api.post(`/template-${kind}/reorder/`, { ids });
    load();
  };
  const linkModal = (task: TemplateTask, link?: Link) =>
    modals.open({ title: `Связь: ${task.name}`, children: <LinkForm task={task} all={all} link={link} onDone={load} /> });

  const phaseCard = (ph: TemplatePhase, i: number) => (
    <Card key={ph.id}>
      <Group justify="space-between" mb="xs" wrap="nowrap">
        <Group gap="xs" wrap="nowrap">
          <TextInput size="xs" w={260} defaultValue={ph.name} onBlur={(e) => patch(`/template-phases/${ph.id}/`, { name: e.currentTarget.value })} />
          <TextInput size="xs" w={200} placeholder="Группа на дорожной карте" defaultValue={ph.group} onBlur={(e) => patch(`/template-phases/${ph.id}/`, { group: e.currentTarget.value })} />
          <ColorInput size="xs" w={120} defaultValue={ph.color} onChangeEnd={(c) => patch(`/template-phases/${ph.id}/`, { color: c })} />
        </Group>
        <Group gap={4} wrap="nowrap">
          <ActionIcon variant="default" aria-label="Выше" onClick={() => move("phases", t.phases!, i, -1)}>↑</ActionIcon>
          <ActionIcon variant="default" aria-label="Ниже" onClick={() => move("phases", t.phases!, i, 1)}>↓</ActionIcon>
          <ActionIcon variant="subtle" color="red" aria-label="Удалить фазу" onClick={() => modals.openConfirmModal({
            title: `Удалить фазу «${ph.name}» со всеми задачами?`,
            onConfirm: async () => { await api.del(`/template-phases/${ph.id}/`); load(); },
          })}>✕</ActionIcon>
        </Group>
      </Group>
      <HScroll minWidth={1100}>
      <Table fz="sm" verticalSpacing={4}>
        <Table.Thead>
          <Table.Tr><Table.Th w={90}>Код</Table.Th><Table.Th>Задача</Table.Th><Table.Th w={90}>Раб. дн.</Table.Th><Table.Th w={190}>Роль</Table.Th><Table.Th w={150}>Веха</Table.Th><Table.Th>Зависит от</Table.Th><Table.Th w={110} /></Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {ph.tasks.map((x, j) => (
            <Table.Tr key={x.id}>
              <Table.Td><TextInput size="xs" defaultValue={x.code} onBlur={(e) => patch(`/template-tasks/${x.id}/`, { code: e.currentTarget.value })} /></Table.Td>
              <Table.Td><TextInput size="xs" defaultValue={x.name} onBlur={(e) => patch(`/template-tasks/${x.id}/`, { name: e.currentTarget.value })} /></Table.Td>
              <Table.Td><NumberInput size="xs" min={1} defaultValue={x.duration} onBlur={(e) => patch(`/template-tasks/${x.id}/`, { duration: Number(e.currentTarget.value) || 1 })} /></Table.Td>
              <Table.Td><Select size="xs" clearable data={fns.map((f) => ({ value: String(f.id), label: f.name }))} defaultValue={x.function ? String(x.function) : null}
                onChange={(v) => patch(`/template-tasks/${x.id}/`, { function: v ? Number(v) : null })} /></Table.Td>
              <Table.Td><Select size="xs" clearable data={ms.map((m) => ({ value: String(m.id), label: `${m.code} ${m.name}` }))} defaultValue={x.milestone ? String(x.milestone) : null}
                onChange={(v) => patch(`/template-tasks/${x.id}/`, { milestone: v ? Number(v) : null })} /></Table.Td>
              <Table.Td>
                <Group gap={4}>
                  {x.preds.map((l) => (
                    <Badge key={l.id} variant="light" className="clickable" onClick={() => linkModal(x, l)} title="Изменить связь">
                      {byId.get(l.pred)?.code || byId.get(l.pred)?.name.slice(0, 12)} · {LINK_LABEL(l)}
                    </Badge>
                  ))}
                  <Button size="compact-xs" variant="subtle" onClick={() => linkModal(x)}>+ связь</Button>
                </Group>
              </Table.Td>
              <Table.Td>
                <Group gap={2} wrap="nowrap">
                  <ActionIcon size="sm" variant="default" aria-label="Выше" onClick={() => move("tasks", ph.tasks, j, -1)}>↑</ActionIcon>
                  <ActionIcon size="sm" variant="default" aria-label="Ниже" onClick={() => move("tasks", ph.tasks, j, 1)}>↓</ActionIcon>
                  <ActionIcon size="sm" variant="subtle" color="red" aria-label="Удалить" onClick={async () => { await api.del(`/template-tasks/${x.id}/`); load(); }}>✕</ActionIcon>
                </Group>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      </HScroll>
      <Button size="xs" variant="subtle" mt="xs" onClick={async () => {
        const last = ph.tasks[ph.tasks.length - 1];
        const nt = await api.post<TemplateTask>("/template-tasks/", { phase: ph.id, name: "Новая задача", duration: 5, order: ph.tasks.length });
        if (last) await api.post("/template-links/", { pred: last.id, succ: nt.id, type: "FS", lag: 0 });
        load();
      }}>+ задача (после последней)</Button>
    </Card>
  );

  return (
    <Stack>
      <Group justify="space-between" align="flex-end">
        <div>
          <Text size="sm" c="dimmed">{t.project_type_name}</Text>
          <TextInput size="md" w={520} defaultValue={t.name} onBlur={(e) => patch(`/templates/${t.id}/`, { name: e.currentTarget.value })} />
        </div>
        <Group>
          <Switch label="Черновик" checked={t.is_draft} onChange={(e) => patch(`/templates/${t.id}/`, { is_draft: e.currentTarget.checked }, true)} />
          <Switch label="Доступен для новых проектов" checked={t.is_active} onChange={(e) => patch(`/templates/${t.id}/`, { is_active: e.currentTarget.checked }, true)} />
        </Group>
      </Group>
      <Card>
        <Group align="flex-end">
          <DateInput label="Проверить: старт проекта" valueFormat="DD.MM.YYYY" value={start} onChange={setStart} w={190} />
          <Button variant="light" onClick={async () => {
            try {
              const rows = await api.post<typeof plan>(`/templates/${t.id}/preview/`, { start_date: iso(start) });
              setEnd(rows.reduce((m, r) => (r.finish > m ? r.finish : m), ""));
              setPlan(rows);
            } catch (e) { notifyError(e); }
          }}>Рассчитать</Button>
          {end && <Text>Окончание проекта: <b>{fmtDate(end)}</b> · задач {all.length}</Text>}
        </Group>
      </Card>
      {plan.length > 0 && (
        <TaskGantt phases={t.phases} showCritical critical={plan.filter((r) => r.critical).map((r) => r.template_task)}
          tasks={plan.flatMap((r): GanttTask[] => {
            const x = byId.get(r.template_task);
            return x ? [{ id: x.id, phase: x.phase, code: x.code, name: x.name, duration: x.duration, milestone: x.milestone,
              milestone_code: r.milestone, base_start: null, base_finish: null, forecast_start: r.start, forecast_finish: r.finish,
              actual_start: null, actual_finish: null, actual_duration: null, done: false, is_deleted: false, preds: x.preds }] : [];
          })} />
      )}
      <Title order={4}>Фазы и задачи</Title>
      {t.phases.map(phaseCard)}
      <Button variant="light" w={200} onClick={async () => {
        await api.post("/template-phases/", { template: t.id, name: "Новая фаза", order: t.phases!.length });
        notifyOk("Фаза добавлена");
        load();
      }}>+ Фаза</Button>
    </Stack>
  );
}
