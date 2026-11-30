import dayjs from "dayjs";
import "dayjs/locale/ru";
import type { Role } from "./api";
import type { Health } from "./types";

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
  dev_head: "Руководитель отдела развития",
  dev_manager: "Менеджер по развитию",
  executor: "Исполнитель",
};

/** Роли, которые ведут проекты (рабочее место, создание). */
export const WORKS_ON_PROJECTS = new Set<string>(["dev_director", "dev_head", "dev_manager"]);
