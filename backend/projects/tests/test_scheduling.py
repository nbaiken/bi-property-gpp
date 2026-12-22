from datetime import date

from django.test import SimpleTestCase

from projects.scheduling import CycleError, Item, Link, WorkCalendar, driving_path, reflow, schedule

MON = date(2026, 12, 7)  # понедельник


class CalendarTests(SimpleTestCase):
    def test_weekend_skipped(self):
        cal = WorkCalendar()
        self.assertEqual(cal.finish(MON, 5), date(2026, 12, 11))  # пн..пт
        self.assertEqual(cal.finish(MON, 6), date(2026, 12, 14))  # через выходные
        self.assertEqual(cal.next_working(date(2026, 12, 12)), MON.replace(day=14))

    def test_holiday_and_working_saturday(self):
        cal = WorkCalendar({date(2026, 12, 16): False, date(2026, 12, 12): True})
        self.assertEqual(cal.add(date(2026, 12, 11), 1), date(2026, 12, 12))
        self.assertEqual(cal.finish(date(2026, 12, 15), 2), date(2026, 12, 17))
        self.assertEqual(cal.count(date(2026, 12, 14), date(2026, 12, 18)), 4)


class ScheduleTests(SimpleTestCase):
    def setUp(self):
        self.cal = WorkCalendar()

    def test_fs_chain(self):
        items = [Item(1, 5, 0), Item(2, 3, 1)]
        res = schedule(items, [Link(1, 2)], MON, self.cal)
        self.assertEqual(res[1], (MON, date(2026, 12, 11)))
        self.assertEqual(res[2], (date(2026, 12, 14), date(2026, 12, 16)))

    def test_overlap_and_parallel(self):
        items = [Item(1, 10, 0), Item(2, 5, 1), Item(3, 2, 2)]
        links = [Link(1, 2, "FS", -3), Link(1, 3, "SS", 2)]
        res = schedule(items, links, MON, self.cal)
        self.assertEqual(res[1][1], date(2026, 12, 18))
        self.assertEqual(res[2][0], date(2026, 12, 16))  # нахлёст 3 дня
        self.assertEqual(res[3][0], date(2026, 12, 9))  # старт +2 от начала

    def test_waits_for_all_predecessors(self):
        items = [Item(1, 2, 0), Item(2, 10, 1), Item(3, 1, 2)]
        res = schedule(items, [Link(1, 3), Link(2, 3)], MON, self.cal)
        self.assertEqual(res[3][0], date(2026, 12, 21))

    def test_cycle(self):
        with self.assertRaises(CycleError):
            schedule([Item(1, 1), Item(2, 1)], [Link(1, 2), Link(2, 1)], MON, self.cal)

    def test_cycle_names_only_its_tasks(self):
        # 1 → 2 → 3 → 2, задача 4 после цикла в него не входит
        items = [Item(i, 1, i) for i in (1, 2, 3, 4)]
        with self.assertRaises(CycleError) as ctx:
            schedule(items, [Link(1, 2), Link(2, 3), Link(3, 2), Link(3, 4)], MON, self.cal)
        self.assertIn(ctx.exception.ids, ([2, 3], [3, 2]))


class ReflowTests(SimpleTestCase):
    def setUp(self):
        self.cal = WorkCalendar()

    def test_pushes_later(self):
        a = Item(1, 5, 0, MON, date(2026, 12, 18))  # растянули на неделю
        b = Item(2, 3, 1, date(2026, 12, 14), date(2026, 12, 16))
        self.assertEqual(reflow([a, b], [Link(1, 2)], self.cal, {1})[2], (date(2026, 12, 21), date(2026, 12, 23)))

    def test_length_from_dates_not_stale_duration(self):
        a = Item(1, 5, 0, MON, date(2026, 12, 18))
        b = Item(2, 97, 1, date(2026, 12, 14), date(2026, 12, 16))  # duration устарела, по датам 3 дня
        self.assertEqual(reflow([a, b], [Link(1, 2)], self.cal, {1})[2], (date(2026, 12, 21), date(2026, 12, 23)))

    def test_delta_keeps_gap(self):
        # A кончалась 11.12, B стоит с паузой с 21.12; A сдвинули на +5 раб. дней — B тоже на +5
        before = {1: Item(1, 5, 0, MON, date(2026, 12, 11))}
        a = Item(1, 10, 0, MON, date(2026, 12, 18))
        b = Item(2, 3, 1, date(2026, 12, 21), date(2026, 12, 23))
        self.assertEqual(reflow([a, b], [Link(1, 2)], self.cal, {1}, before)[2], (date(2026, 12, 28), date(2026, 12, 30)))
        # закончили раньше на 3 раб. дня — пауза не схлопывается, B раньше на 3 раб. дня
        a2 = Item(1, 2, 0, MON, date(2026, 12, 8))
        b2 = Item(2, 3, 1, date(2026, 12, 21), date(2026, 12, 23))
        self.assertEqual(reflow([a2, b2], [Link(1, 2)], self.cal, {1}, before)[2], (date(2026, 12, 16), date(2026, 12, 18)))

    def test_pulls_earlier(self):
        a = Item(1, 2, 0, MON, date(2026, 12, 8))  # закончили раньше
        b = Item(2, 3, 1, date(2026, 12, 14), date(2026, 12, 16))
        self.assertEqual(reflow([a, b], [Link(1, 2)], self.cal, {1})[2], (date(2026, 12, 9), date(2026, 12, 11)))

    def test_done_untouched_and_started_anchored_to_fact(self):
        a = Item(1, 5, 0, MON, date(2026, 12, 25))
        done = Item(2, 3, 1, MON, date(2026, 12, 9), actual_finish=date(2026, 12, 9))
        started = Item(3, 2, 2, MON, date(2026, 12, 8), actual_start=date(2026, 12, 3))
        changed = reflow([a, done, started], [Link(1, 2), Link(1, 3)], self.cal, {1})
        self.assertNotIn(2, changed)
        self.assertEqual(changed[3], (date(2026, 12, 3), date(2026, 12, 4)))

    def test_chain_and_only_descendants(self):
        a = Item(1, 5, 0, MON, date(2026, 12, 11))
        b = Item(2, 1, 1, date(2027, 1, 4), date(2027, 1, 4))
        c = Item(3, 1, 2, date(2027, 1, 5), date(2027, 1, 5))
        d = Item(4, 1, 3, MON, MON)
        changed = reflow([a, b, c, d], [Link(1, 2), Link(2, 3)], self.cal, {1})
        self.assertEqual(changed, {2: (date(2026, 12, 14), date(2026, 12, 14)), 3: (date(2026, 12, 15), date(2026, 12, 15))})


class StartForTests(SimpleTestCase):
    def test_moves_whole_task_back_over_weekend(self):
        cal = WorkCalendar()
        self.assertEqual(cal.start_for(date(2026, 12, 15), 3), date(2026, 12, 11))  # вт ← пт, пн, вт
        self.assertEqual(cal.finish(cal.start_for(date(2026, 12, 15), 3), 3), date(2026, 12, 15))


class Ver2Tests(SimpleTestCase):
    """Логика ver. 2 (как MS Project): связи FF/SF, вплотную без before, «не раньше» от ручной правки."""

    def setUp(self):
        self.cal = WorkCalendar()

    def test_ff_finishes_with_predecessor(self):
        # A пн–пт 7–11.12, B 3 дня FF → B ср–пт 9–11.12
        r = schedule([Item(1, 5, 0), Item(2, 3, 1)], [Link(1, 2, "FF")], MON, self.cal)
        self.assertEqual(r[2], (date(2026, 12, 9), date(2026, 12, 11)))

    def test_sf_finishes_before_predecessor_starts(self):
        # A стартует 14.12 (после X 7–11.12), B 2 дня SF от A → B чт–пт 10–11.12
        items = [Item(0, 5, 0), Item(1, 5, 1), Item(2, 2, 2)]
        r = schedule(items, [Link(0, 1), Link(1, 2, "SF")], MON, self.cal)
        self.assertEqual(r[2], (date(2026, 12, 10), date(2026, 12, 11)))

    def test_ss_negative_lag_and_ff_lag(self):
        items = [Item(1, 10, 0), Item(2, 3, 1)]
        self.assertEqual(schedule(items, [Link(1, 2, "FF", 2)], MON, self.cal)[2], (date(2026, 12, 18), date(2026, 12, 22)))
        self.assertEqual(schedule(items, [Link(1, 2, "FS", -3)], MON, self.cal)[2], (date(2026, 12, 16), date(2026, 12, 18)))

    def test_tight_pulls_earlier_but_not_before_manual_date(self):
        a = Item(1, 2, 0, MON, date(2026, 12, 8))  # A закончилась раньше
        b = Item(2, 3, 1, date(2026, 12, 21), date(2026, 12, 23))
        self.assertEqual(reflow([a, b], [Link(1, 2)], self.cal, {1})[2], (date(2026, 12, 9), date(2026, 12, 11)))
        b2 = Item(2, 3, 1, date(2026, 12, 21), date(2026, 12, 23), not_before=date(2026, 12, 16))
        self.assertEqual(reflow([a, b2], [Link(1, 2)], self.cal, {1})[2], (date(2026, 12, 16), date(2026, 12, 18)))

    def test_driving_path_skips_task_with_slack(self):
        # A(5) → C(2); B(2) → C тоже, но у B резерв 3 дня — критический путь A, C
        items = [Item(1, 5, 0), Item(2, 2, 1), Item(3, 2, 2)]
        links = [Link(1, 3), Link(2, 3)]
        schedule(items, links, MON, self.cal)
        self.assertEqual(driving_path(items, links, self.cal, 3), {1, 3})
