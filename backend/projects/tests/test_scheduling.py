from datetime import date

from django.test import SimpleTestCase

from projects.scheduling import CycleError, Item, Link, WorkCalendar, cascade, schedule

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


class CascadeTests(SimpleTestCase):
    def setUp(self):
        self.cal = WorkCalendar()

    def test_pushes_later_only(self):
        a = Item(1, 5, 0, MON, date(2026, 12, 18))  # растянули на неделю
        b = Item(2, 3, 1, date(2026, 12, 14), date(2026, 12, 16))
        changed = cascade([a, b], [Link(1, 2)], self.cal)
        self.assertEqual(changed[2], (date(2026, 12, 21), date(2026, 12, 23)))

    def test_slack_absorbs_and_never_pulls_earlier(self):
        a = Item(1, 5, 0, MON, date(2026, 12, 11))
        b = Item(2, 3, 1, date(2027, 1, 11), date(2027, 1, 13))  # запас большой
        self.assertEqual(cascade([a, b], [Link(1, 2)], self.cal), {})

    def test_done_tasks_untouched(self):
        a = Item(1, 5, 0, MON, date(2026, 12, 25))
        b = Item(2, 3, 1, MON, date(2026, 12, 9), actual_finish=date(2026, 12, 9))
        self.assertEqual(cascade([a, b], [Link(1, 2)], self.cal), {})

    def test_only_descendants_of_roots(self):
        a = Item(1, 5, 0, MON, date(2026, 12, 18))
        b = Item(2, 3, 1, date(2026, 12, 14), date(2026, 12, 16))
        c = Item(3, 1, 2, MON, MON)
        d = Item(4, 1, 3, MON, MON)  # c->d нарушена, но c не менялась
        changed = cascade([a, b, c, d], [Link(1, 2), Link(3, 4)], self.cal, roots={1})
        self.assertEqual(set(changed), {2})
