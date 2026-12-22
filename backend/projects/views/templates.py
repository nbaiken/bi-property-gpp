"""Шаблоны ГПР: CRUD, экспорт/импорт Excel, расчёт (preview), копирование, связи."""
from datetime import date

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Prefetch
from django.shortcuts import get_object_or_404
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .. import excel, services
from ..models import (
    City,
    Template,
    TemplateLink,
    TemplatePhase,
    TemplateTask,
)
from ..serializers import (
    TemplateLinkSerializer,
    TemplateListSerializer,
    TemplatePhaseSerializer,
    TemplateSerializer,
    TemplateTaskSerializer,
)

User = get_user_model()


from .common import _Catalog, _date, _xlsx_response


def _template_qs():
    return Template.objects.select_related("project_type").prefetch_related(
        Prefetch("phases__tasks", queryset=TemplateTask.objects.prefetch_related("pred_links"))
    )


class TemplateViewSet(_Catalog):
    def get_permissions(self):
        if self.action in ("preview", "team"):  # нужно мастеру проекта, не только админу
            return [IsAuthenticated()]
        return super().get_permissions()

    @action(detail=False, methods=["get"])
    def export(self, request):
        """Все шаблоны одним Excel для правки (обратно — import)."""
        return _xlsx_response(excel.templates_workbook(), "Шаблоны ГПР.xlsx")

    @action(detail=False, methods=["post"], url_path="import", parser_classes=[MultiPartParser])
    def import_xlsx(self, request):
        """Загрузка «Шаблоны ГПР.xlsx»; dry_run=1 — только проверить и показать изменения."""
        f = request.FILES.get("file")
        if not f:
            raise ValidationError({"file": "Файл не передан."})
        dry = request.query_params.get("dry_run") == "1"
        res = excel.import_templates(f, dry_run=dry)
        if not dry and not res["errors"]:
            services.log(None, request.user, "Шаблоны загружены из Excel",
                         ", ".join(f"{t['template']}: +{t['added']} ~{t['updated']} −{t['deleted']}" for t in res["templates"]))
        return Response(res, status=400 if res["errors"] else 200)

    def get_queryset(self):
        qs = _template_qs()
        if t := self.request.query_params.get("project_type"):
            qs = qs.filter(project_type_id=t)
        return qs

    def get_serializer_class(self):
        return TemplateListSerializer if self.action == "list" else TemplateSerializer

    @action(detail=True, methods=["post"])
    def preview(self, request, pk=None):
        """Расчёт графика от даты старта без сохранения (мастер проекта)."""
        start = _date(request.data.get("start_date"), "start_date")
        if not start:
            raise ValidationError({"start_date": "Укажите дату старта."})
        tpl = self.get_object()
        tasks, dates = services.template_preview(tpl, start)
        crit = services.template_critical(tasks, dates)
        return Response([
            {"template_task": t.id, "phase": t.phase.name, "code": t.code, "name": t.name,
             "duration": t.duration, "milestone": t.milestone and t.milestone.code,
             "start": dates[t.id][0], "finish": dates[t.id][1], "critical": t.id in crit}
            for t in tasks
        ])

    @action(detail=True, methods=["post"])
    def team(self, request, pk=None):
        """Предложение команды проекта по ролям шаблона (мастер)."""
        city = get_object_or_404(City.objects.select_related("directorate"), pk=request.data.get("city"))
        owner = User.objects.filter(pk=request.data.get("owner")).first()
        return Response(services.suggest_team(self.get_object(), city, owner))

    @action(detail=True, methods=["post"])
    def duplicate(self, request, pk=None):
        src = self.get_object()
        copy = Template.objects.create(project_type=src.project_type, name=f"{src.name} (копия)", version=src.version)
        tmap = {}
        for ph in src.phases.all():
            nph = TemplatePhase.objects.create(template=copy, name=ph.name, group=ph.group,
                                               color=ph.color, order=ph.order)
            for t in ph.tasks.all():
                tmap[t.id] = TemplateTask.objects.create(
                    phase=nph, code=t.code, name=t.name, duration=t.duration,
                    function=t.function, milestone=t.milestone, order=t.order)
        TemplateLink.objects.bulk_create([
            TemplateLink(pred=tmap[l.pred_id], succ=tmap[l.succ_id], type=l.type, lag=l.lag)
            for l in TemplateLink.objects.filter(succ__phase__template=src)
        ])
        return Response(TemplateSerializer(_template_qs().get(pk=copy.pk)).data, status=201)


class _Reorder:
    """POST {ids: [...]} — новый порядок элементов."""

    @action(detail=False, methods=["post"])
    def reorder(self, request):
        ids = request.data.get("ids") or []
        for i, pk in enumerate(ids):
            self.get_queryset().filter(pk=pk).update(order=i)
        return Response(status=204)


class TemplatePhaseViewSet(_Reorder, _Catalog):
    queryset = TemplatePhase.objects.all()
    serializer_class = TemplatePhaseSerializer


class TemplateTaskViewSet(_Reorder, _Catalog):
    queryset = TemplateTask.objects.all()
    serializer_class = TemplateTaskSerializer


class TemplateLinkViewSet(_Catalog):
    queryset = TemplateLink.objects.all()
    serializer_class = TemplateLinkSerializer

    @transaction.atomic
    def perform_create(self, ser):
        link = ser.save()  # связь с циклом откатывается вместе с ошибкой
        services.template_preview(link.pred.phase.template, date.today(), services.WorkCalendar())

    @transaction.atomic
    def perform_update(self, ser):
        link = ser.save()
        services.template_preview(link.pred.phase.template, date.today(), services.WorkCalendar())


# --- Проекты ---------------------------------------------------------------------------
