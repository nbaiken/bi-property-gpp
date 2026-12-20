import { useCallback, useEffect, useState } from "react";
import {
  ActionIcon, Alert, Autocomplete, Badge, Button, Card, Checkbox, Group, Loader, Select, SimpleGrid, Stack, Table, Text,
  TextInput, Title, Tooltip,
} from "@mantine/core";
import { modals } from "@mantine/modals";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../../api";
import { notifyError, notifyOk } from "../../components/common";
import type { Milestone, PassportField, ProjectType, Template } from "../../types";

/** Название/блок поля. Поле общее: новое название видно у всех типов, где оно включено. */
function FieldForm({ f, blocks, onSave }: { f?: PassportField; blocks: string[]; onSave: (v: { block: string; label: string }) => Promise<void> }) {
  const [block, setBlock] = useState(f?.block ?? "");
  const [label, setLabel] = useState(f?.label ?? "");
  return (
    <Stack>
      <Autocomplete label="Блок" description="Заголовок группы в паспорте" data={blocks} value={block} onChange={setBlock} />
      <TextInput label="Поле" value={label} onChange={(e) => setLabel(e.currentTarget.value)} data-autofocus />
      {f && f.project_types.length > 1 && (
        <Text size="xs" c="dimmed">Поле есть ещё у других типов: новое название будет у всех.</Text>
      )}
      <Button disabled={!block.trim() || !label.trim()} onClick={() => onSave({ block: block.trim(), label: label.trim() })}>Сохранить</Button>
    </Stack>
  );
}

export default function TypeEditorPage() {
  const { id } = useParams();
  const tid = Number(id);
  const navigate = useNavigate();
  const [types, setTypes] = useState<ProjectType[] | null>(null);
  const [fields, setFields] = useState<PassportField[]>([]);
  const [ms, setMs] = useState<Milestone[]>([]);
  const [tpls, setTpls] = useState<Template[]>([]);
  const [info, setInfo] = useState({ name: "", description: "" });
  const [nb, setNb] = useState("");
  const [nl, setNl] = useState("");

  const load = useCallback(async () => {
    try {
      const [ts, fs, tp] = await Promise.all([
        api.get<ProjectType[]>("/project-types/"),
        api.get<PassportField[]>("/passport-fields/"),
        api.get<Template[]>("/templates/"),
      ]);
      setTypes(ts); setFields(fs); setTpls(tp);
      const t = ts.find((x) => x.id === tid);
      if (t) setInfo({ name: t.name, description: t.description });
    } catch (e) {
      notifyError(e);
    }
  }, [tid]);
  useEffect(() => {
    load();
    api.get<Milestone[]>("/milestones/").then(setMs).catch(notifyError);
  }, [load]);

  if (!types) return <Loader />;
  const t = types.find((x) => x.id === tid);
  if (!t) return <Text>Тип не найден.</Text>;

  const typeName = new Map(types.map((x) => [x.id, x.name]));
  const on = new Set(t.passport_fields);
  const blocks = [...new Set(fields.map((f) => f.block))];
  const own = tpls.filter((x) => x.project_type === tid);
  const others = tpls.filter((x) => x.project_type !== tid);

  const patchType = async (body: Partial<ProjectType>) => {
    try { await api.patch(`/project-types/${tid}/`, body); await load(); } catch (e) { notifyError(e); load(); }
  };
  const toggle = (fid: number, v: boolean) =>
    patchType({ passport_fields: v ? [...t.passport_fields, fid] : t.passport_fields.filter((x) => x !== fid) });
  const move = async (f: PassportField, dir: -1 | 1) => {
    const inBlock = fields.filter((x) => x.block === f.block);
    const i = inBlock.findIndex((x) => x.id === f.id);
    const j = i + dir;
    if (j < 0 || j >= inBlock.length) return;
    [inBlock[i], inBlock[j]] = [inBlock[j], inBlock[i]];
    // порядок общий для всех полей: перенумеровываем весь список, блоки остаются на своих местах
    const all = blocks.flatMap((b) => (b === f.block ? inBlock : fields.filter((x) => x.block === b)));
    try {
      await Promise.all(all.map((x, k) => (x.order !== k * 10 ? api.patch(`/passport-fields/${x.id}/`, { order: k * 10 }) : null)));
      load();
    } catch (e) { notifyError(e); load(); }
  };
  const addField = async () => {
    try {
      const block = nb.trim(), label = nl.trim();
      // в конец своего блока (блоки идут в порядке первого поля, так что новый блок — последним)
      const order = Math.max(0, ...fields.map((x) => x.order)) + 10;
      const f = await api.post<PassportField>("/passport-fields/", { block, label, kind: "text", order });
      await api.patch(`/project-types/${tid}/`, { passport_fields: [...t.passport_fields, f.id] });
      setNl("");
      notifyOk("Поле добавлено");
      load();
    } catch (e) { notifyError(e); }
  };
  const editField = (f: PassportField) => modals.open({
    title: "Поле паспорта",
    children: <FieldForm f={f} blocks={blocks} onSave={async (v) => {
      try { await api.patch(`/passport-fields/${f.id}/`, v); modals.closeAll(); load(); } catch (e) { notifyError(e); }
    }} />,
  });
  const deleteField = (f: PassportField) => modals.openConfirmModal({
    title: `Удалить поле «${f.label}»?`,
    children: <Text size="sm">Поле пропадёт из списка, а заполненные значения в паспортах проектов перестанут показываться.</Text>,
    labels: { confirm: "Удалить", cancel: "Отмена" }, confirmProps: { color: "red" },
    onConfirm: async () => { try { await api.del(`/passport-fields/${f.id}/`); load(); } catch (e) { notifyError(e); } },
  });
  const newTemplate = async () => {
    try {
      const c = await api.post<Template>("/templates/", { project_type: tid, name: `${t.name} — шаблон` });
      navigate(`/settings/templates/${c.id}`);
    } catch (e) { notifyError(e); }
  };
  const copyTemplate = () => {
    let src: string | null = null;
    modals.open({
      title: "Скопировать шаблон из другого типа",
      children: (
        <Stack>
          <Select label="Шаблон" searchable data={others.map((x) => ({ value: String(x.id), label: `${x.name} · ${x.project_type_name} · ver. ${x.version}` }))}
            onChange={(v) => { src = v; }} />
          <Text size="xs" c="dimmed">Получится копия для «{t.name}» — её можно спокойно править, исходный шаблон не изменится.</Text>
          <Button onClick={async () => {
            if (!src) return;
            try {
              const c = await api.post<Template>(`/templates/${src}/duplicate/`);
              await api.patch(`/templates/${c.id}/`, { project_type: tid, name: `${t.name} — ${c.name.replace(/ \(копия\)$/, "")}` });
              modals.closeAll();
              navigate(`/settings/templates/${c.id}`);
            } catch (e) { notifyError(e); }
          }}>Скопировать и открыть</Button>
        </Stack>
      ),
    });
  };

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Тип проекта: {t.name}</Title>
        <Tooltip label={t.project_count ? `По этому типу ${t.project_count} проектов — удалить нельзя` : "Удалить тип"}>
          <Button variant="subtle" color="red" disabled={t.project_count > 0} onClick={() => modals.openConfirmModal({
            title: `Удалить тип «${t.name}»?`, children: <Text size="sm">Шаблоны этого типа тоже удалятся.</Text>,
            labels: { confirm: "Удалить", cancel: "Отмена" }, confirmProps: { color: "red" },
            onConfirm: async () => { try { await api.del(`/project-types/${tid}/`); navigate("/settings/types"); } catch (e) { notifyError(e); } },
          })}>Удалить тип</Button>
        </Tooltip>
      </Group>

      <Card>
        <Title order={5} mb="sm">Основное</Title>
        <SimpleGrid cols={{ base: 1, md: 3 }}>
          <TextInput label="Название" value={info.name} onChange={(e) => setInfo({ ...info, name: e.currentTarget.value })}
            onBlur={() => info.name.trim() && info.name !== t.name && patchType({ name: info.name.trim() })} />
          <TextInput label="Описание" value={info.description} onChange={(e) => setInfo({ ...info, description: e.currentTarget.value })}
            onBlur={() => info.description !== t.description && patchType({ description: info.description })} />
          <Select label="Веха для срока ГПП" description="Прогноз вехи позже срока ГПП — «Выход за срок ГПП»"
            data={ms.map((m) => ({ value: String(m.id), label: `${m.code} ${m.name}` }))}
            value={t.key_milestone ? String(t.key_milestone) : null}
            onChange={(v) => patchType({ key_milestone: v ? Number(v) : null })} clearable />
        </SimpleGrid>
      </Card>

      <Card>
        <Group justify="space-between" mb={4}>
          <Title order={5}>Паспорт проекта</Title>
          <Text size="sm" c="dimmed">включено {on.size} из {fields.length}</Text>
        </Group>
        <Text size="xs" c="dimmed" mb="sm">
          Отметьте поля, которые нужны в паспорте проектов этого типа. Список полей общий: одно поле можно включить у нескольких типов, а переименование поменяет его везде.
        </Text>
        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
          {blocks.map((b) => {
            const list = fields.filter((f) => f.block === b);
            return (
              <div key={b}>
                <Text size="xs" fw={700} tt="uppercase" c="dimmed" mb={4}>{b}</Text>
                <Stack gap={2}>
                  {list.map((f, i) => {
                    const elsewhere = f.project_types.filter((x) => x !== tid).map((x) => typeName.get(x)).filter(Boolean);
                    const atAllOthers = elsewhere.length === types.length - 1; // «у всех» не пишем — это обычный случай
                    return (
                      <Group key={f.id} justify="space-between" wrap="nowrap" py={2}>
                        <Checkbox checked={on.has(f.id)} onChange={(e) => toggle(f.id, e.currentTarget.checked)}
                          label={<>{f.label}{elsewhere.length > 0 && !atAllOthers && <Text span size="xs" c="dimmed"> · ещё у: {elsewhere.join(", ")}</Text>}</>} />
                        <Group gap={0} wrap="nowrap">
                          <ActionIcon variant="subtle" color="gray" size="sm" aria-label="Выше" disabled={i === 0} onClick={() => move(f, -1)}>↑</ActionIcon>
                          <ActionIcon variant="subtle" color="gray" size="sm" aria-label="Ниже" disabled={i === list.length - 1} onClick={() => move(f, 1)}>↓</ActionIcon>
                          <ActionIcon variant="subtle" color="gray" size="sm" aria-label="Переименовать" onClick={() => editField(f)}>✎</ActionIcon>
                          {elsewhere.length === 0 && (
                            <ActionIcon variant="subtle" color="red" size="sm" aria-label="Удалить поле" onClick={() => deleteField(f)}>✕</ActionIcon>
                          )}
                        </Group>
                      </Group>
                    );
                  })}
                </Stack>
              </div>
            );
          })}
        </SimpleGrid>
        <Group mt="md" align="flex-end">
          <Autocomplete size="xs" label="Блок" placeholder="Например, Экономика" data={blocks} value={nb} onChange={setNb} w={200} />
          <TextInput size="xs" label="Новое поле" placeholder="Например, Кол-во мест" value={nl} onChange={(e) => setNl(e.currentTarget.value)} w={260}
            onKeyDown={(e) => e.key === "Enter" && nb.trim() && nl.trim() && addField()} />
          <Button size="xs" disabled={!nb.trim() || !nl.trim()} onClick={addField}>+ Добавить поле</Button>
        </Group>
      </Card>

      <Card>
        <Group justify="space-between" mb="sm">
          <Title order={5}>Шаблоны графика</Title>
          <Group gap="xs">
            {others.length > 0 && <Button size="xs" variant="default" onClick={copyTemplate}>Скопировать из другого типа</Button>}
            <Button size="xs" onClick={newTemplate}>+ Пустой шаблон</Button>
          </Group>
        </Group>
        {!t.ready_templates && (
          <Alert color="orange" mb="sm">
            Нет действующего шаблона ver. 2 — проект этого типа пока не создать. Проще всего скопировать похожий шаблон из другого типа и поправить.
          </Alert>
        )}
        {own.length > 0 && (
          <Table highlightOnHover fz="sm">
            <Table.Tbody>
              {own.map((x) => (
                <Table.Tr key={x.id} className="clickable" onClick={() => navigate(`/settings/templates/${x.id}`)}>
                  <Table.Td fw={600}>{x.name}</Table.Td>
                  <Table.Td>{x.task_count} задач</Table.Td>
                  <Table.Td>
                    <Badge color={x.version === 2 ? "indigo" : "gray"} variant="light" mr={4}>ver. {x.version}</Badge>
                    {x.is_draft && <Badge color="orange" variant="light" mr={4}>черновик</Badge>}
                    {!x.is_active && <Badge color="gray" variant="light">выключен</Badge>}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Card>
    </Stack>
  );
}
