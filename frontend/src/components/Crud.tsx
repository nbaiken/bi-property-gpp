import { useCallback, useEffect, useState } from "react";
import { ActionIcon, Button, Card, NumberInput, Select, Switch, Table, Text, TextInput, Title } from "@mantine/core";
import { modals } from "@mantine/modals";
import { api } from "../api";
import { HScroll, notifyError, notifyOk } from "./common";

export interface Field {
  key: string;
  label: string;
  type?: "text" | "number" | "select" | "bool";
  options?: { value: string; label: string }[];
  width?: number;
  placeholder?: string;
}

type Row = Record<string, unknown> & { id: number };

/** Простой справочник: строки редактируются прямо в таблице, сохранение по полю. */
export function Crud({ title, path, fields, newDefaults = {}, hint }: {
  title: string;
  path: string;
  fields: Field[];
  newDefaults?: Record<string, unknown>;
  hint?: string;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [draft, setDraft] = useState<Record<string, unknown>>(newDefaults);
  const load = useCallback(() => api.get<Row[]>(path).then(setRows).catch(notifyError), [path]);
  useEffect(() => { load(); }, [load]);

  const save = async (id: number, key: string, value: unknown) => {
    try {
      await api.patch(`${path}${id}/`, { [key]: value });
      setRows((rs) => rs.map((r) => (r.id === id ? { ...r, [key]: value } : r)));
    } catch (e) {
      notifyError(e);
      load();
    }
  };
  const input = (f: Field, value: unknown, onChange: (v: unknown) => void, commit?: (v: unknown) => void) => {
    if (f.type === "bool") return <Switch checked={Boolean(value)} onChange={(e) => { onChange(e.currentTarget.checked); commit?.(e.currentTarget.checked); }} />;
    if (f.type === "select") return <Select size="xs" w={f.width} data={f.options ?? []} value={value == null ? null : String(value)} placeholder={f.placeholder}
      onChange={(v) => { const n = v == null ? null : isNaN(Number(v)) ? v : Number(v); onChange(n); commit?.(n); }} clearable />;
    if (f.type === "number") return <NumberInput size="xs" w={f.width ?? 90} value={(value as number) ?? ""} onChange={onChange} onBlur={() => commit?.(value)} />;
    return <TextInput size="xs" w={f.width} value={(value as string) ?? ""} onChange={(e) => onChange(e.currentTarget.value)} onBlur={(e) => commit?.(e.currentTarget.value)} />;
  };

  return (
    <Card>
      <Title order={5}>{title}</Title>
      {hint && <Text size="xs" c="dimmed" mb="xs">{hint}</Text>}
      <HScroll minWidth={600}>
      <Table fz="sm" verticalSpacing={4}>
        <Table.Thead>
          <Table.Tr>{fields.map((f) => <Table.Th key={f.key}>{f.label}</Table.Th>)}<Table.Th w={40} /></Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((r) => (
            <Table.Tr key={r.id}>
              {fields.map((f) => (
                <Table.Td key={f.key}>
                  {input(f, r[f.key], (v) => setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, [f.key]: v } : x))), (v) => save(r.id, f.key, v))}
                </Table.Td>
              ))}
              <Table.Td>
                <ActionIcon variant="subtle" color="red" aria-label="Удалить" onClick={() => modals.openConfirmModal({
                  title: "Удалить запись?",
                  onConfirm: async () => { try { await api.del(`${path}${r.id}/`); load(); } catch (e) { notifyError(e, "Не удалось удалить (запись используется?)"); } },
                })}>✕</ActionIcon>
              </Table.Td>
            </Table.Tr>
          ))}
          <Table.Tr>
            {fields.map((f) => <Table.Td key={f.key}>{input(f, draft[f.key], (v) => setDraft({ ...draft, [f.key]: v }))}</Table.Td>)}
            <Table.Td>
              <Button size="xs" onClick={async () => {
                try { await api.post(path, draft); setDraft(newDefaults); notifyOk("Добавлено"); load(); } catch (e) { notifyError(e); }
              }}>+</Button>
            </Table.Td>
          </Table.Tr>
        </Table.Tbody>
      </Table>
      </HScroll>
    </Card>
  );
}
