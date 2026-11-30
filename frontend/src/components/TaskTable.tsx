import { useState } from "react";
import {
  ActionIcon,
  Badge,
  Button,
  Checkbox,
  Group,
  Menu,
  SegmentedControl,
  Switch,
  Table,
  Text,
} from "@mantine/core";
import { modals } from "@mantine/modals";
import { api } from "../api";
import { TASK_STATE } from "../lib";
import type { Phase, ProjectDetail, Task, TaskState } from "../types";
import { HScroll, notifyError, notifyOk, PersonSelect } from "./common";
import { openAddTask, openBaseline, openCompleteWithDate, openRaise, openShift } from "./TaskDialogs";
import { TaskDrawer } from "./TaskDrawer";
import { canUndo, TaskDue, TaskMainAction, TaskStateBadge } from "./taskui";

type Mode = "phases" | "kt" | "all";
type Filter = "all" | "active" | "overdue" | "mine";

/** ГПР проекта: задачи по фазам — статус, срок, исполнитель и главное действие справа. */
export function TaskTable({ project, userId, onChanged }: { project: ProjectDetail; userId: number; onChanged: () => void }) {
  const [mode, setMode] = useState<Mode>("all");
  const [filter, setFilter] = useState<Filter>("all");
  const [closed, setClosed] = useState<Record<number, boolean>>({});
  const [showDeleted, setShowDeleted] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [bulkUser, setBulkUser] = useState<number | null>(null);
  const [openTask, setOpenTask] = useState<Task | null>(null);
  const can = project.can;
  const draft = project.status === "draft";
  const canTask = (t: Task) => !draft && !t.is_deleted && (can.work || t.assignee === userId);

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
  const cols = can.work ? 7 : 6;

  return (
    <>
      <TaskDrawer task={openTask} onClose={() => setOpenTask(null)} onChanged={onChanged} />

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

      <HScroll minWidth={1000} tall>
        <Table stickyHeader verticalSpacing={8} fz="sm" highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              {can.work && <Table.Th w={32} />}
              <Table.Th>Задача</Table.Th>
              <Table.Th w={160}>Статус</Table.Th>
              <Table.Th w={200}>Срок</Table.Th>
              <Table.Th w={230}>Исполнитель</Table.Th>
              <Table.Th w={170} className="col-done">Действие</Table.Th>
              <Table.Th w={36} />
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
                    <Text span c="dimmed" fw={400} ml="sm" size="xs">выполнено {done} из {ts.length}</Text>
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
                    <Table.Td style={{ whiteSpace: "normal", minWidth: 260 }}>
                      <Text size="sm" fw={t.milestone ? 700 : 500} className="task-link" onClick={() => setOpenTask(t)}>
                        {t.milestone_code && <Badge size="xs" mr={6} variant="filled" color="royal">{t.milestone_code}</Badge>}
                        {t.name}
                      </Text>
                      <Group gap={10}>
                        <Text size="xs" c="dimmed">{t.code}</Text>
                        {t.is_custom && <Text size="xs" c="dimmed">вне шаблона</Text>}
                        {t.escalation_level && <Badge size="xs" color="orange" variant="filled">Tier {t.escalation_level}</Badge>}
                        {t.comments_count > 0 && <Text size="xs" c="indigo" className="clickable" onClick={() => setOpenTask(t)}>💬 {t.comments_count}</Text>}
                        {t.files_count > 0 && <Text size="xs" c="indigo" className="clickable" onClick={() => setOpenTask(t)}>📎 {t.files_count}</Text>}
                      </Group>
                    </Table.Td>
                    <Table.Td>
                      <TaskStateBadge t={t} canEdit={canTask(t)} canReopen={can.manage} userId={userId} onDone={onChanged} />
                    </Table.Td>
                    <Table.Td><TaskDue t={t} /></Table.Td>
                    <Table.Td>
                      {can.work && !t.is_deleted ? (
                        <PersonSelect size="xs" w={215} value={t.assignee} functionId={t.function}
                          placeholder={t.function_name ?? "Не назначен"}
                          onChange={(v) => call(`/tasks/${t.id}/assign/`, { assignee: v }, "Исполнитель назначен")} />
                      ) : (
                        <div>
                          <Text size="sm">{t.assignee_name ?? "—"}</Text>
                          {t.function_name && <Text size="xs" c="dimmed">{t.function_name}</Text>}
                        </div>
                      )}
                    </Table.Td>
                    <Table.Td className="col-done">
                      {!t.is_deleted && <TaskMainAction t={t} canEdit={canTask(t)} undo={canUndo(t, userId, can.manage)} onDone={onChanged} />}
                    </Table.Td>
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
                                <Menu.Item onClick={() => setOpenTask(t)}>Открыть: комментарии и файлы</Menu.Item>
                                {!t.done && canTask(t) && <Menu.Item onClick={() => openShift(t, onChanged)}>Перенести срок…</Menu.Item>}
                                {!t.done && canTask(t) && <Menu.Item color="orange" onClick={() => openRaise(t, onChanged)}>Вынести вопрос на уровень выше…</Menu.Item>}
                                {can.edit_baseline && <Menu.Item onClick={() => openBaseline(t, draft, onChanged)}>Изменить план…</Menu.Item>}
                                {!t.done && !draft && can.manage && <Menu.Item onClick={() => openCompleteWithDate(t, onChanged)}>Закрыть с датой…</Menu.Item>}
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
