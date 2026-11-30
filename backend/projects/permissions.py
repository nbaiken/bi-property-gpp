"""Права по ролям. Все проверки на сервере, фронт лишь скрывает кнопки.

Уровни доступа к проекту:
- manage — владелец, директор по развитию: план после утверждения, жизненный
  цикл, факт задним числом, снятие отметки.
- work — плюс менеджеры проекта: прогноз, исполнители, свои задачи, паспорт,
  файлы, закрытие задач.
- task — плюс исполнитель задачи: закрыть/сдвинуть прогноз своей задачи.
"""
from rest_framework.permissions import SAFE_METHODS, BasePermission

from .models import Role

CREATORS = {Role.DEV_DIRECTOR, Role.REGION_DEV_DIRECTOR, Role.DEV_HEAD, Role.DEV_MANAGER}
TOP_TIER = 5


def role(user) -> str | None:
    p = getattr(user, "profile", None)
    return p.role if p else None


def is_director(user) -> bool:
    return user.is_superuser or role(user) == Role.DEV_DIRECTOR


def directorate_id(user):
    p = getattr(user, "profile", None)
    return p.directorate_id if p else None


def can_manage(user, project) -> bool:
    if is_director(user) or project.owner_id == user.id:
        return True
    # директор по развитию управления — по проектам своего управления
    return role(user) == Role.REGION_DEV_DIRECTOR and directorate_id(user) == project.city.directorate_id


def tier(user, project) -> int:
    """Уровень, на котором пользователь решает вопросы по проекту (0 — не решает)."""
    if user.is_superuser or role(user) == Role.CEO:
        return TOP_TIER
    r, same_dir = role(user), directorate_id(user) == project.city.directorate_id
    if r == Role.DEV_DIRECTOR or (r == Role.REGION_DIRECTOR and same_dir):
        return 4
    if r == Role.REGION_DEV_DIRECTOR and same_dir:
        return 3
    if project.owner_id == user.id:
        return 2
    return 0


def can_work(user, project) -> bool:
    return can_manage(user, project) or project.managers.filter(pk=user.pk).exists()


def can_work_task(user, task) -> bool:
    return task.assignee_id == user.id or can_work(user, task.project)


def can_reopen(user, task) -> bool:
    """Снять отметку: владелец/директор — всегда, отметивший — в тот же день (случайное нажатие)."""
    from django.utils import timezone

    if can_manage(user, task.project):
        return True
    return (task.completed_by_id == user.id and task.completed_at is not None
            and timezone.localtime(task.completed_at).date() == timezone.localdate())


def can_create(user) -> bool:
    return user.is_superuser or role(user) in CREATORS


def can_archive(user) -> bool:
    return is_director(user) or user.is_staff


def capabilities(user, project) -> dict:
    """Что текущий пользователь может делать с проектом — для фронта."""
    manage = can_manage(user, project)
    work = manage or can_work(user, project)
    draft = project.status == project.Status.DRAFT
    return {
        "manage": manage,
        "work": work,
        "edit_baseline": manage or (work and draft),
        "approve": manage and draft,
        "archive": can_archive(user),
    }


class IsStaffOrReadOnly(BasePermission):
    """Справочники: читать всем, менять админу."""

    def has_permission(self, request, view):
        return request.method in SAFE_METHODS or bool(request.user and request.user.is_staff)
