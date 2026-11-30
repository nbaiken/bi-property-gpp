import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  Group,
  Loader,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  Textarea,
  Title,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { modals } from "@mantine/modals";
import dayjs from "dayjs";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { notifyError, notifyOk } from "../components/common";
import { fmtDate, fmtDateTime, TIER_NAMES } from "../lib";
import type { Escalation } from "../types";

const LEVELS = [2, 3, 4, 5];
const COLOR: Record<number, string> = { 2: "yellow", 3: "orange", 4: "red", 5: "grape" };

function TextAction({ label, field, hint, path, ok, onDone }: { label: string; field: string; hint: string; path: string; ok: string; onDone: () => void }) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Stack>
      <Textarea label={hint} autosize minRows={3} value={v} onChange={(e) => setV(e.currentTarget.value)} data-autofocus />
      <Group justify="flex-end">
        <Button disabled={!v.trim()} loading={busy} onClick={async () => {
          setBusy(true);
          try {
            await api.post(path, { [field]: v });
            notifyOk(ok);
            modals.closeAll();
            onDone();
          } catch (e) {
            notifyError(e);
          } finally {
            setBusy(false);
          }
        }}>{label}</Button>
      </Group>
    </Stack>
  );
}

/** Доска тиров: вопросы по задачам ГПР, вынесенные на уровень выше. */
export default function TiersPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<Escalation[] | null>(null);
  const [resolved, setResolved] = useState(false);
  const [project, setProject] = useState<string | null>(null);
  const [dir, setDir] = useState<string | null>(null);
  const [mine, setMine] = useState(false);
  const [kind, setKind] = useState("all");
  const mobile = useMediaQuery("(max-width: 62em)");
  const [mobileLevel, setMobileLevel] = useState("2");
  const load = useCallback(
    () => api.get<Escalation[]>(`/escalations/${resolved ? "?resolved=1" : ""}`).then(setItems).catch(notifyError),
    [resolved],
  );
  useEffect(() => {
    load();
  }, [load]);
  // у кого есть свои вопросы — сразу показать только их
  const [autoMine, setAutoMine] = useState(false);
  useEffect(() => {
    if (items && !autoMine) {
      setAutoMine(true);
      if (items.some((e) => e.can_act)) setMine(true);
    }
  }, [items, autoMine]);

  const list = useMemo(() => (items ?? []).filter((e) =>
    (!project || String(e.project) === project) && (!dir || String(e.directorate_id) === dir) &&
    (!mine || e.can_act) && (kind === "all" || (kind === "auto") === e.auto)), [items, project, dir, mine, kind]);
  if (!items) return <Loader />;

  const opts = (pairs: [number, string][]) => [...new Map(pairs).entries()].map(([value, label]) => ({ value: String(value), label }));
  const act = (e: Escalation, kindOf: "resolve" | "up" | "down") => {
    const cfg = {
      resolve: { title: "Решение", label: "Записать решение", field: "decision", hint: "Какое решение принято (уйдёт исполнителю и в комментарии задачи)", ok: "Решение записано" },
      up: { title: `Поднять на Tier ${e.level + 1}`, label: "Поднять", field: "note", hint: "Почему вопрос нельзя решить на этом уровне", ok: `Вопрос поднят на Tier ${e.level + 1}` },
      down: { title: `Вернуть на Tier ${e.level - 1}`, label: "Вернуть", field: "note", hint: "Комментарий для уровня ниже", ok: "Вопрос возвращён" },
    }[kindOf];
    modals.open({ title: `${cfg.title}: ${e.task_name}`, children: <TextAction {...cfg} path={`/escalations/${e.id}/${kindOf}/`} onDone={load} /> });
  };

  const card = (e: Escalation) => {
    const days = dayjs().diff(dayjs(e.level_changed_at), "day");
    return (
      <Card key={e.id} padding="sm" className="kanban-card" style={{ borderLeft: `4px solid var(--mantine-color-${COLOR[e.level]}-6)` }}>
        <Text size="xs" c="dimmed" className="clickable" onClick={() => navigate(`/projects/${e.project}`)}>{e.project_name} · {e.directorate}</Text>
        <Group gap={6} my={4}>
          {e.milestone_code && <Badge size="xs" color="royal">{e.milestone_code}</Badge>}
          {e.auto ? <Badge size="xs" color="red" variant="light">авто: просрочка</Badge> : <Badge size="xs" color="gray" variant="light">вопрос</Badge>}
          {e.overdue_days > 0 && <Badge size="xs" color="red">просрочено {e.overdue_days} дн</Badge>}
        </Group>
        <Text size="sm" fw={600} lh={1.3}>{e.task_name}</Text>
        <Text size="xs" c="dimmed">{e.task_code} · исполнитель: {e.assignee_name ?? "—"} · срок {fmtDate(e.forecast_finish)}</Text>
        <Text size="sm" mt={6} style={{ whiteSpace: "pre-line" }} lineClamp={6}>{e.question}</Text>
        {e.status === "resolved" ? (
          <Card mt="xs" padding="xs" bg="teal.0">
            <Text size="xs" c="teal.8" fw={700}>Решение · {e.resolved_by_name ?? "система"} · {fmtDateTime(e.resolved_at)}</Text>
            <Text size="sm">{e.decision}</Text>
          </Card>
        ) : (
          <>
            <Text size="xs" c={days >= 7 ? "red" : "dimmed"} mt={6}>
              вынес: {e.raised_by_name ?? "—"} · на этом уровне {days} дн
            </Text>
            {!e.can_act && (
              <Text size="xs" c="dimmed" mt={4}>решает: {e.deciders.join(", ") || "не назначен"}</Text>
            )}
            {e.can_act && (
              <Group gap={4} mt="xs">
                <Button size="xs" color="teal" onClick={() => act(e, "resolve")}>Решить</Button>
                {e.level < 5 && <Button size="xs" variant="light" color="orange" onClick={() => act(e, "up")}>Поднять ↑</Button>}
                {e.level > 2 && <Button size="xs" variant="subtle" color="gray" onClick={() => act(e, "down")}>Вернуть ↓</Button>}
              </Group>
            )}
          </>
        )}
      </Card>
    );
  };

  const levels = mobile ? [Number(mobileLevel)] : LEVELS;
  return (
    <Stack>
      <Group justify="space-between" align="flex-end">
        <div>
          <Title order={2}>Доска тиров</Title>
          <Text size="sm" c="dimmed">
            Вопросы, которые не решаются на своём уровне. Просроченные задачи попадают в Tier 2 автоматически и уходят отсюда, когда задачу закрыли или перенесли срок.
          </Text>
        </div>
        <SegmentedControl value={resolved ? "resolved" : "open"} onChange={(v) => setResolved(v === "resolved")}
          data={[{ value: "open", label: "Открытые" }, { value: "resolved", label: "Решённые за 30 дней" }]} />
      </Group>
      <Group gap="sm">
        <Select placeholder="Все проекты" clearable searchable w={260} value={project} onChange={setProject}
          data={opts(items.map((e) => [e.project, e.project_name]))} />
        <Select placeholder="Все управления" clearable w={180} value={dir} onChange={setDir}
          data={opts(items.map((e) => [e.directorate_id, e.directorate]))} />
        <SegmentedControl size="xs" value={kind} onChange={setKind}
          data={[{ value: "all", label: "Все" }, { value: "manual", label: "Вопросы" }, { value: "auto", label: "Просрочки" }]} />
        {!resolved && <Switch label="Только где решаю я" checked={mine} onChange={(e) => setMine(e.currentTarget.checked)} />}
      </Group>
      {mobile && (
        <SegmentedControl fullWidth value={mobileLevel} onChange={setMobileLevel}
          data={LEVELS.map((l) => ({ value: String(l), label: `T${l} · ${list.filter((e) => e.level === l).length}` }))} />
      )}
      <SimpleGrid cols={{ base: 1, md: 4 }} spacing="sm">
        {levels.map((l) => {
          const col = list.filter((e) => e.level === l).sort((x, y) => y.overdue_days - x.overdue_days || x.level_changed_at.localeCompare(y.level_changed_at));
          return (
            <div key={l} className="kanban-col">
              <Group gap={6} mb={2}>
                <Badge color={COLOR[l]} variant="filled">Tier {l}</Badge>
                <Text fw={700}>{col.length}</Text>
              </Group>
              <Text size="xs" c="dimmed" mb="sm">{TIER_NAMES[l]}</Text>
              <Stack gap="sm">
                {col.map(card)}
                {!col.length && <Text size="sm" c="dimmed" ta="center" py="lg">Пусто</Text>}
              </Stack>
            </div>
          );
        })}
      </SimpleGrid>
    </Stack>
  );
}
