import { ActionIcon, Badge, Button, Group, Menu, Text, Tooltip } from "@mantine/core";
import { modals } from "@mantine/modals";
import { api } from "../api";
import { dueText, fmtDate, TASK_STATE } from "../lib";
import type { Impact, Task } from "../types";
import { notifyError } from "./common";
import { notifyImpact } from "./TaskDialogs";

/** Переходы статуса задачи: начать, выполнить, вернуть в план, снять отметку. */
export async function taskAction(t: Task, action: "start" | "stop" | "complete" | "reopen", onDone: () => void) {
  try {
    const r = await api.post<{ impact?: Impact }>(`/tasks/${t.id}/${action}/`, {});
    notifyImpact(r.impact);
    onDone();
  } catch (e) {
    notifyError(e);
  }
}

/** Статус задачи; если можно менять — по клику меню переходов. */
export function TaskStateBadge({ t, canEdit, canReopen, onDone }: { t: Task; canEdit: boolean; canReopen?: boolean; onDone: () => void }) {
  const s = TASK_STATE[t.state];
  const badge = (
    <Badge color={s.color} variant={t.state === "in_progress" ? "filled" : "light"} className={canEdit ? "clickable" : undefined}
      rightSection={canEdit ? "▾" : undefined}>
      {s.label}
    </Badge>
  );
  if (!canEdit) return badge;
  return (
    <Menu position="bottom-start" withinPortal>
      <Menu.Target>{badge}</Menu.Target>
      <Menu.Dropdown>
        {t.state !== "done" && t.state !== "in_progress" && <Menu.Item onClick={() => taskAction(t, "start", onDone)}>▶ Взять в работу</Menu.Item>}
        {t.state === "in_progress" && <Menu.Item onClick={() => taskAction(t, "stop", onDone)}>⏸ Вернуть в план</Menu.Item>}
        {t.state !== "done" && <Menu.Item color="teal" onClick={() => taskAction(t, "complete", onDone)}>✓ Выполнена (сегодня)</Menu.Item>}
        {t.state === "done" && (canReopen
          ? <Menu.Item onClick={() => modals.openConfirmModal({ title: "Снять отметку о выполнении?", onConfirm: () => taskAction(t, "reopen", onDone) })}>↩ Снять отметку</Menu.Item>
          : <Menu.Item disabled>Снять отметку может владелец проекта</Menu.Item>)}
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
export function TaskMainAction({ t, canEdit, size = "xs", onDone }: { t: Task; canEdit: boolean; size?: "xs" | "sm" | "md"; onDone: () => void }) {
  if (t.done) {
    return <Badge size="lg" color="teal" variant="light">✓ {fmtDate(t.actual_finish)}</Badge>;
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
