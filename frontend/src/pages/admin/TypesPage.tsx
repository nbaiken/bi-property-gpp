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
      ]} hint={"Тип задаёт ключевую веху (прогноз позже срока ГПП — «Выход за срок ГПП») и список шаблонов. "
        + "Чтобы по новому типу можно было создать проект, заведите для него шаблон в разделе «Шаблоны»."} />
      <Crud title="Поля паспорта" path="/passport-fields/" fields={[
        { key: "block", label: "Блок", width: 160 },
        { key: "label", label: "Поле", width: 260 },
        { key: "project_type", label: "Только для типа", type: "select", width: 180, placeholder: "Все типы",
          options: types.map((t) => ({ value: String(t.id), label: t.name })) },
        { key: "order", label: "Порядок", type: "number" },
      ]} newDefaults={{ block: "Паспорт", kind: "text", order: 100 }}
        hint="Паспорт общий для всех типов. Укажите тип, только если поле нужно лишь ему (например, «Кол-во мест» для школ)." />
    </Stack>
  );
}
