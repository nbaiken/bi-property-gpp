"""Доска тиров: вынос вопросов по задачам ГПР на уровень выше.

Поднимать выше — только вручную. Просроченные задачи сами попадают в Tier 2
(sync_overdue), а такая авто-эскалация закрывается сама, когда задачу закрыли
или перенесли срок.
"""
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import F, Q
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from . import permissions as perm
from .models import Comment, Escalation, Role, Task, fio
from .services import log, notify

User = get_user_model()
TIER_NAMES = {
    2: "руководитель отдела развития",
    3: "директор по развитию управления",
    4: "директор управления и директор по развитию",
    5: "CEO",
}


def deciders(project, level):
    """Кто решает вопросы проекта на уровне level."""
    d = project.city.directorate_id
    if level == 2:
        return [project.owner]
    if level == 3:
        return list(User.objects.filter(profile__role=Role.REGION_DEV_DIRECTOR, profile__directorate_id=d))
    if level == 4:
        return list(User.objects.filter(
            Q(profile__role=Role.DEV_DIRECTOR) | Q(profile__role=Role.REGION_DIRECTOR, profile__directorate_id=d)))
    return list(User.objects.filter(profile__role=Role.CEO))


def _announce(e, actor, text):
    p = e.task.project
    for u in deciders(p, e.level):
        notify(u, f"Tier {e.level}: {text} — «{p.name}», задача «{e.task.name}»", p, e.task, actor=actor)


def decider_names(e, cache):
    """ФИО тех, кто решает вопрос на текущем уровне (cache — на один ответ API)."""
    p = e.task.project
    key = (p.owner_id if e.level == 2 else p.city.directorate_id, e.level)
    if key not in cache:
        cache[key] = [fio(u) for u in deciders(p, e.level)]
    return cache[key]


def can_act(user, e) -> bool:
    return perm.tier(user, e.task.project) >= e.level


def raise_question(task, user, question):
    """Менеджер/исполнитель выносит вопрос в Tier 2."""
    if not perm.can_work_task(user, task):
        raise PermissionDenied("Выносить вопросы могут участники проекта.")
    if not (question or "").strip():
        raise ValidationError({"question": "Опишите вопрос и какое решение нужно."})
    open_ = task.escalations.filter(status=Escalation.Status.OPEN).first()
    if open_ and not open_.auto:
        raise ValidationError(f"По задаче уже есть открытый вопрос (Tier {open_.level}) — он на доске тиров.")
    if open_:  # просрочка уже в Tier 2 — вопрос дополняет её, а не создаёт вторую карточку
        open_.auto, open_.raised_by = False, user
        open_.question = f"{question.strip()}\n\n({open_.question})"
        open_.save()
        e = open_
    else:
        e = Escalation.objects.create(task=task, level=2, question=question.strip(), raised_by=user)
    log(task.project, user, f"Вопрос вынесен на Tier {e.level}", question.strip()[:200], task=task)
    _announce(e, user, "новый вопрос")
    return e


@transaction.atomic
def move(e, user, direction, note=""):
    """Поднять выше (+1) или вернуть ниже (-1)."""
    if e.status != Escalation.Status.OPEN:
        raise ValidationError("Вопрос уже решён.")
    if not can_act(user, e):
        raise PermissionDenied(f"Вопрос на уровне Tier {e.level} — решает {TIER_NAMES[e.level]}.")
    new = e.level + direction
    if not 2 <= new <= perm.TOP_TIER:
        raise ValidationError("Выше/ниже уровня нет.")
    if direction > 0 and not note.strip():
        raise ValidationError({"note": "Напишите, почему вопрос нельзя решить на этом уровне."})
    e.level, e.level_changed_at, e.auto = new, timezone.now(), False
    if note.strip():
        e.question += f"\n\n[{fio(user)}, Tier {new - direction} → {new}]: {note.strip()}"
    e.save()
    word = "поднят на" if direction > 0 else "возвращён на"
    log(e.task.project, user, f"Вопрос {word} Tier {new}", note, task=e.task)
    _announce(e, user, "вопрос " + word.split()[0])


@transaction.atomic
def resolve(e, user, decision):
    if e.status != Escalation.Status.OPEN:
        raise ValidationError("Вопрос уже решён.")
    if not can_act(user, e):
        raise PermissionDenied(f"Вопрос на уровне Tier {e.level} — решает {TIER_NAMES[e.level]}.")
    if not (decision or "").strip():
        raise ValidationError({"decision": "Запишите решение."})
    e.status, e.decision, e.resolved_by, e.resolved_at = (
        Escalation.Status.RESOLVED, decision.strip(), user, timezone.now())
    e.save()
    t, p = e.task, e.task.project
    Comment.objects.create(project=p, task=t, author=user, text=f"Решение (Tier {e.level}): {e.decision}")
    log(p, user, f"Вопрос решён на Tier {e.level}", e.decision[:200], task=t)
    for u in {e.raised_by, t.assignee, p.owner, *p.managers.all()} - {None}:
        notify(u, f"Решение по «{t.name}» (Tier {e.level}): {e.decision[:100]}", p, t, actor=user)


def sync_overdue():
    """Просроченные задачи → авто-вопрос в Tier 2; неактуальные авто-вопросы закрыть.

    shortcut: считается при открытии доски, а не по расписанию; если доска нужна
    с уведомлениями в момент просрочки — перенести в периодическую задачу.
    """
    today = timezone.localdate()
    overdue = (Task.objects.filter(
        is_deleted=False, actual_finish__isnull=True, forecast_finish__lt=today,
        project__status__in=["active"],
    ).exclude(escalations__status=Escalation.Status.OPEN)
        # по этой просрочке уже приняли решение — не возвращать, пока срок не сдвинут и не просрочен снова
        .exclude(escalations__status=Escalation.Status.RESOLVED, escalations__resolved_at__date__gt=F("forecast_finish")))
    per_owner = {}
    for t in overdue.select_related("project__owner", "project__city"):
        Escalation.objects.create(
            task=t, level=2, auto=True,
            question=f"Задача просрочена: срок по прогнозу {t.forecast_finish:%d.%m.%Y}.",
        )
        per_owner.setdefault(t.project.owner, []).append(t)
    for owner, ts in per_owner.items():  # одно сводное уведомление, а не по штуке на задачу
        names = ", ".join(f"«{t.name}»" for t in ts[:3]) + (f" и ещё {len(ts) - 3}" if len(ts) > 3 else "")
        notify(owner, f"Tier 2: новых просроченных задач — {len(ts)}: {names}", ts[0].project if len(ts) == 1 else None)
    stale = Escalation.objects.filter(status=Escalation.Status.OPEN, auto=True).filter(
        Q(task__actual_finish__isnull=False) | Q(task__forecast_finish__gte=today) | Q(task__is_deleted=True))
    stale.update(status=Escalation.Status.RESOLVED, resolved_at=timezone.now(),
                 decision="Закрыто автоматически: задача выполнена или срок перенесён.")
