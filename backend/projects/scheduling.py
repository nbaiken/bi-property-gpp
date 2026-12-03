"""Расчёт сроков по рабочим дням.

Чистые функции без обращения к БД (кроме load_calendar), чтобы их было
просто тестировать. Длительность — в рабочих днях, задача длительностью N
занимает N рабочих дней включительно.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from heapq import heappop, heappush


class CycleError(ValueError):
    pass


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


@dataclass
class Link:
    pred: int
    succ: int
    type: str = "FS"
    lag: int = 0


def _constraint(cal: WorkCalendar, link: Link, pred: Item) -> date | None:
    """Самая ранняя дата начала преемника по одной связи."""
    if link.type == "SS":
        return cal.add(pred.start, link.lag) if pred.start else None
    end = pred.actual_finish or pred.finish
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
        raise CycleError("Связи задач образуют цикл.")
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
        cands = [c for ln in preds[tid] if (c := _constraint(cal, ln, by_id[ln.pred]))]
        start = max(cands) if cands else project_start
        it.start = cal.next_working(start)
        it.finish = cal.finish(it.start, it.duration)
    return {i.id: (i.start, i.finish) for i in items}


def cascade(items: list[Item], links: list[Link], cal: WorkCalendar, roots: set[int] | None = None) -> dict[int, tuple[date, date]]:
    """Сдвигает преемников только позже, если иначе не успевают.

    Задачи никогда не подтягиваются раньше и выполненные не трогаются —
    поэтому даты импортированных проектов остаются как есть, пока ничего не
    сдвинули. roots — изменённые задачи: трогаются только их потомки.
    Возвращает только изменившиеся задачи.
    """
    by_id = {i.id: i for i in items}
    preds: dict[int, list[Link]] = {i: [] for i in by_id}
    for ln in links:
        if ln.succ in by_id and ln.pred in by_id:
            preds[ln.succ].append(ln)
    scope = None
    if roots is not None:
        succs: dict[int, list[int]] = {}
        for ln in links:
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
        if (scope is not None and tid not in scope) or it.actual_finish or not it.start:
            continue
        cands = [c for ln in preds[tid] if (c := _constraint(cal, ln, by_id[ln.pred]))]
        if cands and max(cands) > it.start:
            it.start = cal.next_working(max(cands))
            it.finish = cal.finish(it.start, it.duration)
            changed[tid] = (it.start, it.finish)
    return changed
