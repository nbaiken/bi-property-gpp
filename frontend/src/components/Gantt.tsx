import { useElementSize } from "@mantine/hooks";
import dayjs from "dayjs";
import { fmtDate } from "../lib";

export interface GanttSeg {
  color: string;
  label: string;
  base: [string | null, string | null];
  forecast: [string | null, string | null];
}

export interface GanttMark {
  label: string;
  base: string | null;
  forecast: string | null;
  done?: boolean;
}

export interface GanttRow {
  id: number | string;
  label: string;
  segments: GanttSeg[];
  marks?: GanttMark[];
  badge?: { text: string; color: string; bg: string };
  muted?: boolean; // приостановлен: прогноз не рисуем
}

export type GanttMode = "both" | "plan" | "fc";

const t = (s: string) => dayjs(s).valueOf();

/** Дорожная карта: на строку — дорожка плана и/или прогноза. */
export function Gantt({
  rows,
  mode = "both",
  onRowClick,
  selected,
  labelWidth = 220,
}: {
  rows: GanttRow[];
  mode?: GanttMode;
  onRowClick?: (id: GanttRow["id"]) => void;
  selected?: GanttRow["id"] | null;
  labelWidth?: number;
}) {
  const { ref, width } = useElementSize();
  const W = Math.max(width, 480);
  const lanes = mode === "both" ? ["plan", "fc"] : [mode];
  const laneH = 16;
  const rowH = lanes.length * laneH + 12;
  const top = 26;
  const badgeW = rows.some((r) => r.badge) ? 120 : 8;
  const H = top + rows.length * rowH + 22;

  const dates: number[] = [Date.now()];
  rows.forEach((r) => {
    r.segments.forEach((s) => [...s.base, ...s.forecast].forEach((d) => d && dates.push(t(d))));
    r.marks?.forEach((m) => [m.base, m.forecast].forEach((d) => d && dates.push(t(d))));
  });
  const y0 = dayjs(Math.min(...dates)).startOf("year").valueOf();
  const y1 = dayjs(Math.max(...dates)).endOf("year").valueOf();
  const x = (d: string | number) => labelWidth + ((t(String(d)) - y0) / (y1 - y0)) * (W - labelWidth - badgeW);
  const xs = (v: number) => labelWidth + ((v - y0) / (y1 - y0)) * (W - labelWidth - badgeW);
  const years: number[] = [];
  for (let y = dayjs(y0).year(); y <= dayjs(y1).year(); y++) years.push(y);
  const today = Date.now();
  const maxChars = Math.floor((labelWidth - (mode === "both" ? 56 : 12)) / 7);

  return (
    <div ref={ref} style={{ width: "100%", overflowX: "auto" }}>
      {width > 0 && (
        <svg className="gantt" width={W} height={H} role="img" aria-label="Дорожная карта: план и прогноз">
          {years.map((y) => {
            const xx = xs(dayjs(`${y}-01-01`).valueOf());
            return (
              <g key={y}>
                <line x1={xx} x2={xx} y1={top - 6} y2={H - 20} stroke="#E3E6EF" />
                <text x={xx + 4} y={top - 10} fontSize={11} fill="#6B7280">{y}</text>
              </g>
            );
          })}
          {rows.map((r, i) => {
            const y = top + i * rowH;
            const laneY = (lane: string) => y + 6 + lanes.indexOf(lane) * laneH + laneH / 2;
            return (
              <g key={r.id} className={onRowClick ? "clickable" : undefined} onClick={() => onRowClick?.(r.id)}>
                <rect x={0} y={y} width={W} height={rowH} fill={r.id === selected ? "#E8EBFF" : i % 2 ? "#FAFBFD" : "transparent"} />
                <text x={6} y={y + rowH / 2} dy="0.35em" fontSize={12} fontWeight={r.id === selected ? 700 : 500} fill="#1E1E4F">
                  {r.label.length > maxChars ? r.label.slice(0, maxChars - 1) + "…" : r.label}
                  <title>{r.label}</title>
                </text>
                {mode === "both" &&
                  lanes.map((l) => (
                    <text key={l} x={labelWidth - 6} y={laneY(l)} dy="0.35em" fontSize={10} textAnchor="end" fill="#6B7280">
                      {l === "plan" ? "план" : "прогноз"}
                    </text>
                  ))}
                {lanes.map((lane) => {
                  const plan = lane === "plan";
                  if (!plan && r.muted) return null;
                  const h = plan && mode === "both" ? 9 : 12;
                  return (
                    <g key={lane}>
                      {r.segments.map((s, k) => {
                        const [a, b] = plan ? s.base : s.forecast;
                        if (!a || !b) return null;
                        return (
                          <rect key={k} x={x(a)} y={laneY(lane) - h / 2} width={Math.max(3, x(b) - x(a))} height={h} rx={h / 2}
                            fill={s.color} opacity={plan && mode === "both" ? 0.45 : 1}>
                            <title>{`${r.label} · ${s.label}\nПлан: ${fmtDate(s.base[0])} – ${fmtDate(s.base[1])}\nПрогноз: ${fmtDate(s.forecast[0])} – ${fmtDate(s.forecast[1])}`}</title>
                          </rect>
                        );
                      })}
                      {r.marks?.map((m, k) => {
                        const d = plan ? m.base : m.forecast;
                        if (!d) return null;
                        const cx = x(d), cy = laneY(lane), s = plan && mode === "both" ? 4 : 5.5;
                        const late = !plan && m.base && m.forecast && m.forecast > m.base;
                        return (
                          <path key={k} d={`M${cx} ${cy - s}L${cx + s} ${cy}L${cx} ${cy + s}L${cx - s} ${cy}Z`}
                            fill={plan ? "#fff" : m.done ? "#2FA36B" : late ? "#E5484D" : "#0922D6"}
                            stroke={plan ? "#27348B" : "#fff"} strokeWidth={1.5}>
                            <title>{`${m.label}\nПлан: ${fmtDate(m.base)}\nПрогноз: ${fmtDate(m.forecast)}${m.done ? " (выполнено)" : ""}`}</title>
                          </path>
                        );
                      })}
                    </g>
                  );
                })}
                {r.badge && (
                  <g transform={`translate(${W - badgeW + 8},${y + rowH / 2 - 10})`}>
                    <rect width={badgeW - 14} height={20} rx={10} fill={r.badge.bg} />
                    <text x={(badgeW - 14) / 2} y={10} dy="0.35em" textAnchor="middle" fontSize={11} fontWeight={600} fill={r.badge.color}>
                      {r.badge.text}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
          {today >= y0 && today <= y1 && (
            <g>
              <line x1={xs(today)} x2={xs(today)} y1={top - 6} y2={H - 18} stroke="#0922D6" strokeDasharray="3 3" />
              <text x={xs(today)} y={H - 6} textAnchor="middle" fontSize={10} fill="#0922D6">сегодня</text>
            </g>
          )}
        </svg>
      )}
    </div>
  );
}

const Diamond = ({ fill, stroke }: { fill: string; stroke: string }) => (
  <svg width="12" height="12" viewBox="-6 -6 12 12" aria-hidden><path d="M0 -5L5 0L0 5L-5 0Z" fill={fill} stroke={stroke} strokeWidth="1.5" /></svg>
);

/** Легенда к Gantt: группы фаз, дорожки, вехи, «сегодня» и (опционально) статусы проектов. */
export function GanttLegend({ groups, mode, marksLabel = "Вехи", statuses }: {
  groups: { group: string; color: string }[];
  mode: GanttMode;
  marksLabel?: string;
  statuses?: { text: string; color: string; bg: string }[];
}) {
  const item = (key: string, icon: React.ReactNode, text: string) => (
    <span key={key} style={{ display: "inline-flex", alignItems: "center", gap: 6, marginRight: 14, fontSize: 12, color: "#4B5068" }}>
      {icon}{text}
    </span>
  );
  const bar = (color: string, opacity = 1, h = 10) => <span style={{ width: 22, height: h, borderRadius: h, background: color, opacity, display: "inline-block" }} />;
  const uniq = [...new Map(groups.map((g) => [g.group, g])).values()];
  return (
    <div style={{ display: "flex", flexWrap: "wrap", rowGap: 6, marginBottom: 10 }}>
      {uniq.map((g) => item(g.group, bar(g.color), g.group))}
      <span style={{ width: "100%" }} />
      {mode === "both" && item("plan", bar("#8893cf", 0.45, 8), "верхняя полоса — план (ГПП)")}
      {mode === "both" && item("fc", bar("#27348B"), "нижняя — прогноз")}
      {item("mp", <Diamond fill="#fff" stroke="#27348B" />, `${marksLabel}: по плану`)}
      {item("mf", <Diamond fill="#0922D6" stroke="#fff" />, "по прогнозу")}
      {item("ml", <Diamond fill="#E5484D" stroke="#fff" />, "позже плана")}
      {item("md", <Diamond fill="#2FA36B" stroke="#fff" />, "выполнена")}
      {item("today", <span style={{ width: 0, height: 14, borderLeft: "2px dashed #0922D6" }} />, "сегодня")}
      {statuses && <span style={{ width: "100%" }} />}
      {statuses?.map((s) => item(s.text, <span style={{ padding: "1px 8px", borderRadius: 10, background: s.bg, color: s.color, fontWeight: 600, fontSize: 11 }}>{s.text}</span>, ""))}
    </div>
  );
}
