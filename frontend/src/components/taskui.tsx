import { ActionIcon, Badge, Button, Group, Menu, Text, Tooltip } from "@mantine/core";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import dayjs from "dayjs";
import { api } from "../api";
import { dueText, fmtDate, TASK_STATE } from "../lib";
import type { Impact, Task } from "../types";
import { notifyError } from "./common";
import { notifyImpact, openStartWithDate } from "./TaskDialogs";

/** Переходы статуса задачи: начать, выполнить, вернуть в план, снять отметку. */
export async function taskAction(t: Task, action: "start" | "stop" | "complete" | "reopen", onDone: () => void) {
  try {
    const r = await api.post<{ impact?: Impact }>(`/tasks/${t.id}/${action}/`, {});
    notifyImpact(r.impact);
    onDone();
    if (action === "complete") {
      // случайное нажатие: «Отменить» прямо в уведомлении
      const id = `done-${t.id}`;
      notifications.show({
        id, color: "teal", autoClose: 10000, title: "Задача выполнена",
        message: (
          <Group justify="space-between" wrap="nowrap">
            <Text size="sm" lineClamp={1}>{t.name}</Text>
            <Button size="compact-xs" variant="light" onClick={() => { notifications.hide(id); taskAction(t, "reopen", onDone); }}>Отменить</Button>
          </Group>
        ),
      });
    }
  } catch (e) {
    notifyError(e);
  }
}

/** Можно ли вернуть выполненную задачу: отметивший — в тот же день; владелец/директор — всегда. */
export const canUndo = (t: Task, userId: number | undefined, manage = false) =>
  t.done && (manage || (t.completed_by === userId && !!t.completed_at && dayjs(t.completed_at).isSame(dayjs(), "day")));

/** Статус задачи; если можно менять — по клику меню переходов. */
export function TaskStateBadge({ t, canEdit, canReopen, userId, onDone }: { t: Task; canEdit: boolean; canReopen?: boolean; userId?: number; onDone: () => void }) {
  const s = TASK_STATE[t.state];
  const badge = (
    <Badge color={s.color} variant={t.state === "in_progress" ? "filled" : "light"} className={canEdit ? "clickable" : undefined}
      rightSection={canEdit ? "▾" : undefined}>
      {s.label}
    </Badge>
  );
  if (!canEdit && !(t.done && (canReopen || canUndo(t, userId)))) return badge;
  return (
    <Menu position="bottom-start" withinPortal>
      <Menu.Target>{badge}</Menu.Target>
      <Menu.Dropdown>
        {t.state !== "done" && t.state !== "in_progress" && <Menu.Item onClick={() => taskAction(t, "start", onDone)}>▶ Взять в работу (сегодня)</Menu.Item>}
        {t.state !== "done" && t.state !== "in_progress" && <Menu.Item onClick={() => openStartWithDate(t, onDone)}>▶ Взять в работу с датой…</Menu.Item>}
        {t.state === "in_progress" && <Menu.Item onClick={() => taskAction(t, "stop", onDone)}>⏸ Вернуть в план</Menu.Item>}
        {t.state !== "done" && <Menu.Item color="teal" onClick={() => taskAction(t, "complete", onDone)}>✓ Выполнена (сегодня)</Menu.Item>}
        {t.state === "done" && (canReopen || canUndo(t, userId)
          ? <Menu.Item onClick={() => modals.openConfirmModal({ title: "Снять отметку о выполнении?", onConfirm: () => taskAction(t, "reopen", onDone) })}>↩ Снять отметку</Menu.Item>
          : <Menu.Item disabled>Вернуть может владелец проекта (вы — только в день отметки)</Menu.Item>)}
      </Menu.Dropdown>
    </Menu>
  );
}

/** Срок: главная дата + «план …» и отставание/просрочка мелко. */
export function TaskDue({ t }: { t: Task }) {
  if (t.done) {
    // дата выполнения — в колонке «Действие»; здесь только план и отклонение
    return (
      <div>
        <Text size="sm" c="dimmed">план {fmtDate(t.base_finish)}</Text>
        {t.delay_days > 0 && <Text size="xs" c="red">сдана на {t.delay_days} дн позже</Text>}
      </div>
    );
  }
  const due = dueText(t.forecast_finish);
  const moved = t.base_finish && t.forecast_finish && t.base_finish !== t.forecast_finish;
  return (
    <div>
      <Text size="sm" fw={600} c={t.overdue_days ? "red" : undefined}>до {fmtDate(t.forecast_finish)}</Text>
      <Text size="xs" c="dimmed">
        {moved && `план ${fmtDate(t.base_finish)}`}
        {t.delay_days > 0 && <Text span size="xs" c="red" fw={600}> · +{t.delay_days} дн к плану</Text>}
        {!t.delay_days && due.text && <Text span size="xs" c={due.color}>{moved ? " · " : ""}{due.text}</Text>}
      </Text>
    </div>
  );
}

/** Главная кнопка строки: «Начать» → «Выполнено» → дата выполнения. */
export function TaskMainAction({ t, canEdit, size = "xs", undo, onDone }: { t: Task; canEdit: boolean; size?: "xs" | "sm" | "md"; undo?: boolean; onDone: () => void }) {
  if (t.done) {
    return (
      <Group gap={4} wrap="nowrap">
        <Badge size="lg" color="teal" variant="light">✓ {fmtDate(t.actual_finish)}</Badge>
        {undo && (
          <Tooltip label="Вернуть: отмечено по ошибке">
            <ActionIcon size={size === "md" ? "lg" : "md"} variant="subtle" color="gray" aria-label="Вернуть"
              onClick={(e) => { e.stopPropagation(); taskAction(t, "reopen", onDone); }}>↩</ActionIcon>
          </Tooltip>
        )}
      </Group>
    );
  }
  if (!canEdit) return null;
  if (t.state === "in_progress") {
    return <Button size={size} color="teal" leftSection="✓" onClick={(e) => { e.stopPropagation(); taskAction(t, "complete", onDone); }}>Выполнено</Button>;
  }
  return (
    <Group gap={4} wrap="nowrap">
      <Button size={size} variant={t.state === "should_start" ? "filled" : "light"} color={t.state === "should_start" ? "orange" : "royal"}
        leftSection="▶" onClick={(e) => { e.stopPropagation(); taskAction(t, "start", onDone); }}>
        Начать
      </Button>
      <Tooltip label="Сразу отметить выполненной">
        <ActionIcon size={size === "md" ? "lg" : "md"} variant="light" color="teal" aria-label="Выполнена"
          onClick={(e) => { e.stopPropagation(); taskAction(t, "complete", onDone); }}>✓</ActionIcon>
      </Tooltip>
    </Group>
  );
}
