import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Loader,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Tabs,
  Text,
  Textarea,
  Title,
} from "@mantine/core";
import { DateInput } from "@mantine/dates";
import { useMediaQuery } from "@mantine/hooks";
import { modals } from "@mantine/modals";
import dayjs from "dayjs";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { notifyError, notifyOk } from "../components/common";
import { fmtDate, fmtDateTime, iso, TIER_NAMES } from "../lib";
import type { Escalation } from "../types";

type Stage = Escalation["stage"];
const COLOR: Record<number, string> = { 2: "yellow", 3: "orange", 4: "red", 5: "grape" };
const STAGES: { key: Stage; title: string; color: string; hint: string }[] = [
  { key: "work", title: "В работе", color: "royal", hint: "новые и взятые вопросы" },
  { key: "hold", title: "На стопе", color: "gray", hint: "ждём кого-то или чего-то, до даты" },
  { key: "done", title: "Выполнено", color: "teal", hint: "решения за 30 дней" },
];

/** Форма действия: текст (+ дата для «На стоп»), кнопка блокируется на время отправки. */
function ActionForm({ hint, label, path, body, withDate, ok, onDone }: {
  hint: string; label: string; path: string; body: (text: string, date: string | null) => object;
  withDate?: boolean; ok: string; onDone: () => void;
}) {
  const [v, setV] = useState("");
  const [d, setD] = useState<string | null>(withDate ? iso(dayjs().add(7, "day").toDate()) : null);
  const [busy, setBusy] = useState(false);
  return (
    <Stack>
      <Textarea label={hint} autosize minRows={3} value={v} onChange={(e) => setV(e.currentTarget.value)} data-autofocus />
      {withDate && <DateInput label="Вернуть в работу" valueFormat="DD.MM.YYYY" minDate={new Date()} value={d} onChange={setD} />}
      <Group justify="flex-end">
        <Button disabled={!v.trim() || (withDate && !d)} loading={busy} onClick={async () => {
          setBusy(true);
          try {
            await api.post(path, body(v, iso(d)));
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

/** Доска тиров: свой уровень и следующий; внутри — В работе / На стопе / Выполнено. */
export default function TiersPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<{ levels: number[]; items: Escalation[] } | null>(null);
  const [tab, setTab] = useState<string | null>(null);
  const [project, setProject] = useState<string | null>(null);
  const [kind, setKind] = useState("all");
  const [dragId, setDragId] = useState<number | null>(null);
  const mobile = useMediaQuery("(max-width: 62em)");
  const [mobileStage, setMobileStage] = useState<Stage>("work");
  const load = useCallback(() => api.get<{ levels: number[]; items: Escalation[] }>("/escalations/").then(setData).catch(notifyError), []);
  useEffect(() => {
    load();
  }, [load]);

  const level = Number(tab ?? data?.levels[0] ?? 2);
  const items = useMemo(() => (data?.items ?? []).filter((e) => e.level === level &&
    (!project || String(e.project) === project) && (kind === "all" || (kind === "auto") === e.auto)), [data, level, project, kind]);
  if (!data) return <Loader />;
  const own = level === data.levels[0] || data.levels.length > 2; // у админа все уровни свои
  const count = (l: number) => data.items.filter((e) => e.level === l && e.stage !== "done").length;

  const open = (e: Escalation, what: "resolve" | "up" | "down" | "hold") => {
    const cfg = {
      resolve: { title: "Решение", label: "Записать решение", hint: "Какое решение принято (уйдёт исполнителю и в комментарии задачи)", ok: "Решение записано", body: (t: string) => ({ decision: t }) },
      up: { title: `Поднять на Tier ${e.level + 1}`, label: "Поднять", hint: "Почему вопрос нельзя решить на этом уровне", ok: `Вопрос поднят на Tier ${e.level + 1}`, body: (t: string) => ({ note: t }) },
      down: { title: `Вернуть на Tier ${e.level - 1}`, label: "Вернуть", hint: "Комментарий для уровня ниже", ok: "Вопрос возвращён", body: (t: string) => ({ note: t }) },
      hold: { title: "Поставить на стоп", label: "На стоп", hint: "Чего ждём и от кого", ok: "Вопрос на стопе", body: (t: string, d: string | null) => ({ reason: t, until: d }) },
    }[what];
    modals.open({
      title: `${cfg.title}: ${e.task_name}`,
      children: <ActionForm {...cfg} withDate={what === "hold"} path={`/escalations/${e.id}/${what}/`} onDone={load} />,
    });
  };
  const unhold = (e: Escalation) => api.post(`/escalations/${e.id}/unhold/`).then(() => { notifyOk("Вопрос снова в работе"); load(); }).catch(notifyError);
  const drop = (stage: Stage) => {
    const e = items.find((x) => x.id === dragId);
    setDragId(null);
    if (!e || !e.can_act || e.stage === stage || e.stage === "done") return;
    if (stage === "hold") open(e, "hold");
    else if (stage === "work") unhold(e);
    else open(e, "resolve");
  };

  const card = (e: Escalation) => {
    const days = dayjs().diff(dayjs(e.level_changed_at), "day");
    const holdExpired = e.stage === "work" && e.hold_until;
    return (
      <Card key={e.id} padding="sm" className="kanban-card" draggable={e.can_act && e.stage !== "done"}
        onDragStart={() => setDragId(e.id)} onDragEnd={() => setDragId(null)}
        style={{ borderLeft: `4px solid var(--mantine-color-${COLOR[e.level]}-6)`, opacity: dragId === e.id ? 0.5 : 1 }}>
        <Text size="xs" c="dimmed" className="clickable" onClick={() => navigate(`/projects/${e.project}`)}>{e.project_name} · {e.directorate}</Text>
        <Group gap={6} my={4}>
          {e.milestone_code && <Badge size="xs" color="royal">{e.milestone_code}</Badge>}
          {e.auto ? <Badge size="xs" color="red" variant="light">авто: просрочка</Badge> : <Badge size="xs" color="gray" variant="light">вопрос</Badge>}
          {e.overdue_days > 0 && e.stage !== "done" && <Badge size="xs" color="red">просрочено {e.overdue_days} дн</Badge>}
          {holdExpired && <Badge size="xs" color="orange">стоп истёк {fmtDate(e.hold_until)}</Badge>}
        </Group>
        <Text size="sm" fw={600} lh={1.3}>{e.task_name}</Text>
        <Text size="xs" c="dimmed">{e.task_code} · исполнитель: {e.assignee_name ?? "—"} · срок {fmtDate(e.forecast_finish)}</Text>
        <Text size="sm" mt={6} style={{ whiteSpace: "pre-line" }} lineClamp={5}>{e.question}</Text>
        {e.stage === "hold" && (
          <Card mt="xs" padding="xs" bg="gray.1">
            <Text size="xs" fw={700}>На стопе до {fmtDate(e.hold_until)}</Text>
            <Text size="sm">{e.hold_reason}</Text>
          </Card>
        )}
        {e.stage === "done" ? (
          <Card mt="xs" padding="xs" bg="teal.0">
            <Text size="xs" c="teal.8" fw={700}>Решение · {e.resolved_by_name ?? "система"} · {fmtDateTime(e.resolved_at)}</Text>
            <Text size="sm">{e.decision}</Text>
          </Card>
        ) : (
          <>
            <Text size="xs" c={days >= 7 ? "red" : "dimmed"} mt={6}>
              вынес: {e.raised_by_name ?? "—"} · на уровне {days} дн
            </Text>
            {!e.can_act && <Text size="xs" c="dimmed">решает: {e.deciders.join(", ") || "не назначен"}</Text>}
            {e.can_act && (
              <Group gap={4} mt="xs">
                <Button size="xs" color="teal" onClick={() => open(e, "resolve")}>Решить</Button>
                {e.level < 5 && <Button size="xs" variant="light" color="orange" onClick={() => open(e, "up")}>Поднять ↑</Button>}
                {e.stage === "work"
                  ? <Button size="xs" variant="light" color="gray" onClick={() => open(e, "hold")}>На стоп</Button>
                  : <Button size="xs" variant="light" color="royal" onClick={() => unhold(e)}>В работу</Button>}
                {e.level > 2 && <Button size="xs" variant="subtle" color="gray" onClick={() => open(e, "down")}>Вернуть ↓</Button>}
              </Group>
            )}
          </>
        )}
      </Card>
    );
  };

  const stages = mobile ? STAGES.filter((s) => s.key === mobileStage) : STAGES;
  const projects = [...new Map(data.items.filter((e) => e.level === level).map((e) => [String(e.project), e.project_name])).entries()]
    .map(([value, label]) => ({ value, label }));

  return (
    <Stack>
      <div>
        <Title order={2}>Доска тиров</Title>
        <Text size="sm" c="dimmed">
          Вопросы, которые не решаются на своём уровне. Вы работаете со своим уровнем и видите следующий — куда ушли ваши вопросы.
          Просроченные задачи попадают в Tier 2 автоматически.
        </Text>
      </div>

      <Tabs value={String(level)} onChange={setTab}>
        <Tabs.List>
          {data.levels.map((l, i) => (
            <Tabs.Tab key={l} value={String(l)} leftSection={<Badge color={COLOR[l]} variant="filled" size="sm">Tier {l}</Badge>}
              rightSection={<Badge size="sm" variant="light" color="gray">{count(l)}</Badge>}>
              {data.levels.length > 2 ? TIER_NAMES[l] : i === 0 ? `Мой уровень · ${TIER_NAMES[l]}` : `Следующий · ${TIER_NAMES[l]}`}
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs>

      {!own && <Alert color="gray" py={6}>Уровень выше — только просмотр: здесь видно, что стало с поднятыми вопросами.</Alert>}

      <Group gap="sm">
        <Select placeholder="Все проекты" clearable searchable w={280} value={project} onChange={setProject} data={projects} />
        <SegmentedControl size="xs" value={kind} onChange={setKind}
          data={[{ value: "all", label: "Все" }, { value: "manual", label: "Вопросы" }, { value: "auto", label: "Просрочки" }]} />
      </Group>

      {mobile && (
        <SegmentedControl fullWidth value={mobileStage} onChange={(v) => setMobileStage(v as Stage)}
          data={STAGES.map((s) => ({ value: s.key, label: `${s.title} · ${items.filter((e) => e.stage === s.key).length}` }))} />
      )}
      <SimpleGrid cols={{ base: 1, md: 3 }} spacing="sm">
        {stages.map((s) => {
          const col = items.filter((e) => e.stage === s.key).sort((a, b) =>
            s.key === "done" ? (b.resolved_at ?? "").localeCompare(a.resolved_at ?? "")
              : s.key === "hold" ? (a.hold_until ?? "").localeCompare(b.hold_until ?? "")
              : Number(!!b.hold_until) - Number(!!a.hold_until) || b.overdue_days - a.overdue_days);
          return (
            <div key={s.key} className="kanban-col" onDragOver={(ev) => ev.preventDefault()} onDrop={() => drop(s.key)}>
              <Group gap={6} mb={2}>
                <Badge color={s.color} variant={s.key === "work" ? "filled" : "light"} circle>{col.length}</Badge>
                <Text fw={700}>{s.title}</Text>
              </Group>
              <Text size="xs" c="dimmed" mb="sm">{s.hint}</Text>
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
