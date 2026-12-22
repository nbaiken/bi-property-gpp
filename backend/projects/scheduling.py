"""Расчёт сроков по рабочим дням.

Чистые функции без обращения к БД (кроме load_calendar), чтобы их было
просто тестировать. Длительность — в рабочих днях, задача длительностью N
занимает N рабочих дней включительно.
"""
from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import date, timedelta
from heapq import heappop, heappush


class CycleError(ValueError):
    def __init__(self, msg: str, ids: list[int] | None = None):
        super().__init__(msg)
        self.ids = ids or []  # задачи цикла по порядку связей


class WorkCalendar:
    """Пн–пт рабочие, плюс исключения {дата: рабочий ли день}."""

    def __init__(self, overrides: dict[date, bool] | None = None):
        self.overrides = overrides or {}

    def is_working(self, d: date) -> bool:
        if d in self.overrides:
            return self.overrides[d]
        return d.weekday() < 5

    def next_working(self, d: date) -> date:
        while not self.is_working(d):
            d += timedelta(days=1)
        return d

    def add(self, d: date, n: int) -> date:
        """Сдвиг на n рабочих дней от рабочего дня d (n может быть < 0)."""
        d = self.next_working(d)
        step = 1 if n >= 0 else -1
        for _ in range(abs(n)):
            d += timedelta(days=step)
            while not self.is_working(d):
                d += timedelta(days=step)
        return d

    def finish(self, start: date, duration: int) -> date:
        return self.add(self.next_working(start), max(duration, 1) - 1)

    def start_for(self, finish: date, duration: int) -> date:
        """Начало задачи длительностью duration, кончающейся в finish."""
        return self.add(finish, -(max(duration, 1) - 1))

    def count(self, start: date, finish: date) -> int:
        """Рабочих дней в [start, finish] включительно, минимум 1."""
        n, d = 0, start
        while d <= finish:
            n += self.is_working(d)
            d += timedelta(days=1)
        return max(n, 1)


def load_calendar() -> WorkCalendar:
    from .models import CalendarDay

    return WorkCalendar({c.date: c.is_working for c in CalendarDay.objects.all()})


@dataclass
class Item:
    id: int
    duration: int
    order: int = 0
    start: date | None = None
    finish: date | None = None
    actual_finish: date | None = None
    actual_start: date | None = None
    not_before: date | None = None  # ver. 2: ручная правка — «начало не раньше» (как ограничение в MS Project)


@dataclass
class Link:
    pred: int
    succ: int
    type: str = "FS"
    lag: int = 0


def _constraint(cal: WorkCalendar, link: Link, pred: Item, dur: int = 1) -> date | None:
    """Самая ранняя дата начала преемника длительностью dur по одной связи.

    FS — после окончания, SS — от начала, FF — окончить не раньше окончания,
    SF — окончить не раньше начала предшественника; lag в рабочих днях, минус — нахлёст.
    """
    start = pred.actual_start or pred.start
    end = pred.actual_finish or pred.finish
    if link.type == "SS":
        return cal.add(start, link.lag) if start else None
    if link.type == "FF":
        return cal.start_for(cal.add(end, link.lag), dur) if end else None
    if link.type == "SF":
        return cal.start_for(cal.add(start, link.lag - 1), dur) if start else None
    return cal.add(end, 1 + link.lag) if end else None


def _topo(items: dict[int, Item], links: list[Link]) -> list[int]:
    indeg = {i: 0 for i in items}
    succs: dict[int, list[Link]] = {i: [] for i in items}
    for ln in links:
        if ln.pred in items and ln.succ in items:
            indeg[ln.succ] += 1
            succs[ln.pred].append(ln)
    heap = [(items[i].order, i) for i, d in indeg.items() if d == 0]
    out = []
    while heap:
        _, i = heappop(heap)
        out.append(i)
        for ln in succs[i]:
            indeg[ln.succ] -= 1
            if indeg[ln.succ] == 0:
                heappush(heap, (items[ln.succ].order, ln.succ))
    if len(out) != len(items):
        # у каждой оставшейся задачи есть предшественник среди оставшихся — идём назад до повтора
        left = set(items) - set(out)
        pred = {ln.succ: ln.pred for ln in links if ln.pred in left and ln.succ in left}
        u, path = next(iter(left)), []
        while u not in path:
            path.append(u)
            u = pred[u]
        raise CycleError("Связи задач образуют цикл.", path[path.index(u):][::-1])
    return out


def schedule(items: list[Item], links: list[Link], project_start: date, cal: WorkCalendar) -> dict[int, tuple[date, date]]:
    """Полный расчёт от даты старта: задача без предшественников стартует с проекта."""
    by_id = {i.id: i for i in items}
    preds: dict[int, list[Link]] = {i: [] for i in by_id}
    for ln in links:
        if ln.succ in by_id and ln.pred in by_id:
            preds[ln.succ].append(ln)
    for tid in _topo(by_id, links):
        it = by_id[tid]
        cands = [c for ln in preds[tid] if (c := _constraint(cal, ln, by_id[ln.pred], it.duration))]
        start = max(cands) if cands else project_start
        it.start = cal.next_working(start)
        it.finish = cal.finish(it.start, it.duration)
    return {i.id: (i.start, i.finish) for i in items}


def reflow(items: list[Item], links: list[Link], cal: WorkCalendar, roots: set[int],
           before: dict[int, Item] | None = None) -> dict[int, tuple[date, date]]:
    """Пересчёт потомков roots день в день по связям и длительностям — в обе стороны.

    before — корни до правки: тогда потомок сдвигается ровно на столько, на сколько сдвинулось
    его ограничение, и паузы между задачами сохраняются. Без before — ставится вплотную.
    Выполненные задачи не трогаются (их связи считаются от факта окончания),
    начатые стоят от факта начала. Возвращает только изменившиеся задачи.
    """
    by_id = {i.id: i for i in items}
    orig = {i.id: replace(i) for i in items} | (before or {})
    preds: dict[int, list[Link]] = {i: [] for i in by_id}
    succs: dict[int, list[int]] = {}
    for ln in links:
        if ln.succ in by_id and ln.pred in by_id:
            preds[ln.succ].append(ln)
            succs.setdefault(ln.pred, []).append(ln.succ)
    scope, stack = set(), list(roots)
    while stack:
        for s in succs.get(stack.pop(), []):
            if s not in scope:
                scope.add(s)
                stack.append(s)
    changed = {}
    for tid in _topo(by_id, links):
        it = by_id[tid]
        if tid not in scope or it.actual_finish:
            continue
        # длина — по текущим датам задачи (то, что видно в таблице); поле duration могло устареть после импорта
        dur = cal.count(it.start, it.finish) if it.start and it.finish else it.duration
        if it.actual_start:
            start = cal.next_working(it.actual_start)
        else:
            cands = [c for ln in preds[tid] if (c := _constraint(cal, ln, by_id[ln.pred], dur))]
            if not cands:
                continue
            new_c = max(cands)
            olds = [c for ln in preds[tid] if (c := _constraint(cal, ln, orig[ln.pred], dur))]
            if before and it.start and olds:
                # сдвиг на ту же дельту в рабочих днях — пауза перед задачей сохраняется
                o, n = cal.next_working(max(olds)), cal.next_working(new_c)
                k = cal.count(min(o, n), max(o, n)) - 1
                start = cal.add(it.start, k if n >= o else -k)
            else:
                start = cal.next_working(new_c)
            if it.not_before:
                start = max(start, cal.next_working(it.not_before))
        finish = cal.finish(start, dur)
        if (start, finish) != (it.start, it.finish):
            it.start, it.finish = start, finish
            changed[tid] = (start, finish)
    return changed


def driving_path(items: list[Item], links: list[Link], cal: WorkCalendar, end: int) -> set[int]:
    """Критический путь как «ведущие предшественники» в MS Project: от задачи end назад
    по связям, которые вплотную задают начало задачи (без резерва)."""
    by_id = {i.id: i for i in items}
    preds: dict[int, list[Link]] = {}
    for ln in links:
        preds.setdefault(ln.succ, []).append(ln)
    path, stack = set(), [end]
    while stack:
        tid = stack.pop()
        if tid in path or tid not in by_id:
            continue
        path.add(tid)
        it = by_id[tid]
        start = it.actual_start or it.start
        if not start:
            continue
        dur = cal.count(it.start, it.finish) if it.start and it.finish else it.duration
        for ln in preds.get(tid, []):
            p = by_id.get(ln.pred)
            c = p and _constraint(cal, ln, p, dur)
            if c and cal.next_working(c) >= start:
                stack.append(ln.pred)
    return path
