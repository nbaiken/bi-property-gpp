from datetime import date

from django.test import TestCase

from projects import services
from projects.models import City, Directorate, Project, ProjectPhase, ProjectType, Role, Task
from projects.tests.test_escalations import mk


class AddTaskTests(TestCase):
    """Новая задача: план — после плана предшественника, место — в выбранной фазе."""

    def setUp(self):
        city = City.objects.create(name="Астана", directorate=Directorate.objects.create(name="Север"))
        self.owner = mk("o@x", Role.DEV_HEAD)
        self.p = Project.objects.create(name="P", project_type=ProjectType.objects.create(name="Продажа"), city=city,
                                        owner=self.owner, start_date=date(2026, 12, 7), status=Project.Status.ACTIVE)
        self.f1 = ProjectPhase.objects.create(project=self.p, name="Ф1", order=0)
        self.f2 = ProjectPhase.objects.create(project=self.p, name="Ф2", order=1)
        # A: план до 11.12, прогноз съехал до 18.12; B, C — во второй фазе
        self.a = Task.objects.create(project=self.p, phase=self.f1, name="A", order=0,
                                     base_start=date(2026, 12, 7), base_finish=date(2026, 12, 11),
                                     forecast_start=date(2026, 12, 7), forecast_finish=date(2026, 12, 18))
        self.b = Task.objects.create(project=self.p, phase=self.f2, name="B", order=0,
                                     base_start=date(2026, 12, 7), base_finish=date(2026, 12, 8))
        self.c = Task.objects.create(project=self.p, phase=self.f2, name="C", order=1,
                                     base_start=date(2026, 12, 21), base_finish=date(2026, 12, 25))

    def test_dates_from_plan_and_place_in_chosen_phase(self):
        t = services.add_task(self.p, self.owner, phase=self.f2, name="N", duration=3, after=self.a)
        self.assertEqual((t.base_start, t.base_finish), (date(2026, 12, 14), date(2026, 12, 16)))  # после плана A
        self.assertEqual((t.forecast_start, t.forecast_finish), (date(2026, 12, 21), date(2026, 12, 23)))  # после прогноза A
        self.assertEqual(t.phase, self.f2)
        names = list(self.p.tasks.filter(phase=self.f2).order_by("order", "id").values_list("name", flat=True))
        self.assertEqual(names, ["B", "N", "C"])  # по дате начала среди задач фазы
        self.assertTrue(t.pred_links.filter(pred=self.a).exists())

    def test_same_phase_goes_right_after(self):
        x = Task.objects.create(project=self.p, phase=self.f1, name="X", order=1)
        services.add_task(self.p, self.owner, phase=self.f1, name="N", duration=1, after=self.a)
        names = list(self.p.tasks.filter(phase=self.f1).order_by("order", "id").values_list("name", flat=True))
        self.assertEqual(names, ["A", "N", "X"])
        x.refresh_from_db()
        self.assertEqual(x.order, 2)


class ClearFactTests(AddTaskTests):
    """Админ стирает ошибочный факт: задача возвращается, прогноз снова за планом."""

    def test_admin_clears_fact_others_cannot(self):
        from rest_framework.exceptions import PermissionDenied
        self.a.actual_start, self.a.actual_finish = date(2026, 12, 7), date(2026, 12, 9)
        self.a.save()
        with self.assertRaises(PermissionDenied):
            services.clear_fact(self.a, self.owner, "finish")
        admin = mk("adm@x", Role.DEV_HEAD)
        admin.is_staff = True
        admin.save()
        services.clear_fact(self.a, admin, "finish")
        self.a.refresh_from_db()
        self.assertEqual((self.a.actual_finish, self.a.done), (None, False))
        services.clear_fact(self.a, admin, "start")
        self.a.refresh_from_db()
        self.assertEqual((self.a.actual_start, self.a.in_progress), (None, False))
        self.assertEqual((self.a.forecast_start, self.a.forecast_finish), (date(2026, 12, 7), date(2026, 12, 11)))


class InsertBetweenTests(AddTaskTests):
    def test_new_task_goes_between_and_pushes_next(self):
        from projects.models import TaskLink
        x = Task.objects.create(project=self.p, phase=self.f1, name="X", order=1, duration=2,
                                forecast_start=date(2026, 12, 21), forecast_finish=date(2026, 12, 22))
        TaskLink.objects.create(pred=self.a, succ=x)
        n = services.add_task(self.p, self.owner, phase=self.f1, name="N", duration=3, after=self.a, then=x)
        self.assertFalse(TaskLink.objects.filter(pred=self.a, succ=x).exists())
        self.assertTrue(TaskLink.objects.filter(pred=n, succ=x).exists())
        x.refresh_from_db()
        self.assertEqual(x.forecast_start, date(2026, 12, 24))  # после N (21–23.12)
        names = list(self.p.tasks.filter(phase=self.f1).order_by("order", "id").values_list("name", flat=True))
        self.assertEqual(names, ["A", "N", "X"])


class DetailOrderTests(AddTaskTests):
    def test_project_detail_keeps_table_order(self):
        from projects.views import _project_detail
        services.add_task(self.p, self.owner, phase=self.f1, name="N", duration=1, after=self.a)
        Task.objects.create(project=self.p, phase=self.f1, name="Z", order=5)
        names = [t["name"] for t in _project_detail(self.p, self.owner)["tasks"] if t["phase"] == self.f1.id]
        self.assertEqual(names, ["A", "N", "Z"])
