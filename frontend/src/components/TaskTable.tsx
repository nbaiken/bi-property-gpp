import { useState } from "react";
import {
  ActionIcon,
  Badge,
  Button,
  Checkbox,
  Group,
  Menu,
  Progress,
  SegmentedControl,
  Switch,
  Table,
  Text,
  Tooltip,
} from "@mantine/core";
import { modals } from "@mantine/modals";
import { api } from "../api";
import { fmtDateTime, TASK_STATE } from "../lib";
import type { Phase, ProjectDetail, Task, TaskState } from "../types";
import { HScroll, notifyError, notifyOk, PersonSelect } from "./common";
import { DateCell, openAddTask, openBaseline, openCompleteWithDate, openRaise, openShift } from "./TaskDialogs";
import { TaskDrawer } from "./TaskDrawer";
import { TaskStateBadge } from "./taskui";

type Mode = "phases" | "kt" | "all";
type Filter = "all" | "active" | "overdue" | "mine";

/** Прогресс чек-листа в строке задачи. */
export function ChecklistBar({ t }: { t: Task }) {
  if (!t.checklist_total) return null;
  const pct = Math.round((t.checklist_done / t.checklist_total) * 100);
  return (
    <Tooltip label={`Чек-лист: ${t.checklist_done} из ${t.checklist_total}`}>
      <Group gap={6} wrap="nowrap" mt={4} maw={220}>
        <Progress value={pct} size="lg" radius="xl" color={pct === 100 ? "teal" : "royal"} style={{ flex: 1 }} />
        <Text size="xs" fw={700} c={pct === 100 ? "teal" : "royal"} w={34}>{pct}%</Text>
      </Group>
    </Tooltip>
  );
}

/** Последний комментарий задачи — коротко, полный текст в подсказке. */
export function LastComment({ t, onOpen }: { t: Task; onOpen?: () => void }) {
  if (!t.last_comment) {
    return onOpen ? <Text size="xs" c="indigo" className="clickable" onClick={onOpen}>+ добавить</Text> : <Text size="xs" c="dimmed">—</Text>;
  }
  return (
    <Tooltip label={<Text size="xs" style={{ whiteSpace: "pre-line" }}>{t.last_comment}</Text>} multiline w={360} withArrow>
      <div className={onOpen ? "clickable" : undefined} onClick={onOpen} style={{ maxWidth: 260, whiteSpace: "normal" }}>
        <Text size="xs" lineClamp={2}>{t.last_comment}</Text>
        <Text size="xs" c="dimmed">{t.last_comment_author?.trim() || "из дашборда"} · {fmtDateTime(t.last_comment_at)}</Text>
      </div>
    </Tooltip>
  );
}

/** ГПР проекта: план / факт / прогноз, исполнитель, чек-лист и последний комментарий; действия — в правой панели. */
export function TaskTable({ project, userId, onChanged }: { project: ProjectDetail; userId: number; onChanged: () => void }) {
  const [mode, setMode] = useState<Mode>("all");
  const [filter, setFilter] = useState<Filter>("all");
  const [closed, setClosed] = useState<Record<number, boolean>>({});
  const [showDeleted, setShowDeleted] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [bulkUser, setBulkUser] = useState<number | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const can = project.can;
  const draft = project.status === "draft";
  const canTask = (t: Task) => !draft && !t.is_deleted && (can.work || t.assignee === userId);
  const openTask = project.tasks.find((t) => t.id === openId) ?? null; // всегда свежие данные после действий

  const call = async (path: string, body: object = {}, ok?: string) => {
    try {
      await api.post(path, body);
      if (ok) notifyOk(ok);
      onChanged();
    } catch (e) {
      notifyError(e);
    }
  };
  const remove = (t: Task) =>
    modals.openConfirmModal({
      title: "Убрать задачу из проекта?",
      children: <Text size="sm">«{t.name}» будет помечена удалённой. Её можно вернуть.</Text>,
      onConfirm: () => call(`/tasks/${t.id}/remove/`, {}, "Задача удалена"),
    });

  const visible = (t: Task) =>
    (showDeleted || !t.is_deleted) &&
    (filter === "all" ||
      (filter === "active" && (t.state === "in_progress" || t.state === "should_start")) ||
      (filter === "overdue" && t.overdue_days > 0) ||
      (filter === "mine" && t.assignee === userId));
  const tasks = project.tasks.filter(visible);
  const live = project.tasks.filter((t) => !t.is_deleted);
  const count = (s: TaskState) => live.filter((t) => t.state === s).length;
  const overdue = live.filter((t) => t.overdue_days > 0).length;
  const byPhase = (ph: Phase) => tasks.filter((t) => t.phase === ph.id);
  const cols = 14 + (can.work ? 1 : 0);
  const sub = { fontSize: 11, color: "var(--mantine-color-dimmed)", fontWeight: 600 } as const;

  return (
    <>
      <TaskDrawer task={openTask} onClose={() => setOpenId(null)} onChanged={onChanged} userId={userId}
        canEdit={!!openTask && canTask(openTask)} canManage={can.backdate} canAssign={can.work}
        canBaseline={can.edit_baseline} draft={draft} />

      <Group gap="xs" mb="sm">
        {(["in_progress", "should_start", "planned", "done"] as TaskState[]).map((s) => (
          <Badge key={s} size="lg" variant="light" color={TASK_STATE[s].color}>{TASK_STATE[s].label}: {count(s)}</Badge>
        ))}
        {overdue > 0 && <Badge size="lg" variant="filled" color="red">Просрочено: {overdue}</Badge>}
      </Group>

      <Group justify="space-between" mb="sm" wrap="wrap">
        <Group gap="xs">
          <SegmentedControl size="xs" value={filter} onChange={(v) => setFilter(v as Filter)}
            data={[{ value: "all", label: "Все" }, { value: "active", label: "В работе и пора начать" }, { value: "overdue", label: "Просроченные" }, { value: "mine", label: "Мои" }]} />
          <SegmentedControl size="xs" value={mode} onChange={(v) => { setMode(v as Mode); setClosed({}); }}
            data={[{ value: "phases", label: "Только фазы" }, { value: "kt", label: "Вехи" }, { value: "all", label: "Все задачи" }]} />
        </Group>
        <Group gap="xs">
          {can.work && <Switch size="xs" label="Удалённые" checked={showDeleted} onChange={(e) => setShowDeleted(e.currentTarget.checked)} />}
          {can.work && <Button size="xs" variant="light" onClick={() => openAddTask(project.id, project.phases, project.tasks, onChanged)}>+ Задача</Button>}
        </Group>
      </Group>

      {can.work && selected.length > 0 && (
        <Group mb="sm" p="xs" bg="indigo.0" style={{ borderRadius: 8 }}>
          <Text size="sm">Выбрано задач: {selected.length}</Text>
          <PersonSelect value={bulkUser} onChange={setBulkUser} placeholder="Назначить исполнителя" w={280} size="xs" />
          <Button size="xs" disabled={!bulkUser} onClick={async () => {
            await call("/tasks/bulk-assign/", { ids: selected, assignee: bulkUser }, "Исполнитель назначен");
            setSelected([]);
          }}>Назначить</Button>
          <Button size="xs" variant="subtle" onClick={() => setSelected([])}>Снять выбор</Button>
        </Group>
      )}

      <HScroll minWidth={1500} tall>
        <Table verticalSpacing={6} fz="sm" highlightOnHover withColumnBorders stickyHeader className="gpr">
          <Table.Thead>
            <Table.Tr>
              {can.work && <Table.Th rowSpan={2} w={32} />}
              <Table.Th rowSpan={2} w={70}>№</Table.Th>
              <Table.Th rowSpan={2} miw={260}>Этап / задача</Table.Th>
              <Table.Th rowSpan={2} w={140}>Статус</Table.Th>
              <Table.Th rowSpan={2} w={180}>Ответственный</Table.Th>
              <Table.Th colSpan={3} ta="center">План</Table.Th>
              <Table.Th colSpan={3} ta="center" bg="royal.0">Факт</Table.Th>
              <Table.Th colSpan={2} ta="center">Прогноз</Table.Th>
              <Table.Th rowSpan={2} w={70}>Откл., дн</Table.Th>
              <Table.Th rowSpan={2} miw={220}>Последний комментарий</Table.Th>
              <Table.Th rowSpan={2} w={36} />
            </Table.Tr>
            <Table.Tr>
              <Table.Th style={sub}>Начало</Table.Th><Table.Th style={sub}>Окончание</Table.Th><Table.Th style={sub}>Длит.</Table.Th>
              <Table.Th style={sub} bg="royal.0">Начало</Table.Th><Table.Th style={sub} bg="royal.0">Окончание</Table.Th><Table.Th style={sub} bg="royal.0">Длит.</Table.Th>
              <Table.Th style={sub}>Начало</Table.Th><Table.Th style={sub}>Окончание</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {project.phases.map((ph) => {
              const ts = byPhase(ph);
              if (!ts.length) return null;
              const isClosed = ph.id in closed ? closed[ph.id] : mode === "phases";
              const done = ts.filter((t) => t.done).length;
              const late = ts.filter((t) => t.overdue_days > 0).length;
              const active = ts.filter((t) => t.state === "in_progress").length;
              const allIds = ts.filter((t) => !t.is_deleted).map((t) => t.id);
              const shown = mode === "kt" ? ts.filter((t) => t.milestone) : ts;
              return [
                <Table.Tr key={`p${ph.id}`} className="row-phase" onClick={() => setClosed({ ...closed, [ph.id]: !isClosed })}>
                  {can.work && (
                    <Table.Td onClick={(e) => e.stopPropagation()}>
                      <Checkbox size="xs" aria-label="Выбрать задачи фазы" checked={allIds.length > 0 && allIds.every((i) => selected.includes(i))}
                        onChange={(e) => setSelected(e.currentTarget.checked ? [...new Set([...selected, ...allIds])] : selected.filter((i) => !allIds.includes(i)))} />
                    </Table.Td>
                  )}
                  <Table.Td colSpan={cols - (can.work ? 1 : 0)}>
                    {isClosed ? "▸" : "▾"} {ph.name}
                    <Text span c="dimmed" fw={400} ml="sm" size="xs">задач {ts.length} · выполнено {done}</Text>
                    {active > 0 && <Text span c="royal" ml="sm" size="xs">в работе {active}</Text>}
                    {late > 0 && <Text span c="red" ml="sm" size="xs">просрочено {late}</Text>}
                  </Table.Td>
                </Table.Tr>,
                ...(isClosed ? [] : shown).map((t) => (
                  <Table.Tr key={t.id} className={t.is_deleted ? "row-deleted" : t.done ? "row-done" : t.overdue_days ? "row-overdue" : t.state === "in_progress" ? "row-active" : undefined}>
                    {can.work && (
                      <Table.Td>
                        {!t.is_deleted && (
                          <Checkbox size="xs" aria-label="Выбрать" checked={selected.includes(t.id)}
                            onChange={(e) => setSelected(e.currentTarget.checked ? [...selected, t.id] : selected.filter((i) => i !== t.id))} />
                        )}
                      </Table.Td>
                    )}
                    <Table.Td c="dimmed" fz="xs">{t.code}</Table.Td>
                    <Table.Td style={{ whiteSpace: "normal" }}>
                      <Group gap={6} wrap="nowrap" align="flex-start">
                        {t.milestone_code && <Badge size="xs" variant="filled" color="royal" mt={2}>{t.milestone_code}</Badge>}
                        <Text size="sm" fw={t.milestone ? 700 : 500} className="task-link" onClick={() => setOpenId(t.id)}>{t.name}</Text>
                      </Group>
                      <Group gap={8} mt={2}>
                        {t.escalation_level && <Badge size="xs" color="orange" variant="filled">Tier {t.escalation_level}</Badge>}
                        {t.is_custom && <Text size="xs" c="dimmed">вне шаблона</Text>}
                        {t.files_count > 0 && <Text size="xs" c="indigo" className="clickable" onClick={() => setOpenId(t.id)}>📎 {t.files_count}</Text>}
                      </Group>
                      <ChecklistBar t={t} />
                    </Table.Td>
                    <Table.Td><TaskStateBadge t={t} canEdit={canTask(t)} canReopen={can.backdate} userId={userId} onDone={onChanged} /></Table.Td>
                    <Table.Td style={{ whiteSpace: "normal" }}>
                      <Text size="sm" lh={1.2}>{t.assignee_name ?? "—"}</Text>
                      {t.function_name && <Text size="xs" c="dimmed">{t.function_name}</Text>}
                    </Table.Td>
                    <Table.Td><DateCell task={t} kind="baseline" field="start" editable={can.edit_baseline && !t.is_deleted} withReason={!draft} onDone={onChanged} /></Table.Td>
                    <Table.Td><DateCell task={t} kind="baseline" field="finish" editable={can.edit_baseline && !t.is_deleted} withReason={!draft} onDone={onChanged} /></Table.Td>
                    <Table.Td ta="center">{t.base_duration ?? "—"}</Table.Td>
                    <Table.Td bg="royal.0"><DateCell task={t} kind="fact" field="start" editable={canTask(t) && !t.is_deleted && (!t.done || can.backdate)} onDone={onChanged} /></Table.Td>
                    <Table.Td bg="royal.0"><DateCell task={t} kind="fact" field="finish" editable={canTask(t) && !t.is_deleted && (!t.done || can.backdate)} onDone={onChanged} /></Table.Td>
                    <Table.Td bg="royal.0" ta="center">{t.actual_duration ?? ""}</Table.Td>
                    <Table.Td><DateCell task={t} kind="forecast" field="start" editable={canTask(t) && !t.done && !t.is_deleted} withReason onDone={onChanged} /></Table.Td>
                    <Table.Td c={t.overdue_days ? "red" : undefined} fw={t.overdue_days ? 700 : undefined}><DateCell task={t} kind="forecast" field="finish" editable={canTask(t) && !t.done && !t.is_deleted} withReason onDone={onChanged} /></Table.Td>
                    <Table.Td ta="center" fw={700} c={t.delay_days > 0 ? "red" : t.delay_days < 0 ? "teal" : "dimmed"}>
                      {t.delay_days > 0 ? `+${t.delay_days}` : t.delay_days < 0 ? t.delay_days : "0"}
                    </Table.Td>
                    <Table.Td><LastComment t={t} onOpen={() => setOpenId(t.id)} /></Table.Td>
                    <Table.Td>
                      {(canTask(t) || can.edit_baseline || (t.is_deleted && can.work)) && (
                        <Menu position="bottom-end" withinPortal>
                          <Menu.Target>
                            <ActionIcon variant="subtle" color="gray" aria-label="Ещё">⋯</ActionIcon>
                          </Menu.Target>
                          <Menu.Dropdown>
                            {t.is_deleted ? (
                              <Menu.Item onClick={() => call(`/tasks/${t.id}/restore/`, {}, "Задача восстановлена")}>Восстановить</Menu.Item>
                            ) : (
                              <>
                                <Menu.Item onClick={() => setOpenId(t.id)}>Открыть задачу</Menu.Item>
                                {!t.done && canTask(t) && <Menu.Item onClick={() => openShift(t, onChanged)}>Перенести срок…</Menu.Item>}
                                {!t.done && canTask(t) && <Menu.Item color="orange" onClick={() => openRaise(t, onChanged)}>Вынести вопрос на уровень выше…</Menu.Item>}
                                {can.edit_baseline && <Menu.Item onClick={() => openBaseline(t, draft, onChanged)}>Изменить план…</Menu.Item>}
                                {!t.done && !draft && can.backdate && <Menu.Item onClick={() => openCompleteWithDate(t, onChanged)}>Закрыть с датой…</Menu.Item>}
                                {can.work && !t.milestone && <Menu.Item color="red" onClick={() => remove(t)}>Удалить из проекта</Menu.Item>}
                              </>
                            )}
                          </Menu.Dropdown>
                        </Menu>
                      )}
                    </Table.Td>
                  </Table.Tr>
                )),
              ];
            })}
            {!tasks.length && (
              <Table.Tr><Table.Td colSpan={cols}><Text c="dimmed" size="sm" ta="center" py="md">Нет задач по выбранному фильтру.</Text></Table.Td></Table.Tr>
            )}
          </Table.Tbody>
        </Table>
      </HScroll>
    </>
  );
}
