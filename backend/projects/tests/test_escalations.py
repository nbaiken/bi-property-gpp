from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from projects import escalations
from projects.models import City, Directorate, Escalation, Project, ProjectPhase, ProjectType, Role, Task

User = get_user_model()


def mk(email, role, directorate=None):
    u = User.objects.create(username=email, email=email)
    u.profile.role, u.profile.directorate = role, directorate
    u.profile.save()
    return u


class TierTests(TestCase):
    def setUp(self):
        self.north, south = Directorate.objects.create(name="Север"), Directorate.objects.create(name="Юг")
        city = City.objects.create(name="Астана", directorate=self.north)
        self.manager = mk("m@x", Role.DEV_MANAGER)
        self.owner = mk("o@x", Role.DEV_HEAD)
        self.rdev = mk("rd@x", Role.REGION_DEV_DIRECTOR, self.north)
        self.rdev_south = mk("rds@x", Role.REGION_DEV_DIRECTOR, south)
        self.rdir = mk("r@x", Role.REGION_DIRECTOR, self.north)
        self.ceo = mk("c@x", Role.CEO)
        today = timezone.localdate()
        self.p = Project.objects.create(name="P", project_type=ProjectType.objects.create(name="Продажа"), city=city,
                                        owner=self.owner, start_date=today, status=Project.Status.ACTIVE)
        self.p.managers.add(self.manager)
        ph = ProjectPhase.objects.create(project=self.p, name="Ф")
        self.t = Task.objects.create(project=self.p, phase=ph, name="T", forecast_start=today, forecast_finish=today)

    def test_chain_manager_to_ceo(self):
        e = escalations.raise_question(self.t, self.manager, "Нужно решение по земле")
        self.assertEqual(e.level, 2)
        with self.assertRaises(PermissionDenied):  # менеджер не решает на Tier 2
            escalations.resolve(e, self.manager, "ок")
        with self.assertRaises(ValidationError):  # поднять без причины нельзя
            escalations.move(e, self.owner, +1)
        escalations.move(e, self.owner, +1, "не моя зона")
        with self.assertRaises(PermissionDenied):  # чужое управление
            escalations.move(e, self.rdev_south, +1, "x")
        escalations.move(e, self.rdev, +1, "нужен директор")
        self.assertEqual(e.level, 4)
        escalations.move(e, self.rdir, +1, "к CEO")
        escalations.resolve(e, self.ceo, "Согласовано")
        e.refresh_from_db()
        self.assertEqual((e.level, e.status), (5, "resolved"))
        self.assertTrue(self.t.comments.filter(text__contains="Согласовано").exists())

    def test_question_on_overdue_task_merges_into_auto_card(self):
        self.t.forecast_finish = timezone.localdate() - timedelta(days=3)
        self.t.save()
        escalations.sync_overdue()
        e = escalations.raise_question(self.t, self.manager, "Нет ТУ от сетей")
        self.assertEqual(Escalation.objects.filter(task=self.t, status="open").count(), 1)
        self.assertFalse(e.auto)
        self.assertIn("Нет ТУ", e.question)

    def test_resolved_overdue_does_not_come_back(self):
        self.t.forecast_finish = timezone.localdate() - timedelta(days=3)
        self.t.save()
        escalations.sync_overdue()
        e = Escalation.objects.get(task=self.t)
        escalations.resolve(e, self.owner, "Ждём ТУ, срок держим")
        escalations.sync_overdue()
        self.assertFalse(Escalation.objects.filter(task=self.t, status="open").exists())

    def test_auto_overdue_opens_and_closes(self):
        self.t.forecast_finish = timezone.localdate() - timedelta(days=3)
        self.t.save()
        escalations.sync_overdue()
        e = Escalation.objects.get(task=self.t)
        self.assertEqual((e.level, e.auto, e.status), (2, True, "open"))
        escalations.sync_overdue()  # повторно не дублирует
        self.assertEqual(Escalation.objects.filter(task=self.t).count(), 1)
        self.t.forecast_finish = timezone.localdate() + timedelta(days=5)
        self.t.save()
        escalations.sync_overdue()
        e.refresh_from_db()
        self.assertEqual(e.status, "resolved")
