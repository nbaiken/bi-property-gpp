import { useEffect, useState } from "react";
import { Badge, Select } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { api, errorText } from "../api";
import { HEALTH } from "../lib";
import type { Health, Person } from "../types";

export function HealthBadge({ health }: { health: Health }) {
  const h = HEALTH[health];
  return <Badge color={h.color} variant="light">{h.label}</Badge>;
}

export function DelayBadge({ days, done }: { days: number; done?: boolean }) {
  if (done) return <Badge color="teal" variant="light">выполнено</Badge>;
  if (days > 0) return <Badge color="red" variant="light">+{days} дн</Badge>;
  if (days < 0) return <Badge color="teal" variant="light">−{-days} дн</Badge>;
  return <Badge color="gray" variant="transparent">в срок</Badge>;
}

export const notifyError = (err: unknown, title = "Ошибка") =>
  notifications.show({ color: "red", title, message: errorText(err) });

export const notifyOk = (message: string) => notifications.show({ color: "teal", message });

let peopleCache: Promise<Person[]> | null = null;
export function usePeople(): Person[] {
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    peopleCache ??= api.get<Person[]>("/people/");
    peopleCache.then(setPeople).catch(() => (peopleCache = null));
  }, []);
  return people;
}

/** Выбор человека; люди нужной функции идут первыми. */
export function PersonSelect({
  value,
  onChange,
  functionId,
  roles,
  owners,
  label,
  placeholder = "Не назначен",
  ...rest
}: {
  value: number | null;
  onChange: (id: number | null) => void;
  functionId?: number | null;
  roles?: string[];
  owners?: boolean; // только те, чья роль может быть владельцем (создавать проекты)
  label?: string;
  placeholder?: string;
  size?: string;
  w?: number | string;
  required?: boolean;
}) {
  const people = usePeople().filter((p) => (!roles || roles.includes(p.role ?? "")) && (!owners || p.can_own));
  const match = people.filter((p) => functionId && p.function_id === functionId);
  const rest_ = people.filter((p) => !(functionId && p.function_id === functionId));
  const opt = (p: Person) => ({ value: String(p.id), label: p.function ? `${p.name} · ${p.function}` : p.name });
  const data = match.length
    ? [{ group: "Подходящая роль", items: match.map(opt) }, { group: "Все", items: rest_.map(opt) }]
    : people.map(opt);
  return (
    <Select
      searchable
      clearable
      label={label}
      placeholder={placeholder}
      data={data}
      value={value ? String(value) : null}
      onChange={(v) => onChange(v ? Number(v) : null)}
      nothingFoundMessage="Никого не найдено"
      {...rest}
    />
  );
}

/** Горизонтальная прокрутка с всегда видимой полосой (Mantine прячет её до наведения). */
// tall — для длинных таблиц: высота по экрану, чтобы полоса прокрутки была видна (шапка таблицы залипает)
export function HScroll({ minWidth, tall, children }: { minWidth: number; tall?: boolean; children: React.ReactNode }) {
  return (
    <div className={tall ? "hscroll hscroll-tall" : "hscroll"}>
      <div style={{ minWidth }}>{children}</div>
    </div>
  );
}
