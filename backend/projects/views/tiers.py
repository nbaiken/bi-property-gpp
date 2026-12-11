"""Эскалации по тирам и участники тиров."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from .. import escalations
from .. import permissions as perm
from ..models import (
    Escalation,
    Task,
    TierMember,
)
from ..serializers import (
    EscalationSerializer,
    TierMemberSerializer,
)
from .common import _date

User = get_user_model()




class TierMemberViewSet(viewsets.ModelViewSet):
    """Админка «Тиры: доступ» — кто решает на каком уровне."""

    queryset = TierMember.objects.select_related("user__profile", "directorate").order_by("level", "user__last_name")
    serializer_class = TierMemberSerializer
    permission_classes = [perm.CanAdminUsers]


class EscalationViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """Доска тиров."""

    serializer_class = EscalationSerializer

    def get_queryset(self):
        since = timezone.now() - timedelta(days=30)
        return Escalation.objects.select_related(
            "task__project__city__directorate", "task__project__owner", "task__assignee__profile",
            "task__milestone", "raised_by__profile", "resolved_by__profile",
        ).filter(Q(status="open") | Q(status="resolved", resolved_at__gte=since))

    def list(self, request):
        """Свой тир и следующий: открытые + решённые за 30 дней."""
        escalations.sync_overdue()
        items = escalations.visible(request.user, list(self.get_queryset()))
        return Response({
            "levels": escalations.user_levels(request.user),
            "items": EscalationSerializer(items, many=True, context={"request": request}).data,
        })

    @action(detail=True, methods=["post"])
    def hold(self, request, pk=None):
        e = self.get_object()
        escalations.hold(e, request.user, request.data.get("reason", ""), _date(request.data.get("until"), "until"))
        return Response(status=204)

    @action(detail=True, methods=["post"])
    def unhold(self, request, pk=None):
        e = self.get_object()
        escalations.unhold(e, request.user)
        return Response(status=204)

    @action(detail=False, methods=["post"], url_path="raise")
    def raise_(self, request):
        t = get_object_or_404(Task.objects.select_related("project"), pk=request.data.get("task"))
        e = escalations.raise_question(t, request.user, request.data.get("question", ""))
        return Response(EscalationSerializer(e, context={"request": request}).data, status=201)

    @action(detail=True, methods=["post"])
    def up(self, request, pk=None):
        e = self.get_object()
        escalations.move(e, request.user, +1, request.data.get("note", ""))
        return Response(status=204)

    @action(detail=True, methods=["post"])
    def down(self, request, pk=None):
        e = self.get_object()
        escalations.move(e, request.user, -1, request.data.get("note", ""))
        return Response(status=204)

    @action(detail=True, methods=["post"])
    def resolve(self, request, pk=None):
        e = self.get_object()
        escalations.resolve(e, request.user, request.data.get("decision", ""))
        return Response(status=204)
