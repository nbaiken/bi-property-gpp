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
  Tooltip,
} from "@mantine/core";
import { modals } from "@mantine/modals";
import { api } from "../api";
import { fmtDate } from "../lib";
import type { Impact, Phase, ProjectDetail, Task } from "../types";
import { DelayBadge, notifyError, notifyOk, PersonSelect } from "./common";
import { TaskDrawer } from "./TaskDrawer";
import { notifyImpact, openAddTask, openBaseline, openCompleteWithDate, openShift } from "./TaskDialogs";

type Mode = "phases" | "kt" | "all";

/** ГПР проекта: задачи по фазам, отметка выполнения, сдвиги, исполнители. */
export function TaskTable({ project, userId, onChanged }: { project: ProjectDetail; userId: number; onChanged: () => void }) {
  const [mode, setMode] = useState<Mode>("all");
  const [closed, setClosed] = useState<Record<number, boolean>>({});
  const [showDeleted, setShowDeleted] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [bulkUser, setBulkUser] = useState<number | null>(null);
  const [openTask, setOpenTask] = useState<Task | null>(null);
  const can = project.can;
  const draft = project.status === "draft";
  const mine = (t: Task) => t.assignee === userId;
  const canTask = (t: Task) => can.work || mine(t);

  const complete = async (t: Task) => {
    try {
      const r = await api.post<{ impact: Impact }>(`/tasks/${t.id}/complete/`, {});
      notifyImpact(r.impact);
      onChanged();
    } catch (e) {
      notifyError(e);
    }
  };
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

  const tasks = project.tasks.filter((t) => showDeleted || !t.is_deleted);
  const byPhase = (ph: Phase) => tasks.filter((t) => t.phase === ph.id);

  return (
    <>
      <TaskDrawer task={openTask} onClose={() => setOpenTask(null)} onChanged={onChanged} />
      <Group justify="space-between" mb="sm" wrap="wrap">
        <SegmentedControl size="xs" value={mode} onChange={(v) => { setMode(v as Mode); setClosed({}); }}
          data={[{ value: "phases", label: "Только фазы" }, { value: "kt", label: "Фазы и вехи" }, { value: "all", label: "Все задачи" }]} />
        <Group gap="xs">
          {can.work && <Switch size="xs" label="Показать удалённые" checked={showDeleted} onChange={(e) => setShowDeleted(e.currentTarget.checked)} />}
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

      <Table.ScrollContainer minWidth={1250}>
        <Table verticalSpacing={6} fz="sm" highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th w={34} />
              <Table.Th>Код</Table.Th>
              <Table.Th>Задача</Table.Th>
              <Table.Th>Отставание</Table.Th>
              <Table.Th>План</Table.Th>
              <Table.Th>Прогноз</Table.Th>
              <Table.Th>Факт</Table.Th>
              <Table.Th>Исполнитель</Table.Th>
              <Table.Th w={40} />
              <Table.Th className="col-done">Готово</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {project.phases.map((ph) => {
              const ts = byPhase(ph);
              if (!ts.length) return null;
              const isClosed = ph.id in closed ? closed[ph.id] : mode === "phases";
              const done = ts.filter((t) => t.done).length;
              const late = ts.filter((t) => !t.done && !t.is_deleted && t.delay_days > 0).length;
              const allIds = ts.filter((t) => !t.is_deleted).map((t) => t.id);
              return [
                <Table.Tr key={`p${ph.id}`} className="row-phase" onClick={() => setClosed({ ...closed, [ph.id]: !isClosed })}>
                  <Table.Td onClick={(e) => e.stopPropagation()}>
                    {can.work && (
                      <Checkbox size="xs" aria-label="Выбрать задачи фазы"
                        checked={allIds.every((i) => selected.includes(i))}
                        onChange={(e) => setSelected(e.currentTarget.checked
                          ? [...new Set([...selected, ...allIds])]
                          : selected.filter((i) => !allIds.includes(i)))} />
                    )}
                  </Table.Td>
                  <Table.Td colSpan={9}>
                    {isClosed ? "▸" : "▾"} {ph.name}
                    <Text span c="dimmed" fw={400} ml="sm" size="xs">задач {ts.length} · выполнено {done}</Text>
                    {late > 0 && <Text span c="red" ml="sm" size="xs">с отставанием {late}</Text>}
                  </Table.Td>
                </Table.Tr>,
                ...(isClosed ? [] : (mode === "kt" ? ts.filter((t) => t.milestone) : ts)).map((t) => (
                  <Table.Tr key={t.id} className={t.is_deleted ? "row-deleted" : t.done ? "row-done" : t.delay_days > 0 ? "row-late" : undefined}>
                    <Table.Td>
                      <Group gap={4} wrap="nowrap">
                        {can.work && !t.is_deleted && (
                          <Checkbox size="xs" variant="outline" aria-label="Выбрать" checked={selected.includes(t.id)}
                            onChange={(e) => setSelected(e.currentTarget.checked ? [...selected, t.id] : selected.filter((i) => i !== t.id))} />
                        )}
                      </Group>
                    </Table.Td>
                    <Table.Td c="dimmed">{t.code}</Table.Td>
                    <Table.Td style={{ whiteSpace: "normal", minWidth: 260 }} fw={t.milestone ? 700 : 400}>
                      {t.milestone_code && <Badge size="xs" mr={6} variant="filled" color="royal">{t.milestone_code}</Badge>}
                      <Text span inherit className="clickable" td="underline dotted" onClick={() => setOpenTask(t)}>{t.name}</Text>
                      {t.is_custom && <Badge size="xs" ml={6} variant="light" color="gray">вне шаблона</Badge>}
                      <Group gap={8} mt={2}>
                        <Text size="xs" c={t.comments_count ? "indigo" : "dimmed"} className="clickable" onClick={() => setOpenTask(t)}>💬 {t.comments_count}</Text>
                        <Text size="xs" c={t.files_count ? "indigo" : "dimmed"} className="clickable" onClick={() => setOpenTask(t)}>📎 {t.files_count}</Text>
                      </Group>
                    </Table.Td>
                    <Table.Td><DelayBadge days={t.delay_days} done={t.done} /></Table.Td>
                    <Table.Td>{fmtDate(t.base_start)} – {fmtDate(t.base_finish)}</Table.Td>
                    <Table.Td c={!t.done && t.delay_days > 0 ? "red" : undefined}>{fmtDate(t.forecast_start)} – {fmtDate(t.forecast_finish)}</Table.Td>
                    <Table.Td>{fmtDate(t.actual_finish)}</Table.Td>
                    <Table.Td>
                      {can.work && !t.is_deleted ? (
                        <PersonSelect size="xs" w={220} value={t.assignee} functionId={t.function}
                          placeholder={t.function_name ?? "Не назначен"}
                          onChange={(v) => call(`/tasks/${t.id}/assign/`, { assignee: v }, "Исполнитель назначен")} />
                      ) : (
                        <Text size="sm">{t.assignee_name ?? <Text span c="dimmed" size="sm">{t.function_name ?? "—"}</Text>}</Text>
                      )}
                    </Table.Td>
                    <Table.Td>
                      {(canTask(t) || can.edit_baseline) && (
                        <Menu position="bottom-end" withinPortal>
                          <Menu.Target>
                            <ActionIcon variant="subtle" aria-label="Действия">⋯</ActionIcon>
                          </Menu.Target>
                          <Menu.Dropdown>
                            {t.is_deleted ? (
                              <Menu.Item onClick={() => call(`/tasks/${t.id}/restore/`, {}, "Задача восстановлена")}>Восстановить</Menu.Item>
                            ) : (
                              <>
                                {!t.done && !draft && canTask(t) && <Menu.Item onClick={() => openShift(t, onChanged)}>Перенести срок (прогноз)…</Menu.Item>}
                                {can.edit_baseline && <Menu.Item onClick={() => openBaseline(t, draft, onChanged)}>Изменить план…</Menu.Item>}
                                {!t.done && !draft && can.manage && <Menu.Item onClick={() => openCompleteWithDate(t, onChanged)}>Закрыть с датой…</Menu.Item>}
                                {can.work && !t.milestone && <Menu.Item color="red" onClick={() => remove(t)}>Удалить из проекта</Menu.Item>}
                              </>
                            )}
                          </Menu.Dropdown>
                        </Menu>
                      )}
                    </Table.Td>
                    <Table.Td className="col-done">
                      {t.done ? (
                        <Tooltip label={can.manage ? "Снять отметку о выполнении" : `Выполнено ${fmtDate(t.actual_finish)}`}>
                          <Badge size="lg" color="teal" variant="light" className={can.manage ? "clickable" : undefined}
                            onClick={() => can.manage && modals.openConfirmModal({ title: "Снять отметку о выполнении?", onConfirm: () => call(`/tasks/${t.id}/reopen/`) })}>
                            ✓ {fmtDate(t.actual_finish)}
                          </Badge>
                        </Tooltip>
                      ) : !t.is_deleted && !draft && canTask(t) ? (
                        <Button size="xs" color="teal" leftSection="✓" onClick={() => complete(t)}>Выполнено</Button>
                      ) : null}
                    </Table.Td>
                  </Table.Tr>
                )),
              ];
            })}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
    </>
  );
}
