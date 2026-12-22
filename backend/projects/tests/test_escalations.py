from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from projects import escalations
from projects.models import (
    AccessRole, City, Directorate, Escalation, Project, ProjectPhase, ProjectType, Role, Task, TierMember,
)

User = get_user_model()


def mk(email, role, directorate=None):
    u = User.objects.create(username=email, email=email)
    u.profile.role, u.profile.directorate = role, directorate
    u.profile.save()
    return u


def mk_fresh(u):
    """Тот же пользователь без кеша роли (права читаются заново)."""
    return User.objects.get(pk=u.pk)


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

    def test_visibility_own_and_next_tier(self):
        e = escalations.raise_question(self.t, self.manager, "вопрос")
        lv = lambda u: [x.level for x in escalations.visible(u, [e])]  # noqa: E731
        self.assertEqual(lv(self.manager), [2])
        self.assertEqual(lv(self.owner), [2])
        self.assertEqual(lv(self.rdev_south), [])  # чужое управление
        self.assertEqual(lv(self.ceo), [])  # CEO видит только Tier 5
        escalations.move(e, self.owner, +1, "выше")
        self.assertEqual(lv(self.owner), [3])  # следующий уровень — только смотреть
        self.assertEqual(lv(self.manager), [])
        escalations.move(e, self.rdev, +1, "выше")
        escalations.move(e, self.rdir, +1, "выше")
        self.assertEqual(lv(self.ceo), [5])
        self.assertEqual(escalations.user_levels(self.ceo), [5])
        self.assertEqual(escalations.user_levels(self.owner), [2, 3])

    def test_tier_access_by_assignment(self):
        from projects import permissions as perm
        guest = mk("g@x", Role.EXECUTOR)
        self.assertEqual(perm.tier(guest, self.p), 0)
        m = TierMember.objects.create(level=3, user=guest, directorate=self.north)
        self.assertEqual(perm.tier(mk_fresh(guest), self.p), 3)  # человека добавили на тир — получил доступ
        self.assertIn(guest, escalations.deciders(self.p, 3))
        m.delete()
        self.assertEqual(perm.tier(mk_fresh(guest), self.p), 0)  # убрали — доступ пропал

    def test_role_constructor_changes_rights(self):
        from projects import permissions as perm
        mgr_role = AccessRole.objects.get(code="dev_manager")
        self.assertEqual(perm.tier(self.rdev, self.p), 3)  # тир даёт роль
        self.assertTrue(perm.can_complete(self.manager, self.t))  # менеджер проекта закрывает чужую задачу
        mgr_role.permissions = {**mgr_role.permissions, "task_complete": "assignee_owner"}
        mgr_role.save()
        self.assertFalse(perm.can_complete(mk_fresh(self.manager), self.t))  # теперь — только исполнитель или владелец
        self.assertTrue(perm.can_complete(self.owner, self.t))
        new = AccessRole.objects.create(code="analyst", name="Аналитик", permissions={"projects_view": "all"}, tier_level=4)
        a = mk("a@x", "analyst")
        self.assertEqual(perm.tier(a, self.p), 4)
        self.assertFalse(perm.can_create(a))
        self.assertTrue(new.permissions)

    def test_hold_needs_reason_and_date(self):
        e = escalations.raise_question(self.t, self.manager, "вопрос")
        with self.assertRaises(ValidationError):
            escalations.hold(e, self.owner, "", timezone.localdate())
        with self.assertRaises(PermissionDenied):
            escalations.hold(e, self.manager, "ждём", timezone.localdate())
        escalations.hold(e, self.owner, "ждём ответ акимата", timezone.localdate() + timedelta(days=5))
        self.assertEqual(e.stage, "hold")
        e.hold_until = timezone.localdate() - timedelta(days=1)  # срок стопа прошёл — снова в работе
        self.assertEqual(e.stage, "work")

    def test_undo_done_same_day_by_author(self):
        from projects import services
        self.t.assignee = self.manager
        self.t.in_progress = True
        self.t.actual_start = timezone.localdate()
        self.t.save()
        services.complete(self.t, self.manager)
        other = mk("x@x", Role.DEV_MANAGER)
        with self.assertRaises(PermissionDenied):
            services.reopen(self.t, other)
        services.reopen(self.t, self.manager)  # случайное нажатие — отметивший возвращает сам
        self.t.refresh_from_db()
        self.assertIsNone(self.t.actual_finish)
        self.assertTrue(self.t.in_progress)  # начатая задача — снова «В работе»
        services.complete(self.t, self.manager)
        self.t.refresh_from_db()
        self.t.completed_at -= timedelta(days=1)  # на следующий день — уже только владелец
        self.t.save()
        with self.assertRaises(PermissionDenied):
            services.reopen(self.t, self.manager)
        services.reopen(self.t, self.owner)

    def test_undo_returns_unstarted_task_to_plan(self):
        from projects import services
        services.complete(self.t, self.manager)
        services.reopen(self.t, self.manager)
        self.t.refresh_from_db()
        self.assertFalse(self.t.in_progress)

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
