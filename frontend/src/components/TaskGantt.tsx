import { useMemo, useState } from "react";
import { Group, SegmentedControl, Text, Tooltip } from "@mantine/core";
import dayjs from "dayjs";
import { fmtDate } from "../lib";
import type { Link, Phase, Task } from "../types";
import { TaskDrawer } from "./TaskDrawer";

type Scale = "week" | "month" | "quarter";
const PX: Record<Scale, number> = { week: 16, month: 4, quarter: 1.4 }; // пикселей на календарный день
const ROW = 28;
const LEFT = [56, 250, 44, 78, 78]; // код, задача, дн, начало, окончание
const LEFT_W = LEFT.reduce((a, b) => a + b, 0);
const CRIT = "#E03131";
const DONE = "#2FA36B";

const start = (t: GanttTask) => t.actual_start ?? t.forecast_start;
const finish = (t: GanttTask) => t.actual_finish ?? t.forecast_finish;

type Row = { kind: "phase"; id: number; name: string; color: string; s: string | null; f: string | null; open: boolean }
  | { kind: "task"; t: GanttTask };

/** Поля задачи, которые нужны Ганту (задача проекта или рассчитанная задача шаблона). */
export type GanttTask = Pick<Task, "id" | "phase" | "code" | "name" | "duration" | "milestone" | "milestone_code"
  | "base_start" | "base_finish" | "forecast_start" | "forecast_finish" | "actual_start" | "actual_finish"
  | "actual_duration" | "done" | "is_deleted" | "preds">;

/** Гант по задачам, как в MS Project: таблица слева, полосы прогноза/факта и плана справа, связи стрелками,
 *  критический путь красным. onChanged — клик по задаче открывает её панель (только для проекта). */
export function TaskGantt({ tasks: src, phases, critical, showCritical, onChanged }: {
  tasks: GanttTask[]; phases: Phase[]; critical: number[]; showCritical: boolean; onChanged?: () => void;
}) {
  const [scale, setScale] = useState<Scale>("month");
  const [closed, setClosed] = useState<Set<number>>(new Set());
  const [drawer, setDrawer] = useState<GanttTask | null>(null);
  const crit = useMemo(() => new Set(critical), [critical]);
  const tasks = src.filter((t) => !t.is_deleted);

  const rows: Row[] = [];
  for (const ph of [...phases].sort((a, b) => a.order - b.order)) {
    const ts = tasks.filter((t) => t.phase === ph.id);
    if (!ts.length) continue;
    const ss = ts.map(start).filter(Boolean) as string[];
    const fs = ts.map(finish).filter(Boolean) as string[];
    const open = !closed.has(ph.id);
    rows.push({ kind: "phase", id: ph.id, name: ph.name, color: ph.color, open,
      s: ss.length ? ss.reduce((a, b) => (a < b ? a : b)) : null, f: fs.length ? fs.reduce((a, b) => (a > b ? a : b)) : null });
    if (open) ts.forEach((t) => rows.push({ kind: "task", t }));
  }

  const all = tasks.flatMap((t) => [start(t), finish(t), t.base_start, t.base_finish]).filter(Boolean) as string[];
  const t0 = dayjs(all.length ? all.reduce((a, b) => (a < b ? a : b)) : undefined).startOf("month");
  const t1 = dayjs(all.length ? all.reduce((a, b) => (a > b ? a : b)) : undefined).endOf("month").add(1, "month");
  const ppd = PX[scale];
  const x = (d: string | dayjs.Dayjs) => dayjs(d).diff(t0, "day") * ppd;
  const W = x(t1) + ppd;
  const xs = (d: string) => x(d);
  const xe = (d: string) => x(d) + ppd; // окончание — до конца дня

  // шкала: месяцы (подписи), для недельного масштаба — ещё недели
  const months: dayjs.Dayjs[] = [];
  for (let m = t0; m.isBefore(t1); m = m.add(1, "month")) months.push(m);
  const rowOf = new Map<number, number>();
  rows.forEach((r, i) => r.kind === "task" && rowOf.set(r.t.id, i));

  const arrow = (l: Link, k: number) => {
    const a = rowOf.get(l.pred), b = rowOf.get(l.succ);
    if (a === undefined || b === undefined) return null;
    const pt = (rows[a] as { t: GanttTask }).t, st = (rows[b] as { t: GanttTask }).t;
    const [ps, pf, ss, sf] = [start(pt), finish(pt), start(st), finish(st)];
    if (!ps || !pf || !ss || !sf) return null;
    const x1 = l.type === "SS" || l.type === "SF" ? xs(ps) : xe(pf);
    const x2 = l.type === "FF" || l.type === "SF" ? xe(sf) : xs(ss);
    const y1 = a * ROW + ROW / 2, y2 = b * ROW + ROW / 2;
    const red = crit.has(pt.id) && crit.has(st.id);
    return <path key={k} d={`M${x1},${y1} h6 V${y2} H${x2 - (l.type === "FF" || l.type === "SF" ? -4 : 4)}`}
      fill="none" stroke={red ? CRIT : "#8893cf"} strokeWidth={1} markerEnd={`url(#${red ? "ga-red" : "ga"})`} />;
  };

  const today = x(dayjs().format("YYYY-MM-DD"));
  const cell = (w: number, children: React.ReactNode, extra: React.CSSProperties = {}) => (
    <div style={{ width: w, flexShrink: 0, padding: "0 6px", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", ...extra }}>{children}</div>
  );

  return (
    <>
      <Group justify="space-between" mb="sm" wrap="wrap">
        <Group gap="md">
          <Legend color="#4989E8" text="прогноз" />
          {tasks.some((t) => t.base_start) && <Legend color="#c9cde6" text="план" thin />}
          {tasks.some((t) => t.done) && <Legend color={DONE} text="выполнено" />}
          {showCritical && <Legend color={CRIT} text="критический путь" />}
          <Text size="xs" c="dimmed">◆ веха · стрелки — связи задач</Text>
        </Group>
        <SegmentedControl size="xs" value={scale} onChange={(v) => setScale(v as Scale)}
          data={[{ value: "week", label: "Недели" }, { value: "month", label: "Месяцы" }, { value: "quarter", label: "Кварталы" }]} />
      </Group>
      <div className="hscroll hscroll-tall" style={{ border: "1px solid #E9ECF3", borderRadius: 8 }}>
        <div style={{ width: LEFT_W + W, position: "relative" }}>
          {/* шапка */}
          <div style={{ display: "flex", position: "sticky", top: 0, zIndex: 3, background: "#fff", borderBottom: "1px solid #E9ECF3", height: 40 }}>
            <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: 6, position: "sticky", left: 0, background: "#fff", zIndex: 4, borderRight: "1px solid #E9ECF3" }}>
              {["Код", "Задача", "Дн", "Начало", "Окончание"].map((h, i) => cell(LEFT[i], <Text size="xs" c="dimmed" fw={600}>{h}</Text>))}
            </div>
            <div style={{ position: "relative", width: W }}>
              {months.map((m) => (
                <div key={m.valueOf()} style={{ position: "absolute", left: x(m), top: 0, bottom: 0, borderLeft: "1px solid #E9ECF3", paddingLeft: 4 }}>
                  {(scale !== "quarter" || m.month() % 3 === 0) && (
                    <Text size="xs" c="dimmed" style={{ whiteSpace: "nowrap" }}>
                      {scale === "quarter" ? `${Math.floor(m.month() / 3) + 1} кв ${m.year()}` : m.format(scale === "week" ? "MMMM YYYY" : "MMM YY")}
                    </Text>
                  )}
                </div>
              ))}
              {scale === "week" && months.flatMap((m) => {
                const out = [];
                for (let w = m.startOf("month").day(1); w.isBefore(m.endOf("month")); w = w.add(7, "day")) {
                  if (w.isBefore(m)) continue;
                  out.push(<Text key={w.valueOf()} size="xs" c="dimmed" style={{ position: "absolute", left: x(w) + 2, bottom: 2 }}>{w.date()}</Text>);
                }
                return out;
              })}
            </div>
          </div>
          {/* строки */}
          {rows.map((r, i) => {
            const bg = r.kind === "phase" ? "#F4F5FA" : i % 2 ? "#FCFCFE" : "#fff";
            if (r.kind === "phase") {
              return (
                <div key={`ph${r.id}`} className="clickable" style={{ display: "flex", height: ROW, alignItems: "center", background: bg }}
                  onClick={() => setClosed((c) => { const n = new Set(c); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })}>
                  <div style={{ display: "flex", alignItems: "center", position: "sticky", left: 0, background: bg, zIndex: 2, height: ROW, borderRight: "1px solid #E9ECF3" }}>
                    {cell(LEFT[0] + LEFT[1], <Text size="xs" fw={600}>{r.open ? "▾" : "▸"} {r.name}</Text>)}
                    {cell(LEFT[2], "")}
                    {cell(LEFT[3], <Text size="xs" fw={600}>{fmtDate(r.s)}</Text>)}
                    {cell(LEFT[4], <Text size="xs" fw={600}>{fmtDate(r.f)}</Text>)}
                  </div>
                  <div style={{ position: "relative", width: W, height: ROW }}>
                    {r.s && r.f && <div style={{ position: "absolute", left: xs(r.s), width: xe(r.f) - xs(r.s), top: 11, height: 6, background: "#1E1E4F", borderRadius: 2 }} />}
                  </div>
                </div>
              );
            }
            const t = r.t;
            const [s, f] = [start(t), finish(t)];
            const isCrit = crit.has(t.id);
            const color = t.done ? DONE : isCrit ? CRIT : "#4989E8";
            const mark = !!t.milestone_code && s === f;
            return (
              <div key={t.id} className={onChanged ? "clickable" : undefined} style={{ display: "flex", height: ROW, alignItems: "center", background: bg }}
                onClick={() => onChanged && setDrawer(t)}>
                <div style={{ display: "flex", alignItems: "center", position: "sticky", left: 0, background: bg, zIndex: 2, height: ROW, borderRight: "1px solid #E9ECF3" }}>
                  {cell(LEFT[0], <Text size="xs" c="dimmed">{t.code}</Text>)}
                  {cell(LEFT[1], <Text size="xs" fw={t.milestone ? 600 : 400} c={isCrit && !t.done ? "red.8" : undefined} title={t.name}>{t.name}</Text>, { paddingLeft: 14 })}
                  {cell(LEFT[2], <Text size="xs">{t.done ? t.actual_duration ?? t.duration : t.duration}</Text>)}
                  {cell(LEFT[3], <Text size="xs">{fmtDate(s)}</Text>)}
                  {cell(LEFT[4], <Text size="xs">{fmtDate(f)}</Text>)}
                </div>
                <div style={{ position: "relative", width: W, height: ROW }}>
                  {t.base_start && t.base_finish && (
                    <div style={{ position: "absolute", left: xs(t.base_start), width: Math.max(xe(t.base_finish) - xs(t.base_start), 2), top: 19, height: 4, background: "#c9cde6", borderRadius: 2 }} />
                  )}
                  {s && f && (
                    <Tooltip withinPortal label={`${t.code} ${t.name}: ${fmtDate(s)} – ${fmtDate(f)} · план ${fmtDate(t.base_start)} – ${fmtDate(t.base_finish)}`}>
                      {mark ? (
                        <div style={{ position: "absolute", left: xs(s) + ppd / 2 - 6, top: 5, width: 12, height: 12, background: color === "#4989E8" ? "#1E1E4F" : color, transform: "rotate(45deg)" }} />
                      ) : (
                        <div style={{ position: "absolute", left: xs(s), width: Math.max(xe(f) - xs(s), 3), top: 6, height: 11, background: color, borderRadius: 3 }} />
                      )}
                    </Tooltip>
                  )}
                </div>
              </div>
            );
          })}
          {/* связи и «сегодня» поверх полос */}
          <svg style={{ position: "absolute", left: LEFT_W, top: 40, pointerEvents: "none", zIndex: 1 }} width={W} height={rows.length * ROW}>
            <defs>
              <marker id="ga" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="#8893cf" /></marker>
              <marker id="ga-red" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill={CRIT} /></marker>
            </defs>
            {tasks.flatMap((t) => t.preds).map(arrow)}
            {today > 0 && today < W && <line x1={today} x2={today} y1={0} y2={rows.length * ROW} stroke="#0922D6" strokeDasharray="4 3" opacity={0.6} />}
          </svg>
        </div>
      </div>
      {onChanged && <TaskDrawer task={drawer as Task | null} onClose={() => setDrawer(null)} onChanged={onChanged} canEdit={false} />}
    </>
  );
}

function Legend({ color, text, thin }: { color: string; text: string; thin?: boolean }) {
  return (
    <Group gap={6} wrap="nowrap">
      <span style={{ width: 22, height: thin ? 4 : 10, borderRadius: 3, background: color, display: "inline-block" }} />
      <Text size="xs" c="dimmed">{text}</Text>
    </Group>
  );
}
