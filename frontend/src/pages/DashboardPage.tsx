import { useEffect, useMemo, useState } from "react";
import { Badge, Box, Card, Group, Loader, SegmentedControl, Select, SimpleGrid, Stack, Switch, Table, Text, Title } from "@mantine/core";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth/AuthContext";
import { Gantt, GanttLegend, type GanttMode, type GanttRow } from "../components/Gantt";
import { notifyError } from "../components/common";
import { PortfolioRoadmap, type DashProject } from "../components/PortfolioRoadmap";
import { fmtDate } from "../lib";
import type { City, Health } from "../types";
import { brand } from "../theme";
import { heroStyle } from "../brand/assets";
import { chunk, DeckButtons, part, type Slide } from "../export/Deck";

const BADGE: Record<Health, { bg: string; color: string }> = {
  ok: { bg: "#E7F6EE", color: "#2FA36B" },
  late: { bg: "#FFF5E1", color: "#B07400" },
  over: { bg: "#FDECEC", color: "#E5484D" },
  paused: { bg: "#F1F3F5", color: "#6B7280" },
  draft: { bg: "#EEF0FA", color: brand.indigo },
};

const LEGEND_STATUSES = [
  { text: "в графике", ...BADGE.ok },
  { text: "отставание +N дн", ...BADGE.late },
  { text: "ГПП +N дн — прогноз позже срока ГПП", ...BADGE.over },
  { text: "приостановлен", ...BADGE.paused },
];

function badgeText(p: DashProject) {
  if (p.health === "over") return `ГПП +${p.gpp_over_days} дн`;
  if (p.health === "late") return `отставание +${p.delay} дн`;
  return p.health_label.toLowerCase();
}

function toRow(p: DashProject): GanttRow {
  return {
    id: p.id,
    label: p.name,
    muted: p.status === "paused",
    segments: p.segments.map((s) => ({ color: s.color, label: s.group, base: s.base, forecast: s.forecast })),
    marks: p.milestones.filter((m) => ["КТ7", "КТ9"].includes(m.code)).map((m) => ({ label: `${m.code} ${m.name}`, base: m.base, forecast: m.forecast, done: m.done })),
    badge: { text: badgeText(p), ...BADGE[p.health] },
  };
}

function Kpi({ label, value, note, color }: { label: string; value: React.ReactNode; note?: string; color?: string }) {
  return (
    <Card padding="md">
      <Text size="xs" c="dimmed" fw={600} tt="uppercase">{label}</Text>
      <Text fz={28} fw={700} c={color} lh={1.2} mt={4}>{value}</Text>
      {note && <Text size="xs" c="dimmed">{note}</Text>}
    </Card>
  );
}

const NOWRAP = { whiteSpace: "nowrap" } as const;

/** Слайды дашборда с текущими фильтрами: обложка с KPI, дорожные карты, сводная таблица. */
function dashboardSlides({ rows, kpis, filters, mode }: { rows: DashProject[]; kpis: React.ReactNode; filters: string; mode: GanttMode }): Slide[] {
  const out: Slide[] = [{
    title: "Портфель BI Property", cover: true,
    body: (
      <Stack h="100%" gap="lg" p={36}>
        <Card p={36} style={{ ...heroStyle(0), flex: 1, borderRadius: 20 }}>
          <Text size="md" fw={600} tt="uppercase" opacity={0.8}>Daily Management</Text>
          <Title order={1} c="white" fz={56}>Портфель BI Property</Title>
          <Text fz="xl" opacity={0.9}>Проектов: {rows.length} · данные на {fmtDate(new Date().toISOString())}</Text>
          {filters && <Text fz="md" opacity={0.85}>Фильтр: {filters}</Text>}
        </Card>
        {kpis}
        <Text size="xs" c="dimmed">Отставание проекта — сдвиг ключевой вехи (ввод / старт продаж) от плана в календарных днях; минус — опережение. gpp.biproperty.kz</Text>
      </Stack>
    ),
  }];
  const roadmap = (title: string, ps: DashProject[], marksLabel: string) => {
    const parts = chunk(ps, 9);
    parts.forEach((rs, i) => out.push({
      title: part(title, i, parts.length),
      body: (
        <Card>
          <GanttLegend groups={rs.flatMap((p) => p.segments)} mode={mode} marksLabel={marksLabel} statuses={LEGEND_STATUSES} />
          <Gantt rows={rs.map(toRow)} mode={mode} labelWidth={240} />
        </Card>
      ),
    }));
  };
  const smr = rows.filter((p) => p.stage === "construction");
  if (smr.length) roadmap("Дорожная карта: проекты в стадии СМР", smr, "Старт продаж / ввод");
  const persp = rows.filter((p) => p.stage !== "construction");
  [...new Set(persp.map((p) => p.city))].sort((a, b) => a.localeCompare(b, "ru"))
    .forEach((c) => roadmap(`Перспективные проекты · ${c}`, persp.filter((p) => p.city === c), "Старт продаж / ввод"));

  const parts = chunk(rows, 12);
  parts.forEach((rs, i) => out.push({
    title: part("Сводка по проектам", i, parts.length),
    body: (
      <Card padding="sm">
        <Table fz="xs" verticalSpacing={7}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Проект</Table.Th><Table.Th>Город</Table.Th><Table.Th>Тип</Table.Th><Table.Th>Стадия</Table.Th>
              <Table.Th>Ключевая веха</Table.Th><Table.Th>План</Table.Th><Table.Th>Прогноз</Table.Th><Table.Th>Срок ГПП</Table.Th>
              <Table.Th ta="right">ГПР</Table.Th><Table.Th>Статус</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rs.map((p) => (
              <Table.Tr key={p.id}>
                <Table.Td fw={600} style={{ whiteSpace: "normal" }}>{p.is_priority ? "★ " : ""}{p.name}</Table.Td>
                <Table.Td>{p.city}</Table.Td>
                <Table.Td>{p.type}</Table.Td>
                <Table.Td>{p.stage === "construction" ? "СМР" : "Перспективный"}</Table.Td>
                <Table.Td style={NOWRAP}>{p.key_milestone ?? "—"}</Table.Td>
                <Table.Td>{fmtDate(p.key_base)}</Table.Td>
                <Table.Td>{fmtDate(p.key_forecast)}</Table.Td>
                <Table.Td>{fmtDate(p.gpp_deadline)}</Table.Td>
                <Table.Td ta="right">{p.tasks_done}/{p.tasks_total}</Table.Td>
                <Table.Td><Badge variant="light" style={{ background: BADGE[p.health].bg, color: BADGE[p.health].color }}>{badgeText(p)}</Badge></Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Card>
    ),
  }));
  return out;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<{ projects: DashProject[] } | null>(null);
  const [dict, setDict] = useState<City[]>([]);
  // фильтры живут в адресе — «Назад» из проекта возвращает их как были
  const [q, setQ] = useSearchParams();
  const get = (k: string) => q.get(k);
  const set = (k: string, v: string | null, dflt?: string) => setQ((prev) => {
    const n = new URLSearchParams(prev);
    if (v && v !== dflt) n.set(k, v); else n.delete(k);
    return n;
  }, { replace: true });
  const dir = get("dir") ?? (user?.role === "region_director" && user.directorate ? String(user.directorate) : null);
  const type = get("type"), owner = get("owner"), stage = get("stage") ?? "all", city = get("city") ?? "all";
  const mode = (get("view") ?? "both") as GanttMode, prio = get("prio") === "1";

  useEffect(() => {
    api.get<{ projects: DashProject[] }>("/dashboard/").then(setData).catch(notifyError);
    api.get<City[]>("/cities/").then(setDict).catch(notifyError);
  }, []);

  const rows = useMemo(() => (data?.projects ?? []).filter((p) =>
    (!dir || String(p.directorate_id) === dir) && (!type || p.type === type) && (!prio || p.is_priority) &&
    (!owner || String(p.owner_id) === owner) && (stage === "all" || p.stage === stage)), [data, dir, type, owner, stage, prio]);

  if (!data) return <Loader />;
  const uniq = <T,>(xs: T[]) => [...new Set(xs)];
  const all = data.projects;
  // города для вкладок — из справочника (с учётом выбранного управления) и из проектов:
  // раньше брались только из перспективных проектов, и город без них (Атырау) пропадал
  const cities = uniq([
    ...dict.filter((c) => !dir || String(c.directorate) === dir).map((c) => c.name),
    ...rows.map((p) => p.city),
  ]).sort((a, b) => a.localeCompare(b, "ru"));
  const kpiRows = rows.filter((p) => city === "all" || p.city === city);
  const area = (ps: DashProject[]) => (ps.reduce((s, p) => s + Number(p.area_m2 || 0), 0) / 1000).toFixed(1).replace(".", ",");
  const byType = (t: string) => kpiRows.filter((p) => p.type === t);
  const smr = kpiRows.filter((p) => p.stage === "construction");
  const kpiGrid = (
    <SimpleGrid cols={{ base: 2, sm: 3, lg: 6 }}>
      <Kpi label="Проектов" value={kpiRows.length} note={`${area(kpiRows)} тыс. м²`} />
      <Kpi label="Продажа" value={byType("Продажа").length} note={`${area(byType("Продажа"))} тыс. м²`} />
      <Kpi label="Asset" value={byType("Asset").length} note={`${area(byType("Asset"))} тыс. м²`} />
      <Kpi label="CI" value={byType("CI").length} note={`${area(byType("CI"))} тыс. м²`} />
      <Kpi label="В графике" value={kpiRows.filter((p) => p.health === "ok").length} color="teal" />
      <Kpi label="Отстают" value={kpiRows.filter((p) => p.health === "late" || p.health === "over").length} color="red"
        note={`за срок ГПП: ${kpiRows.filter((p) => p.health === "over").length}`} />
    </SimpleGrid>
  );
  const dirName = dir ? all.find((p) => String(p.directorate_id) === dir)?.directorate : null;
  const ownerName = owner ? all.find((p) => String(p.owner_id) === owner)?.owner : null;
  const filters = [dirName, type, ownerName, stage === "prospect" ? "перспективные" : stage === "construction" ? "строительство" : null,
    prio ? "только приоритетные" : null, city !== "all" ? city : null].filter(Boolean).join(" · ");
  // колода строится при каждой отрисовке, но это только описание слайдов — рисуются они по кнопке
  const slides = dashboardSlides({ rows: kpiRows, kpis: kpiGrid, filters, mode });

  return (
    <Stack>
      <Card p="xl" style={{ ...heroStyle(200), position: "relative" }}>
        <Text size="xs" fw={600} tt="uppercase" opacity={0.8}>Daily Management</Text>
        <Title order={1} c="white">Портфель BI Property</Title>
        <Text opacity={0.85}>Проектов: {kpiRows.length} из {all.length} · данные на {fmtDate(new Date().toISOString())}</Text>
        <Box visibleFrom="sm" style={{ position: "absolute", top: 16, right: 16 }}>
          <DeckButtons slides={slides} deck="Портфель BI Property" file="ГПП — Дашборд" variant="white" />
        </Box>
      </Card>

      <Group gap="sm" wrap="wrap">
        <Select placeholder="Все управления" clearable data={uniq(all.map((p) => `${p.directorate_id}|${p.directorate}`)).map((s) => ({ value: s.split("|")[0], label: s.split("|")[1] }))} value={dir} onChange={(v) => set("dir", v)} w={180} />
        <Select placeholder="Все типы" clearable data={uniq(all.map((p) => p.type))} value={type} onChange={(v) => set("type", v)} w={150} />
        <Select placeholder="Все владельцы" clearable data={uniq(all.map((p) => `${p.owner_id}|${p.owner}`)).map((s) => ({ value: s.split("|")[0], label: s.split("|")[1] }))} value={owner} onChange={(v) => set("owner", v)} w={240} />
        <SegmentedControl value={stage} onChange={(v) => set("stage", v, "all")} data={[{ value: "all", label: "Все" }, { value: "prospect", label: "Перспективные" }, { value: "construction", label: "Строительство" }]} />
        <Switch label="Только приоритетные ★" checked={prio} onChange={(e) => set("prio", e.currentTarget.checked ? "1" : null)} />
      </Group>

      {kpiGrid}

      {smr.length > 0 && (
        <Card>
          <Title order={4} mb="xs">Дорожная карта: проекты в стадии СМР</Title>
          <GanttLegend groups={smr.flatMap((p) => p.segments)} mode={mode} marksLabel="Старт продаж / ввод" statuses={LEGEND_STATUSES} />
          <Gantt rows={smr.map(toRow)} mode={mode} onRowClick={(id) => navigate(`/projects/${id}`)} />
        </Card>
      )}

      <PortfolioRoadmap rows={rows.filter((p) => p.stage !== "construction")} cities={cities} city={city} onCity={(c) => set("city", c, "all")} mode={mode} onMode={(m) => set("view", m, "both")}
        onOpen={(id) => navigate(`/projects/${id}`)} />
      <Text size="xs" c="dimmed" ta="right">Отставание проекта — сдвиг ключевой вехи (ввод / старт продаж) от плана в календарных днях; минус — опережение.</Text>
    </Stack>
  );
}
