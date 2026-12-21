// Регламент «Процесс согласования проекта BI Property» — матрица ответственности (RACI).
// Источник: 01_Цепочка_согласования_проектов_BI_Property.pdf (Развитие, 14.12.2026).
// Чтобы поправить отметку — меняйте строку роли в `matrix`: одна буква на этап, «.» — пусто.

export type Mark = "У" | "A" | "R" | "C";

export type Stage = { name: string; note: string; tone?: "dark" | "accent" };
export type Span = { label: string; span: number; tone?: "dark" | "accent" | "light" | "muted" };
export type Role = { name: string; tone: "main" | "dark" | "light" };

export const owners: Span[] = [
  { label: "Владелец: Развитие", span: 12, tone: "dark" },
  { label: "Владелец: Техотдел", span: 9, tone: "accent" },
];

export const phases: Span[] = [
  { label: "Инициация", span: 4, tone: "muted" },
  { label: "ЭП · 2,5 мес", span: 3, tone: "muted" },
  { label: "РП · срок от комитета по планировкам", span: 8, tone: "light" },
  { label: "ГЭ", span: 1, tone: "muted" },
  { label: "Выход на рынок", span: 3, tone: "muted" },
  { label: "СМР", span: 2, tone: "muted" },
];

export const stages: Stage[] = [
  { name: "Пре-концепт", note: "гипотеза" },
  { name: "ФМ-0", note: "экспресс" },
  { name: "ТЗ", note: "концепт" },
  { name: "Концепт", note: "альбом" },
  { name: "МИК", note: "ФМ-1" },
  { name: "Пред-БИК", note: "акционеры" },
  { name: "ЭП", note: "разработка" },
  { name: "Смета В0", note: "по ЭП" },
  { name: "ЭП", note: "комитет +дизайн" },
  { name: "БИК", note: "акционеры" },
  { name: "Комплекс Маркетинга", note: "продукт" },
  { name: "Pre-Sale", note: "брони" },
  { name: "РП", note: "комитет" },
  { name: "ФМ-2", note: "комитет" },
  { name: "Проектный", note: "комитет", tone: "dark" },
  { name: "ГЭ", note: "3 мес" },
  { name: "Смета В1", note: "1 мес" },
  { name: "ФМ-3", note: "комитет" },
  { name: "Генподряд", note: "договор" },
  { name: "Старт", note: "СМР", tone: "accent" },
  { name: "ПК", note: "контроль" },
];

export const roles: Role[] = [
  { name: "Развитие", tone: "main" },
  { name: "Коммерция", tone: "main" },
  { name: "Финансы", tone: "main" },
  { name: "Техотдел", tone: "main" },
  { name: "Asset / оператор", tone: "main" },
  { name: "Директор Север", tone: "dark" },
  { name: "CEO BI Property", tone: "dark" },
  { name: "Генподряд", tone: "light" },
];

// Этапы:          1234567890123456789012345678901 (21 этап)
const rows: Record<string, string> = {
  "Развитие":         "AAAAAAA.AAAC.CC......",
  "Коммерция":        "CCCCCCCCCCCA.CC..CC.C",
  "Финансы":          ".CC.RR.CCRCC.AC.CAC.C",
  "Техотдел":         "CCCCCC.ARC..ACAAACAAA",
  "Asset / оператор": "..CC......CCCC.CCCCCC",
  "Директор Север":   ".У.УCCУУCCУ..CC..УУУУ",
  "CEO BI Property":  "....УУ..CC....У......",
  "Генподряд":        "..............R.R.RRR",
};

export const matrix: (Mark | null)[][] = roles.map((r) => {
  const row = rows[r.name];
  if (row.length !== stages.length) throw new Error(`Регламент: у роли «${r.name}» ${row.length} отметок вместо ${stages.length}`);
  return [...row].map((ch) => (ch === "." ? null : (ch as Mark)));
});

export const legend: { mark: Mark; label: string }[] = [
  { mark: "У", label: "утверждает" },
  { mark: "A", label: "отвечает за результат" },
  { mark: "R", label: "исполнитель" },
  { mark: "C", label: "консультирует" },
];
