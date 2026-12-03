import { useEffect, useState } from "react";
import { SimpleGrid, Stack, Title } from "@mantine/core";
import { api } from "../../api";
import { Crud } from "../../components/Crud";
import type { Named } from "../../types";

export default function DictionariesPage() {
  const [dirs, setDirs] = useState<Named[]>([]);
  useEffect(() => { api.get<Named[]>("/directorates/").then(setDirs).catch(() => {}); }, []);
  return (
    <Stack>
      <Title order={2}>Справочники</Title>
      <SimpleGrid cols={{ base: 1, lg: 2 }}>
        <Crud title="Управления" path="/directorates/" fields={[{ key: "name", label: "Название" }]}
          hint="Север, Юг… После добавления обновите страницу, чтобы выбрать новое управление у города." />
        <Crud title="Города" path="/cities/" fields={[
          { key: "name", label: "Город" },
          { key: "directorate", label: "Управление", type: "select", options: dirs.map((d) => ({ value: String(d.id), label: d.name })) },
        ]} />
        <Crud title="Функции (ответственные в задачах)" path="/functions/" fields={[
          { key: "name", label: "Функция" }, { key: "order", label: "Порядок", type: "number" },
        ]} hint="Юрист, ГИП, Специалист ОКА… Подсказывают, кого назначать исполнителем." />
        <Crud title="Ключевые вехи" path="/milestones/" fields={[
          { key: "code", label: "Код", width: 70 }, { key: "name", label: "Название" }, { key: "order", label: "Порядок", type: "number" },
        ]} />
      </SimpleGrid>
    </Stack>
  );
}
