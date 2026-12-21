import { useState, type CSSProperties } from "react";
import { Group, Paper, Text } from "@mantine/core";
import { legend, matrix, owners, phases, roles, stages, type Mark } from "./approvalProcess";

const cols = stages.length;
const grid: CSSProperties = { gridTemplateColumns: `minmax(140px, 160px) repeat(${cols}, minmax(68px, 1fr))` };

export function MarkDot({ mark }: { mark: Mark }) {
  return <span className={`raci-dot raci-${mark === "У" ? "U" : mark}`}>{mark}</span>;
}

// Матрица согласования: строки — роли, столбцы — этапы. Наведение подсвечивает строку и столбец.
export default function ApprovalProcess() {
  const [hover, setHover] = useState<{ r: number | null; c: number | null }>({ r: null, c: null });
  const off = () => setHover({ r: null, c: null });
  const hot = (r: number | null, c: number | null) => (hover.r !== null && hover.r === r) || (hover.c !== null && hover.c === c);

  return (
    <>
      <Paper withBorder radius="lg" p="md" className="raci-scroll" onMouseLeave={off}>
        <div className="raci" style={grid}>
          {/* владельцы */}
          <div className="raci-corner" />
          {owners.map((o, i) => (
            <div key={i} className={`raci-band raci-band-${o.tone}`} style={{ gridColumn: `span ${o.span}` }}>{o.label}</div>
          ))}
          {/* фазы */}
          <div className="raci-corner" />
          {phases.map((p, i) => (
            <div key={i} className={`raci-band raci-phase raci-band-${p.tone}`} style={{ gridColumn: `span ${p.span}` }}>{p.label}</div>
          ))}
          {/* этапы */}
          <div className="raci-head raci-sticky">Этапы</div>
          {stages.map((s, c) => (
            <div key={c} className={`raci-stage${s.tone ? ` raci-stage-${s.tone}` : ""}${hover.c === c ? " is-hot" : ""}`}
              onMouseEnter={() => setHover({ r: null, c })}>
              <span className="raci-stage-num">{c + 1}</span>
              <b>{s.name}</b>
              <span>{s.note}</span>
            </div>
          ))}
          {/* роли */}
          {roles.map((role, r) => (
            <div key={r} className="raci-row" style={{ display: "contents" }}>
              <div className={`raci-role raci-role-${role.tone} raci-sticky${hover.r === r ? " is-hot" : ""}`}
                onMouseEnter={() => setHover({ r, c: null })}>{role.name}</div>
              {matrix[r].map((m, c) => (
                <div key={c} className={`raci-cell${hot(r, c) ? " is-hot" : ""}${c === 0 ? " is-first" : ""}${c === cols - 1 ? " is-last" : ""}`}
                  onMouseEnter={() => setHover({ r, c })} title={m ? `${role.name} · ${stages[c].name} (${stages[c].note}): ${legend.find((l) => l.mark === m)?.label}` : undefined}>
                  {m && <MarkDot mark={m} />}
                </div>
              ))}
            </div>
          ))}
        </div>
      </Paper>
      <Group gap="xl" mt="md">
        {legend.map((l) => (
          <Group key={l.mark} gap={8}>
            <MarkDot mark={l.mark} />
            <Text size="sm">{l.label}</Text>
          </Group>
        ))}
      </Group>
    </>
  );
}
