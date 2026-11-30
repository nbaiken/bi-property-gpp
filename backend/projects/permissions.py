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

CREATORS = {Role.DEV_DIRECTOR, Role.DEV_HEAD, Role.DEV_MANAGER}


def role(user) -> str | None:
    p = getattr(user, "profile", None)
    return p.role if p else None


def is_director(user) -> bool:
    return user.is_superuser or role(user) == Role.DEV_DIRECTOR


def can_manage(user, project) -> bool:
    return is_director(user) or project.owner_id == user.id


def can_work(user, project) -> bool:
    return can_manage(user, project) or project.managers.filter(pk=user.pk).exists()


def can_work_task(user, task) -> bool:
    return task.assignee_id == user.id or can_work(user, task.project)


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
