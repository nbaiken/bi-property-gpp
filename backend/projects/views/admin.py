"""Админка: роли доступа и аудит."""

from django.contrib.auth import get_user_model
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .. import permissions as perm
from ..models import (
    AccessRole,
    ChangeLog,
)
from ..serializers import (
    AccessRoleSerializer,
    ChangeLogSerializer,
)

User = get_user_model()




class AccessRoleViewSet(viewsets.ModelViewSet):
    """Конструктор ролей."""

    queryset = AccessRole.objects.all()
    serializer_class = AccessRoleSerializer

    def get_permissions(self):
        # список ролей нужен всем (подписи, выбор владельца), менять — по праву «Пользователи и роли»
        return [IsAuthenticated()] if self.action in ("list", "retrieve", "catalog") else [perm.CanAdminUsers()]

    @action(detail=False, methods=["get"])
    def catalog(self, request):
        from .rbac import CATALOG, OPTION_LABELS
        return Response([{"key": k, "group": g, "label": lbl, "options": [{"value": o, "label": OPTION_LABELS[o]} for o in opts]}
                         for k, g, lbl, opts in CATALOG])

    def perform_destroy(self, r):
        from django.contrib.auth import get_user_model
        if r.is_system:
            raise ValidationError("Системную роль удалить нельзя — измените её права.")
        if get_user_model().objects.filter(profile__role=r.code).exists():
            raise ValidationError("У роли есть пользователи — сначала назначьте им другую роль.")
        if r.function and (r.function.templatetask_set.exists() or r.function.task_set.exists()):
            raise ValidationError("Роль указана в шаблонах или задачах — сначала замените её там.")
        if r.function:
            r.function.delete()
        r.delete()


class AuditViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """Журнал действий для админа."""

    serializer_class = ChangeLogSerializer

    def get_queryset(self):
        if perm.perms(self.request.user)["audit"] != "read":
            raise PermissionDenied()
        return ChangeLog.objects.select_related("user", "task", "project")[:500]
