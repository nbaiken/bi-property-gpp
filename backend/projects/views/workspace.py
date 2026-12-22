"""Личное пространство и дашборд: мои задачи, личные задачи, уведомления."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import mixins, viewsets
from rest_framework.decorators import action, api_view
from rest_framework.response import Response

from .. import permissions as perm
from .. import summary
from ..models import (
    Notification,
    PersonalTask,
    Project,
    Task,
)
from ..serializers import (
    NotificationSerializer,
    PersonalTaskSerializer,
    TaskSerializer,
)

User = get_user_model()


from .projects import task_annotations


@api_view(["GET"])
def my_tasks(request):
    qs = (Task.objects.filter(assignee=request.user, is_deleted=False)
          .exclude(project__status__in=["archived", "draft"])
          .select_related("project", "phase", "milestone", "assignee__profile", "function")
          .prefetch_related("pred_links").annotate(**task_annotations()))
    if request.query_params.get("done") != "1":
        qs = qs.filter(actual_finish__isnull=True)
    return Response(TaskSerializer(qs.order_by("forecast_finish"), many=True).data)


@api_view(["GET"])
def workspace(request):
    """Мои проекты (владелец или менеджер), просрочки и ближайшие сроки по ним."""
    u = request.user
    qs = Project.objects.exclude(status=Project.Status.ARCHIVED).filter(
        Q(owner=u) | Q(managers=u)).distinct()
    rows = summary.load_projects(qs)
    today = timezone.localdate()
    soon = today + timedelta(days=14)
    overdue, upcoming = [], []
    for p, tasks in rows:
        for t in tasks:
            if t.done or not t.forecast_finish:
                continue
            if t.forecast_finish < today:
                overdue.append(t)
            elif t.forecast_finish <= soon:
                upcoming.append(t)
    ser = lambda ts: TaskSerializer(sorted(ts, key=lambda t: t.forecast_finish), many=True).data  # noqa: E731
    return Response({
        "projects": [summary.project_row(p, ts) for p, ts in rows],
        "overdue": ser(overdue),
        "upcoming": ser(upcoming),
        "can_create": perm.can_create(u),
    })


@api_view(["GET"])
def dashboard(request):
    rows = summary.load_projects(
        Project.objects.exclude(status__in=["archived"]).filter(perm.visible_projects_q(request.user)).distinct())
    all_tasks = [t for _, ts in rows for t in ts]
    users = {u.id: u for u in User.objects.select_related("profile__function")}
    return Response({
        "projects": [
            {**summary.project_row(p, ts), **summary.roadmap(p, ts)} for p, ts in rows
        ],
        "workload": summary.workload(all_tasks, users),
        "today": timezone.localdate(),
    })


@api_view(["GET"])
def project_phase_tasks(request, pk):
    """Детализация для дашборда: задачи проекта (лёгкий ответ)."""
    p = get_object_or_404(Project, pk=pk)
    ts = p.tasks.filter(is_deleted=False).select_related("phase", "milestone", "assignee__profile", "function").annotate(**task_annotations()).order_by("phase__order", "order", "id")
    return Response(TaskSerializer(ts, many=True).data)


@api_view(["GET"])
def person_tasks(request, pk):
    ts = (Task.objects.filter(assignee_id=pk, is_deleted=False, actual_finish__isnull=True)
          .exclude(project__status="archived")
          .select_related("project", "phase", "milestone", "assignee__profile", "function").order_by("forecast_finish"))
    return Response(TaskSerializer(ts, many=True).data)


class PersonalTaskViewSet(viewsets.ModelViewSet):
    """Личные задачи вне проектов — только свои."""

    serializer_class = PersonalTaskSerializer

    def get_queryset(self):
        return PersonalTask.objects.filter(user=self.request.user).select_related("project")

    def perform_create(self, ser):
        ser.save(user=self.request.user)

    def perform_update(self, ser):
        st = ser.validated_data.get("state")
        done_at = timezone.localdate() if st == PersonalTask.State.DONE else None if st else ser.instance.done_at
        ser.save(done_at=done_at)


class NotificationViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = NotificationSerializer

    def get_queryset(self):
        return Notification.objects.filter(user=self.request.user)[:100]

    def list(self, request):
        qs = self.get_queryset()
        return Response({
            "unread": Notification.objects.filter(user=request.user, is_read=False).count(),
            "items": NotificationSerializer(qs, many=True).data,
        })

    @action(detail=False, methods=["post"])
    def read(self, request):
        qs = Notification.objects.filter(user=request.user, is_read=False)
        if ids := request.data.get("ids"):
            qs = qs.filter(pk__in=ids)
        qs.update(is_read=True)
        return Response(status=204)
