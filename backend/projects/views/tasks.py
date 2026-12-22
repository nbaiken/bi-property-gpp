"""Задачи проекта: выполнение, факт/прогноз/план, добавление, связи, чек-листы."""

from django.contrib.auth import get_user_model
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from .. import permissions as perm
from .. import services
from ..models import (
    ChecklistItem,
    Function,
    Project,
    ProjectPhase,
    Task,
    TaskLink,
)
from ..serializers import (
    ChecklistItemSerializer,
    TaskLinkSerializer,
    TaskSerializer,
)

User = get_user_model()


from .common import _date


class TaskViewSet(mixins.RetrieveModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    queryset = Task.objects.select_related("project", "phase", "milestone", "assignee__profile", "function")
    serializer_class = TaskSerializer

    def _ok(self, task):
        task.refresh_from_db()
        return TaskSerializer(task).data

    def perform_update(self, ser):
        if not perm.can_work_task(self.request.user, ser.instance):
            raise PermissionDenied("Недостаточно прав.")
        ser.save()

    @action(detail=True, methods=["post"])
    def complete(self, request, pk=None):
        t = self.get_object()
        impact = services.complete(t, request.user, _date(request.data.get("date"), "date"))
        return Response({"task": self._ok(t), "impact": impact})

    @action(detail=True, methods=["get", "post"])
    def checklist(self, request, pk=None):
        t = self.get_object()
        if request.method == "POST":
            if not perm.can_work_task(request.user, t):
                raise PermissionDenied("Чек-лист правят участники проекта и исполнитель задачи.")
            text = (request.data.get("text") or "").strip()
            if not text:
                raise ValidationError({"text": "Пустой пункт."})
            ChecklistItem.objects.create(task=t, text=text, order=t.checklist.count())
        return Response(ChecklistItemSerializer(t.checklist.select_related("done_by__profile"), many=True).data)

    @action(detail=True, methods=["post"])
    def start(self, request, pk=None):
        t = self.get_object()
        impact = services.start(t, request.user, _date(request.data.get("date"), "date"))
        return Response({"task": self._ok(t), "impact": impact})

    @action(detail=True, methods=["post"])
    def stop(self, request, pk=None):
        t = self.get_object()
        services.stop(t, request.user)
        return Response({"task": self._ok(t)})

    @action(detail=True, methods=["post"])
    def reopen(self, request, pk=None):
        t = self.get_object()
        impact = services.reopen(t, request.user)
        return Response({"task": self._ok(t), "impact": impact})

    @action(detail=True, methods=["post"])
    def forecast(self, request, pk=None):
        """{start?, finish?, shift?, reason, dry_run} → новый прогноз + влияние на вехи."""
        t = self.get_object()
        d = request.data
        impact = services.set_forecast(
            t, request.user, start=_date(d.get("start"), "start"), finish=_date(d.get("finish"), "finish"),
            shift=d.get("shift"), reason=d.get("reason", ""), dry_run=bool(d.get("dry_run")),
        )
        return Response({"task": self._ok(t), "impact": impact})

    @action(detail=True, methods=["post"])
    def clear_fact(self, request, pk=None):
        """{field: start|finish} — стереть факт (только администратор)."""
        t = self.get_object()
        impact = services.clear_fact(t, request.user, request.data.get("field"))
        return Response({"task": self._ok(t), "impact": impact})

    @action(detail=True, methods=["post"])
    def fact(self, request, pk=None):
        """{start?, finish?} — факт начала/окончания из ячейки таблицы."""
        t = self.get_object()
        d = request.data
        impact = services.set_fact(t, request.user, fact_start=_date(d.get("start"), "start"),
                                  fact_finish=_date(d.get("finish"), "finish"))
        return Response({"task": self._ok(t), "impact": impact})

    @action(detail=True, methods=["post"])
    def baseline(self, request, pk=None):
        t = self.get_object()
        d = request.data
        impact = services.set_baseline(t, request.user, start=_date(d.get("start"), "start"),
                                       finish=_date(d.get("finish"), "finish"), reason=d.get("reason", ""))
        return Response({"task": self._ok(t), "impact": impact})

    @action(detail=True, methods=["post"])
    def assign(self, request, pk=None):
        t = self.get_object()
        uid = request.data.get("assignee")
        services.set_assignee(t, request.user, get_object_or_404(User, pk=uid) if uid else None)
        return Response({"task": self._ok(t)})

    @action(detail=False, methods=["post"], url_path="bulk-assign")
    def bulk_assign(self, request):
        uid = request.data.get("assignee")
        user = get_object_or_404(User, pk=uid) if uid else None
        tasks = Task.objects.filter(pk__in=request.data.get("ids") or []).select_related("project")
        for t in tasks:
            services.set_assignee(t, request.user, user)
        return Response({"updated": len(tasks)})

    @action(detail=False, methods=["post"])
    def add(self, request):
        d = request.data
        project = get_object_or_404(Project, pk=d.get("project"))
        phase = get_object_or_404(ProjectPhase, pk=d.get("phase"), project=project)
        after = get_object_or_404(Task, pk=d["after"], project=project) if d.get("after") else None
        then = get_object_or_404(Task, pk=d["then"], project=project) if d.get("then") else None
        name = (d.get("name") or "").strip()
        if not name:
            raise ValidationError({"name": "Укажите название задачи."})
        fn = get_object_or_404(Function, pk=d["function"]) if d.get("function") else None
        t = services.add_task(project, request.user, phase=phase, name=name,
                              duration=max(1, int(d.get("duration") or 5)), after=after, then=then,
                              code=d.get("code", ""), function=fn)
        return Response(TaskSerializer(t).data, status=201)

    @action(detail=True, methods=["post"])
    def remove(self, request, pk=None):
        t = self.get_object()
        services.delete_task(t, request.user, request.data.get("reason", ""))
        return Response({"task": self._ok(t)})

    @action(detail=True, methods=["post"])
    def restore(self, request, pk=None):
        t = self.get_object()
        services.restore_task(t, request.user)
        return Response({"task": self._ok(t)})


class TaskLinkViewSet(mixins.CreateModelMixin, mixins.UpdateModelMixin, mixins.DestroyModelMixin,
                      viewsets.GenericViewSet):
    queryset = TaskLink.objects.select_related("pred__project")
    serializer_class = TaskLinkSerializer

    def _check(self, project):
        if not perm.can_work(self.request.user, project):
            raise PermissionDenied("Недостаточно прав.")

    @transaction.atomic
    def perform_create(self, ser):
        self._check(ser.validated_data["pred"].project)
        link = ser.save()  # связь с циклом откатывается вместе с ошибкой
        services.check_links(link.pred.project)

    @transaction.atomic
    def perform_update(self, ser):
        self._check(ser.instance.pred.project)
        link = ser.save()
        services.check_links(link.pred.project)

    def perform_destroy(self, link):
        self._check(link.pred.project)
        link.delete()


# --- Личные страницы и дашборд ------------------------------------------------------------


class ChecklistItemViewSet(mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    """Пункты чек-листа: список/создание — /tasks/{id}/checklist/, правка/удаление — здесь."""

    queryset = ChecklistItem.objects.select_related("task__project", "done_by__profile")
    serializer_class = ChecklistItemSerializer

    def _check(self, item):
        if not perm.can_work_task(self.request.user, item.task):
            raise PermissionDenied("Чек-лист правят участники проекта и исполнитель задачи.")

    def perform_update(self, ser):
        self._check(ser.instance)
        extra = {}
        if "done" in ser.validated_data and ser.validated_data["done"] != ser.instance.done:
            on = ser.validated_data["done"]
            extra = {"done_by": self.request.user if on else None, "done_at": timezone.now() if on else None}
        ser.save(**extra)

    def perform_destroy(self, item):
        self._check(item)
        item.delete()
