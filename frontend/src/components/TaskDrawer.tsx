import { useCallback, useEffect, useState } from "react";
import {
  ActionIcon,
  Badge,
  Button,
  Divider,
  Drawer,
  FileButton,
  Group,
  Loader,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  Title,
} from "@mantine/core";
import { api } from "../api";
import { fmtDate, fmtDateTime } from "../lib";
import type { Task } from "../types";
import { DelayBadge, notifyError, notifyOk } from "./common";
import { openRaise } from "./TaskDialogs";

interface FileRow { id: number; name: string; size: number; uploaded_by_name: string | null; created_at: string }
interface CommentRow { id: number; text: string; author_name: string | null; created_at: string }

function Kv({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div>
      <Text size="xs" c="dimmed">{k}</Text>
      <Text size="sm" fw={600}>{v}</Text>
    </div>
  );
}

/** Карточка задачи: сроки, комментарии и файлы по задаче. */
export function TaskDrawer({ task, onClose, onChanged }: { task: Task | null; onClose: () => void; onChanged?: () => void }) {
  const [comments, setComments] = useState<CommentRow[] | null>(null);
  const [files, setFiles] = useState<FileRow[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const pid = task?.project;
  const tid = task?.id;

  const load = useCallback(() => {
    if (!pid || !tid) return;
    api.get<CommentRow[]>(`/projects/${pid}/comments/?task=${tid}`).then(setComments).catch(notifyError);
    api.get<FileRow[]>(`/projects/${pid}/files/?task=${tid}`).then(setFiles).catch(notifyError);
  }, [pid, tid]);
  useEffect(() => {
    setComments(null);
    setFiles(null);
    setText("");
    load();
  }, [load]);

  const send = async () => {
    setBusy(true);
    try {
      setComments(await api.post<CommentRow[]>(`/projects/${pid}/comments/?task=${tid}`, { task: tid, text }));
      setText("");
      onChanged?.();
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
      onChanged?.();
    } catch (e) {
      notifyError(e, "Не удалось загрузить");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer opened={!!task} onClose={onClose} position="right" size="lg" title={<Text size="xs" c="dimmed">{task?.project_name} · {task?.phase_name}</Text>}>
      {task && (
        <Stack>
          <Title order={4}>
            {task.milestone_code && <Badge mr={8} color="royal">{task.milestone_code}</Badge>}
            {task.name}
          </Title>
          <Group gap="xs">
            <DelayBadge days={task.delay_days} done={task.done} />
            {task.code && <Badge variant="outline" color="gray">{task.code}</Badge>}
          </Group>
          <SimpleGrid cols={2}>
            <Kv k="План" v={`${fmtDate(task.base_start)} – ${fmtDate(task.base_finish)}`} />
            <Kv k="Прогноз" v={`${fmtDate(task.forecast_start)} – ${fmtDate(task.forecast_finish)}`} />
            <Kv k="Факт" v={fmtDate(task.actual_finish)} />
            <Kv k="Длительность" v={`${task.duration} раб. дн.`} />
            <Kv k="Исполнитель" v={task.assignee_name ?? "не назначен"} />
            <Kv k="Функция" v={task.function_name ?? "—"} />
          </SimpleGrid>

          {!task.done && (
            <Group>
              {task.escalation_level
                ? <Badge color="orange" variant="filled">Вопрос на доске тиров: Tier {task.escalation_level}</Badge>
                : <Button size="xs" variant="light" color="orange" onClick={() => openRaise(task, () => onChanged?.())}>Вынести вопрос на уровень выше…</Button>}
            </Group>
          )}

          <Divider label="Файлы" labelPosition="left" />
          <Group>
            <FileButton onChange={upload}>
              {(props) => <Button {...props} size="xs" variant="light" loading={busy}>Прикрепить файл</Button>}
            </FileButton>
          </Group>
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
                    try { await api.del(`/attachments/${f.id}/`); load(); onChanged?.(); } catch (e) { notifyError(e); }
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
