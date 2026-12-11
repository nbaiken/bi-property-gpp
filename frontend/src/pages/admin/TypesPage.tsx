import { useEffect, useState } from "react";
import { Stack, Title } from "@mantine/core";
import { api } from "../../api";
import { Crud } from "../../components/Crud";
import type { Milestone, ProjectType } from "../../types";

export default function TypesPage() {
  const [ms, setMs] = useState<Milestone[]>([]);
  const [types, setTypes] = useState<ProjectType[]>([]);
  useEffect(() => {
    api.get<Milestone[]>("/milestones/").then(setMs).catch(() => {});
    api.get<ProjectType[]>("/project-types/").then(setTypes).catch(() => {});
  }, []);
  return (
    <Stack>
      <Title order={2}>Типы проектов и паспорт</Title>
      <Crud title="Типы проектов" path="/project-types/" fields={[
        { key: "name", label: "Название" },
        { key: "description", label: "Описание", width: 320 },
        { key: "key_milestone", label: "Веха для срока ГПП", type: "select", width: 220,
          options: ms.map((m) => ({ value: String(m.id), label: `${m.code} ${m.name}` })) },
      ]} hint="Ключевая веха сравнивается со сроком ГПП: прогноз позже срока — «Выход за срок ГПП»." />
      <Crud title="Поля паспорта" path="/passport-fields/" fields={[
        { key: "project_type", label: "Тип проекта", type: "select", width: 140, options: types.map((t) => ({ value: String(t.id), label: t.name })) },
        { key: "block", label: "Блок", width: 130 },
        { key: "label", label: "Поле", width: 220 },
        { key: "kind", label: "Вид", type: "select", width: 150, options: [
          { value: "text", label: "Текст" }, { value: "number", label: "Число" }, { value: "money", label: "Деньги, млрд ₸" },
          { value: "area", label: "Площадь, м²" }, { value: "date", label: "Дата" }] },
        { key: "required", label: "Обяз.", type: "bool" },
        { key: "order", label: "Порядок", type: "number" },
      ]} newDefaults={{ block: "Паспорт", kind: "text", order: 100 }} />
    </Stack>
  );
}
