import { useCallback, useEffect, useState } from "react";
import {
  ActionIcon,
  Badge,
  Button,
  Checkbox,
  Divider,
  Drawer,
  FileButton,
  Group,
  Loader,
  Progress,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
} from "@mantine/core";
import { api } from "../api";
import { fmtDate, fmtDateTime } from "../lib";
import type { Task } from "../types";
import { DelayBadge, notifyError, notifyOk, PersonSelect } from "./common";
import { openBaseline, openRaise, openShift } from "./TaskDialogs";
import { canUndo, TaskMainAction, TaskStateBadge } from "./taskui";

interface FileRow { id: number; name: string; size: number; uploaded_by_name: string | null; created_at: string }
interface CommentRow { id: number; text: string; author_name: string | null; created_at: string }
interface CheckRow { id: number; text: string; done: boolean; done_by_name: string | null; done_at: string | null }

/** Правая панель задачи: статус и действия, исполнитель, сроки, чек-лист, файлы, комментарии. */
export function TaskDrawer({ task, onClose, onChanged, canEdit = true, canManage = false, canAssign = false, canBaseline = false, draft = false, userId }: {
  task: Task | null;
  onClose: () => void;
  onChanged?: () => void;
  canEdit?: boolean;      // исполнитель или участник: статус, перенос, чек-лист
  canManage?: boolean;    // владелец/директор: вернуть выполненную в любой день
  canAssign?: boolean;    // менеджер проекта: назначить исполнителя
  canBaseline?: boolean;  // изменить план
  draft?: boolean;
  userId?: number;
}) {
  const [comments, setComments] = useState<CommentRow[] | null>(null);
  const [files, setFiles] = useState<FileRow[] | null>(null);
  const [checks, setChecks] = useState<CheckRow[] | null>(null);
  const [text, setText] = useState("");
  const [newCheck, setNewCheck] = useState("");
  const [busy, setBusy] = useState(false);
  const pid = task?.project;
  const tid = task?.id;
  const changed = () => onChanged?.();

  const load = useCallback(() => {
    if (!pid || !tid) return;
    api.get<CommentRow[]>(`/projects/${pid}/comments/?task=${tid}`).then(setComments).catch(notifyError);
    api.get<FileRow[]>(`/projects/${pid}/files/?task=${tid}`).then(setFiles).catch(notifyError);
    api.get<CheckRow[]>(`/tasks/${tid}/checklist/`).then(setChecks).catch(notifyError);
  }, [pid, tid]);
  useEffect(() => {
    setComments(null);
    setFiles(null);
    setChecks(null);
    setText("");
    setNewCheck("");
    load();
  }, [load]);

  const send = async () => {
    setBusy(true);
    try {
      setComments(await api.post<CommentRow[]>(`/projects/${pid}/comments/?task=${tid}`, { task: tid, text }));
      setText("");
      changed();
    } catch (e) {
      notifyError(e, "Не удалось отправить");
    } finally {
      setBusy(false);
    }
  };
  const upload = async (f: File | null) => {
    if (!f) return;
    setBusy(true);
    try {
      setFiles(await api.upload<FileRow[]>(`/projects/${pid}/files/`, f, { task: String(tid) }));
      notifyOk("Файл загружен");
      changed();
    } catch (e) {
      notifyError(e, "Не удалось загрузить");
    } finally {
      setBusy(false);
    }
  };
  const addCheck = async () => {
    if (!newCheck.trim()) return;
    try {
      setChecks(await api.post<CheckRow[]>(`/tasks/${tid}/checklist/`, { text: newCheck }));
      setNewCheck("");
      changed();
    } catch (e) {
      notifyError(e);
    }
  };
  const toggleCheck = async (c: CheckRow) => {
    setChecks((cs) => cs?.map((x) => (x.id === c.id ? { ...x, done: !c.done } : x)) ?? null);
    try {
      await api.patch(`/checklist-items/${c.id}/`, { done: !c.done });
      changed();
    } catch (e) {
      notifyError(e);
    }
    load();
  };
  const delCheck = async (c: CheckRow) => {
    try {
      await api.del(`/checklist-items/${c.id}/`);
      load();
      changed();
    } catch (e) {
      notifyError(e);
    }
  };

  const doneChecks = checks?.filter((c) => c.done).length ?? 0;
  const pct = checks?.length ? Math.round((doneChecks / checks.length) * 100) : 0;
  const live = !!task && !draft && !task.is_deleted;

  return (
    <Drawer opened={!!task} onClose={onClose} position="right" size="lg" title={<Text size="xs" c="dimmed">{task?.project_name} · {task?.phase_name}</Text>}>
      {task && (
        <Stack>
          <Title order={4}>
            {task.milestone_code && <Badge mr={8} color="royal">{task.milestone_code}</Badge>}
            {task.name}
          </Title>
          <Group gap="xs">
            <TaskStateBadge t={task} canEdit={live && canEdit} canReopen={canManage} userId={userId} onDone={changed} />
            {!task.done && <DelayBadge days={task.delay_days} />}
            {task.code && <Badge variant="outline" color="gray">{task.code}</Badge>}
            {task.escalation_level && <Badge color="orange" variant="filled">Tier {task.escalation_level}</Badge>}
          </Group>

          {/* действия — то, что раньше было в колонке «Действие» */}
          {live && (
            <Group gap="xs">
              <TaskMainAction t={task} canEdit={canEdit} size="sm" undo={canUndo(task, userId, canManage)} onDone={changed} />
              {!task.done && canEdit && <Button size="sm" variant="default" onClick={() => openShift(task, changed)}>Перенести срок</Button>}
              {canBaseline && <Button size="sm" variant="default" onClick={() => openBaseline(task, draft, changed)}>Изменить план</Button>}
              {!task.done && canEdit && !task.escalation_level && (
                <Button size="sm" variant="light" color="orange" onClick={() => openRaise(task, changed)}>Вынести вопрос ↑</Button>
              )}
            </Group>
          )}

          {canAssign && !task.is_deleted ? (
            <PersonSelect label="Исполнитель" value={task.assignee} functionId={task.function}
              placeholder={task.function_name ?? "Не назначен"}
              onChange={async (v) => {
                try { await api.post(`/tasks/${task.id}/assign/`, { assignee: v }); notifyOk("Исполнитель назначен"); changed(); } catch (e) { notifyError(e); }
              }} />
          ) : (
            <Text size="sm"><Text span c="dimmed">Исполнитель: </Text>{task.assignee_name ?? "не назначен"}{task.function_name && <Text span c="dimmed"> · {task.function_name}</Text>}</Text>
          )}

          <Table withTableBorder fz="sm" verticalSpacing={4}>
            <Table.Thead>
              <Table.Tr><Table.Th /><Table.Th>Начало</Table.Th><Table.Th>Окончание</Table.Th><Table.Th>Раб. дн.</Table.Th></Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              <Table.Tr><Table.Td fw={600}>План</Table.Td><Table.Td>{fmtDate(task.base_start)}</Table.Td><Table.Td>{fmtDate(task.base_finish)}</Table.Td><Table.Td>{task.base_duration ?? "—"}</Table.Td></Table.Tr>
              <Table.Tr><Table.Td fw={600}>Факт</Table.Td><Table.Td>{fmtDate(task.actual_start)}</Table.Td><Table.Td>{fmtDate(task.actual_finish)}</Table.Td><Table.Td>{task.actual_duration ?? "—"}</Table.Td></Table.Tr>
              <Table.Tr><Table.Td fw={600}>Прогноз</Table.Td><Table.Td>{fmtDate(task.forecast_start)}</Table.Td><Table.Td c={task.overdue_days ? "red" : undefined}>{fmtDate(task.forecast_finish)}</Table.Td><Table.Td>{task.duration}</Table.Td></Table.Tr>
            </Table.Tbody>
          </Table>

          <Divider label={`Чек-лист${checks?.length ? ` · ${doneChecks} из ${checks.length}` : ""}`} labelPosition="left" />
          {checks === null ? <Loader size="xs" /> : (
            <Stack gap={6}>
              {checks.length > 0 && <Progress value={pct} color={pct === 100 ? "teal" : "royal"} size="md" radius="xl" />}
              {checks.map((c) => (
                <Group key={c.id} justify="space-between" wrap="nowrap">
                  <Checkbox label={c.text} checked={c.done} disabled={!canEdit} onChange={() => toggleCheck(c)}
                    styles={{ label: { textDecoration: c.done ? "line-through" : undefined, color: c.done ? "var(--mantine-color-dimmed)" : undefined } }} />
                  {canEdit && <ActionIcon size="sm" variant="subtle" color="gray" aria-label="Удалить пункт" onClick={() => delCheck(c)}>✕</ActionIcon>}
                </Group>
              ))}
              {canEdit && (
                <Group gap="xs" wrap="nowrap">
                  <TextInput style={{ flex: 1 }} size="xs" placeholder="Новый пункт чек-листа" value={newCheck}
                    onChange={(e) => setNewCheck(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && addCheck()} />
                  <Button size="xs" variant="light" disabled={!newCheck.trim()} onClick={addCheck}>Добавить</Button>
                </Group>
              )}
              {!checks.length && !canEdit && <Text size="sm" c="dimmed">Пунктов нет.</Text>}
            </Stack>
          )}

          <Divider label="Файлы" labelPosition="left" />
          {canEdit && (
            <Group>
              <FileButton onChange={upload}>
                {(props) => <Button {...props} size="xs" variant="light" loading={busy}>Прикрепить файл</Button>}
              </FileButton>
            </Group>
          )}
          {!files ? <Loader size="xs" /> : files.length === 0 ? <Text size="sm" c="dimmed">Файлов нет.</Text> : (
            <Stack gap={4}>
              {files.map((f) => (
                <Group key={f.id} justify="space-between" wrap="nowrap">
                  <div style={{ minWidth: 0 }}>
                    <Text size="sm" c="indigo" className="clickable" truncate
                      onClick={() => api.download(`/attachments/${f.id}/download/`, f.name).catch(notifyError)}>{f.name}</Text>
                    <Text size="xs" c="dimmed">{(f.size / 1024 / 1024).toFixed(2)} МБ · {f.uploaded_by_name} · {fmtDateTime(f.created_at)}</Text>
                  </div>
                  <ActionIcon variant="subtle" color="red" aria-label="Удалить файл" onClick={async () => {
                    try { await api.del(`/attachments/${f.id}/`); load(); changed(); } catch (e) { notifyError(e); }
                  }}>✕</ActionIcon>
                </Group>
              ))}
            </Stack>
          )}

          <Divider label="Комментарии" labelPosition="left" />
          <Textarea autosize minRows={2} placeholder="Что мешает, какое решение нужно, кто отвечает и к какому сроку"
            value={text} onChange={(e) => setText(e.currentTarget.value)} />
          <Group justify="flex-end">
            <Button size="xs" disabled={!text.trim()} loading={busy} onClick={send}>Отправить</Button>
          </Group>
          {!comments ? <Loader size="xs" /> : comments.length === 0 ? <Text size="sm" c="dimmed">Комментариев нет.</Text> : (
            <Stack gap="sm">
              {comments.map((c) => (
                <div key={c.id}>
                  <Text size="xs" c="dimmed">{c.author_name ?? "Из исходного дашборда"} · {fmtDateTime(c.created_at)}</Text>
                  <Text size="sm" style={{ whiteSpace: "pre-line" }}>{c.text}</Text>
                </div>
              ))}
            </Stack>
          )}
        </Stack>
      )}
    </Drawer>
  );
}
