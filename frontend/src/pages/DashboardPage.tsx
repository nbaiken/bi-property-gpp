import { useEffect, useMemo, useState } from "react";
import { Card, Group, Loader, SegmentedControl, Select, SimpleGrid, Stack, Switch, Text, Title } from "@mantine/core";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth/AuthContext";
import { Gantt, GanttLegend, type GanttMode, type GanttRow } from "../components/Gantt";
import { notifyError } from "../components/common";
import { PortfolioRoadmap, type DashProject } from "../components/PortfolioRoadmap";
import { fmtDate } from "../lib";
import type { City, Health } from "../types";
import { brand } from "../theme";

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

  return (
    <Stack>
      <Card p="xl" style={{ background: `linear-gradient(110deg, ${brand.navy} 0%, ${brand.indigo} 60%, ${brand.violet} 100%)`, color: "#fff", border: 0 }}>
        <Text size="xs" fw={600} tt="uppercase" opacity={0.8}>Daily Management</Text>
        <Title order={1} c="white">Портфель BI Property</Title>
        <Text opacity={0.85}>Проектов: {kpiRows.length} из {all.length} · данные на {fmtDate(new Date().toISOString())}</Text>
      </Card>

      <Group gap="sm" wrap="wrap">
        <Select placeholder="Все управления" clearable data={uniq(all.map((p) => `${p.directorate_id}|${p.directorate}`)).map((s) => ({ value: s.split("|")[0], label: s.split("|")[1] }))} value={dir} onChange={(v) => set("dir", v)} w={180} />
        <Select placeholder="Все типы" clearable data={uniq(all.map((p) => p.type))} value={type} onChange={(v) => set("type", v)} w={150} />
        <Select placeholder="Все владельцы" clearable data={uniq(all.map((p) => `${p.owner_id}|${p.owner}`)).map((s) => ({ value: s.split("|")[0], label: s.split("|")[1] }))} value={owner} onChange={(v) => set("owner", v)} w={240} />
        <SegmentedControl value={stage} onChange={(v) => set("stage", v, "all")} data={[{ value: "all", label: "Все" }, { value: "prospect", label: "Перспективные" }, { value: "construction", label: "Строительство" }]} />
        <Switch label="Только приоритетные ★" checked={prio} onChange={(e) => set("prio", e.currentTarget.checked ? "1" : null)} />
      </Group>

      <SimpleGrid cols={{ base: 2, sm: 3, lg: 6 }}>
        <Kpi label="Проектов" value={kpiRows.length} note={`${area(kpiRows)} тыс. м²`} />
        <Kpi label="Продажа" value={byType("Продажа").length} note={`${area(byType("Продажа"))} тыс. м²`} />
        <Kpi label="Asset" value={byType("Asset").length} note={`${area(byType("Asset"))} тыс. м²`} />
        <Kpi label="CI" value={byType("CI").length} note={`${area(byType("CI"))} тыс. м²`} />
        <Kpi label="В графике" value={kpiRows.filter((p) => p.health === "ok").length} color="teal" />
        <Kpi label="Отстают" value={kpiRows.filter((p) => p.health === "late" || p.health === "over").length} color="red"
          note={`за срок ГПП: ${kpiRows.filter((p) => p.health === "over").length}`} />
      </SimpleGrid>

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
