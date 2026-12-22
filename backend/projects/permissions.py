"""Права. Все проверки на сервере, фронт лишь скрывает кнопки.

Права берутся из роли пользователя (конструктор ролей в админке, rbac.py).
Галочка «Администратор» (is_staff) и суперпользователь — все права.
Исполнитель задачи всегда может вести свою задачу (прогноз, чек-лист, файлы).
"""
from django.db.models import Max, Q
from rest_framework.permissions import SAFE_METHODS, BasePermission

from .rbac import MAXIMUM, MINIMUM

TOP_TIER = 5


def role(user) -> str | None:
    p = getattr(user, "profile", None)
    return p.role if p else None


def directorate_id(user):
    p = getattr(user, "profile", None)
    return p.directorate_id if p else None


def role_def(user):
    """AccessRole пользователя (кешируется на объекте на время запроса)."""
    if not hasattr(user, "_role_def"):
        from .models import AccessRole
        user._role_def = AccessRole.objects.filter(code=role(user)).first() if role(user) else None
    return user._role_def


def perms(user) -> dict:
    if user.is_superuser or user.is_staff:
        return dict(MAXIMUM)
    r = role_def(user)
    return {**MINIMUM, **(r.permissions if r else {})}


def in_scope(user, project, scope) -> bool:
    if scope == "all":
        return True
    if scope in (None, "none", "no"):
        return False
    team = project.owner_id == user.id or (scope != "owner" and project.managers.filter(pk=user.pk).exists())
    if scope == "directorate":
        return team or directorate_id(user) == project.city.directorate_id
    return team


def can(user, key, project=None) -> bool:
    v = perms(user).get(key)
    return in_scope(user, project, v) if project is not None else v not in (None, "none", "no", "read")


# --- проверки, которыми пользуется остальной код ---------------------------------


def can_manage(user, project) -> bool:
    """План после утверждения, утвердить график, срок ГПП."""
    return can(user, "plan_manage", project)


def can_lifecycle(user, project) -> bool:
    return can(user, "project_lifecycle", project)


def can_edit_project(user, project) -> bool:
    return can(user, "project_edit", project)


def can_work(user, project) -> bool:
    """Вести задачи проекта."""
    return can(user, "tasks_manage", project)


def can_work_task(user, task) -> bool:
    return task.assignee_id == user.id or can_work(user, task.project)


def can_complete(user, task) -> bool:
    v = perms(user)["task_complete"]
    if v == "none":
        return False
    if task.assignee_id == user.id:
        return True
    if v == "assignee":
        return False
    return in_scope(user, task.project, "owner" if v == "assignee_owner" else v)


def can_backdate(user, project) -> bool:
    return can(user, "task_backdate", project)


def can_reopen(user, task) -> bool:
    """Снять отметку: по праву «задним числом» — всегда, отметивший — в тот же день (случайное нажатие)."""
    from django.utils import timezone

    if can_backdate(user, task.project):
        return True
    return (task.completed_by_id == user.id and task.completed_at is not None
            and timezone.localtime(task.completed_at).date() == timezone.localdate())


def can_create(user) -> bool:
    return can(user, "project_create")


def can_archive(user) -> bool:
    return can(user, "project_archive")


def visible_projects_q(user) -> Q:
    """Фильтр проектов по праву «Видеть проекты»."""
    v = perms(user)["projects_view"]
    if v == "all":
        return Q()
    team = Q(owner=user) | Q(managers=user) | Q(tasks__assignee=user)
    return team | Q(city__directorate_id=directorate_id(user)) if v == "directorate" else team


def tier(user, project) -> int:
    """Уровень, на котором пользователь решает вопросы по проекту (0 — не решает).

    Максимум из: тира роли (по управлению или везде), назначений «Тиры: доступ»,
    Tier 2 у владельца проекта.
    """
    if user.is_superuser:
        return TOP_TIER
    from .models import TierMember

    level = TierMember.objects.filter(user=user).filter(
        Q(directorate__isnull=True) | Q(directorate_id=project.city.directorate_id)
    ).aggregate(m=Max("level"))["m"] or 0
    r = role_def(user)
    if r and r.tier_level and (not r.tier_by_directorate or directorate_id(user) == project.city.directorate_id):
        level = max(level, r.tier_level)
    return max(level, 2 if project.owner_id == user.id else 0)


def capabilities(user, project) -> dict:
    """Что текущий пользователь может делать с проектом — для фронта."""
    manage = can_manage(user, project)
    work = can_work(user, project)
    draft = project.status == project.Status.DRAFT
    return {
        "manage": manage,
        "work": work,
        "edit": can_edit_project(user, project),
        "lifecycle": can_lifecycle(user, project),
        "backdate": can_backdate(user, project),
        "edit_baseline": manage or (work and draft),
        "approve": manage and draft,
        "archive": can_archive(user),
    }


class IsStaffOrReadOnly(BasePermission):
    """Справочники и шаблоны: читать всем, менять — по праву «Шаблоны, справочники»."""

    def has_permission(self, request, view):
        return request.method in SAFE_METHODS or bool(request.user and perms(request.user)["catalog_edit"] == "edit")


class CanAdminUsers(BasePermission):
    """Пользователи, роли, доступ к тирам."""

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and perms(request.user)["users_admin"] == "edit")


def can_prioritize(user) -> bool:
    """Порядок и ★ приоритетных проектов: администратор и директор по развитию."""
    return user.is_staff or role(user) == "dev_director"
