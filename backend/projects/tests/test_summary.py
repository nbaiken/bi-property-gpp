from datetime import date
from types import SimpleNamespace as NS

from django.test import SimpleTestCase

from projects.models import Project
from projects.summary import key_task, project_status


def task(ms, base, forecast, done=False):
    return NS(milestone_id=ms, base_finish=base, forecast_finish=forecast, actual_finish=None, done=done,
              delay_days=(forecast - base).days if base and forecast else 0)


def project(key_ms, gpp=None):
    return NS(status=Project.Status.ACTIVE, gpp_deadline=gpp, project_type=NS(key_milestone_id=key_ms))


class ProjectStatusTests(SimpleTestCase):
    def test_key_milestone_without_dates_falls_back_to_last_milestone(self):
        # Как «БЦ Атырау»: тип «Продажа», но у «Старта продаж» нет дат, а ввод уехал на +153 дня.
        sales = task(8, None, None)
        handover = task(10, date(2027, 7, 31), date(2027, 12, 31))
        tasks = [task(6, date(2026, 3, 1), date(2027, 1, 28)), sales, handover]
        self.assertIs(key_task(project(8), tasks), handover)
        self.assertEqual(project_status(project(8), tasks)[0], "late")

    def test_key_milestone_with_dates_is_used(self):
        sales = task(8, date(2027, 3, 1), date(2027, 3, 1))
        tasks = [sales, task(10, date(2027, 7, 31), date(2027, 12, 31))]
        self.assertIs(key_task(project(8), tasks), sales)
        self.assertEqual(project_status(project(8), tasks)[0], "ok")
