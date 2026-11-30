import dayjs from "dayjs";
import "dayjs/locale/ru";
import type { Role } from "./api";
import type { Health, TaskState } from "./types";

dayjs.locale("ru");

export const fmtDate = (s?: string | null) => (s ? dayjs(s).format("DD.MM.YYYY") : "—");
export const fmtDateTime = (s?: string | null) => (s ? dayjs(s).format("DD.MM.YYYY HH:mm") : "—");
export const iso = (d: Date | string | null | undefined) => (d ? dayjs(d).format("YYYY-MM-DD") : null);
export const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export const HEALTH: Record<Health, { label: string; color: string }> = {
  ok: { label: "В графике", color: "teal" },
  late: { label: "Задержка вех", color: "orange" },
  over: { label: "Выход за срок ГПП", color: "red" },
  paused: { label: "Приостановлен", color: "gray" },
  draft: { label: "Черновик", color: "indigo" },
};

export const STATUS: Record<string, string> = {
  draft: "Черновик",
  active: "В работе",
  paused: "Приостановлен",
  done: "Завершён",
  archived: "Архив",
};

export const STAGE: Record<string, string> = {
  prospect: "Перспективный",
  construction: "Строительство",
};

export const ROLE: Record<Role, string> = {
  ceo: "CEO",
  dev_director: "Директор по развитию",
  region_director: "Директор управления",
  region_dev_director: "Директор по развитию управления",
  dev_head: "Руководитель отдела развития",
  dev_manager: "Менеджер по развитию",
  executor: "Исполнитель",
};

/** Роли, которые ведут проекты (рабочее место, создание). */
export const WORKS_ON_PROJECTS = new Set<string>(["dev_director", "region_dev_director", "dev_head", "dev_manager"]);
/** Кто может быть владельцем проекта. */
export const OWNER_ROLES = ["dev_director", "region_dev_director", "dev_head", "dev_manager"];

export const TIER_NAMES: Record<number, string> = {
  2: "Руководитель отдела развития",
  3: "Директор по развитию управления",
  4: "Директор управления / Директор по развитию",
  5: "CEO",
};

export const TASK_STATE: Record<TaskState, { label: string; color: string }> = {
  planned: { label: "Запланирована", color: "gray" },
  should_start: { label: "Пора начать", color: "orange" },
  in_progress: { label: "В работе", color: "royal" },
  done: { label: "Выполнена", color: "teal" },
};

/** «через 5 дн» / «сегодня» / «просрочено на 3 дн». */
export function dueText(finish: string | null, done = false): { text: string; color?: string } {
  if (!finish || done) return { text: "" };
  const days = dayjs(finish).startOf("day").diff(dayjs().startOf("day"), "day");
  if (days < 0) return { text: `просрочено на ${-days} дн`, color: "red" };
  if (days === 0) return { text: "сегодня", color: "orange" };
  if (days <= 7) return { text: `через ${days} дн`, color: "orange" };
  return { text: `через ${days} дн` };
}
