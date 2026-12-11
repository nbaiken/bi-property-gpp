import mimetypes
from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, Max, OuterRef, Prefetch, Q, Subquery, Value
from django.db.models.functions import Concat
from django.http import FileResponse, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action, api_view
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import IsAdminUser, IsAuthenticated
from rest_framework.response import Response

from . import permissions as perm
from . import escalations, excel, services, summary
from .models import (
    Attachment,
    CalendarDay,
    ChangeLog,
    City,
    Comment,
    Directorate,
    Function,
    Milestone,
    Notification,
    PassportField,
    PersonalTask,
    Escalation,
    ChecklistItem,
    TierMember,
    AccessRole,
    Project,
    ProjectPhase,
    ProjectType,
    Task,
    TaskLink,
    Template,
    TemplateLink,
    TemplatePhase,
    TemplateTask,
)
from .scheduling import load_calendar
from .serializers import (
    AttachmentSerializer,
    BaselineSerializer,
    CalendarDaySerializer,
    ChangeLogSerializer,
    CitySerializer,
    CommentSerializer,
    DirectorateSerializer,
    FunctionSerializer,
    MilestoneSerializer,
    NotificationSerializer,
    PassportFieldSerializer,
    PersonSerializer,
    PersonalTaskSerializer,
    EscalationSerializer,
    ChecklistItemSerializer,
    TierMemberSerializer,
    AccessRoleSerializer,
    PhaseSerializer,
    ProjectTypeSerializer,
    ProjectWriteSerializer,
    TaskLinkSerializer,
    TaskSerializer,
    TemplateLinkSerializer,
    TemplateListSerializer,
    TemplatePhaseSerializer,
    TemplateSerializer,
    TemplateTaskSerializer,
)

User = get_user_model()


def _date(v, field):
    if v in (None, ""):
        return None
    try:
        return date.fromisoformat(str(v)[:10])
    except ValueError:
        raise ValidationError({field: "Неверная дата."})


# --- Справочники (читать всем, менять админу) ------------------------------------


def _xlsx_response(wb, filename):
    from io import BytesIO
    from urllib.parse import quote

    buf = BytesIO()
    wb.save(buf)
    resp = HttpResponse(buf.getvalue(), content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    resp["Content-Disposition"] = f"attachment; filename*=UTF-8''{quote(filename)}"
    return resp


class _Catalog(viewsets.ModelViewSet):
    permission_classes = [perm.IsStaffOrReadOnly]


class FunctionViewSet(viewsets.ReadOnlyModelViewSet):
    """Должности = роли: создаются и переименовываются в конструкторе ролей."""
    queryset = Function.objects.all()
    serializer_class = FunctionSerializer


class DirectorateViewSet(_Catalog):
    queryset = Directorate.objects.all()
    serializer_class = DirectorateSerializer


class CityViewSet(_Catalog):
    queryset = City.objects.select_related("directorate")
    serializer_class = CitySerializer


class MilestoneViewSet(_Catalog):
    queryset = Milestone.objects.all()
    serializer_class = MilestoneSerializer


class ProjectTypeViewSet(_Catalog):
    queryset = ProjectType.objects.prefetch_related("passport_fields")
    serializer_class = ProjectTypeSerializer


class PassportFieldViewSet(_Catalog):
    queryset = PassportField.objects.all()
    serializer_class = PassportFieldSerializer


class CalendarDayViewSet(_Catalog):
    serializer_class = CalendarDaySerializer

    def get_queryset(self):
        qs = CalendarDay.objects.all()
        if y := self.request.query_params.get("year"):
            qs = qs.filter(date__year=y)
        return qs


class PeopleViewSet(viewsets.ReadOnlyModelViewSet):
    """Список людей для назначения исполнителей и владельцев."""

    serializer_class = PersonSerializer
    queryset = (User.objects.filter(is_active=True)
                .select_related("profile__function").order_by("last_name", "first_name", "profile__middle_name"))


# --- Шаблоны -----------------------------------------------------------------------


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


def task_annotations():
    """Счётчики, тир, чек-лист и последний комментарий для строк ГПР и канбана."""
    last = Comment.objects.filter(task=OuterRef("pk")).order_by("-created_at")
    return dict(
        n_comments=Count("comments", distinct=True), n_files=Count("attachments", distinct=True),
        esc_level=Max("escalations__level", filter=Q(escalations__status="open")),
        n_check=Count("checklist", distinct=True),
        n_check_done=Count("checklist", filter=Q(checklist__done=True), distinct=True),
        lc_text=Subquery(last.values("text")[:1]),
        lc_at=Subquery(last.values("created_at")[:1]),
        lc_author=Subquery(last.annotate(n=Concat("author__last_name", Value(" "), "author__first_name")).values("n")[:1]),
    )


def _project_detail(project, user):
    tasks = list(project.tasks.select_related("phase", "milestone", "assignee__profile", "function")
                 .prefetch_related("pred_links").annotate(**task_annotations())
                 .order_by("phase__order", "order", "id"))  # с GROUP BY Meta.ordering не применяется
    live = [t for t in tasks if not t.is_deleted]
    row = summary.project_row(project, live)
    return {
        **row,
        "city_id": project.city_id,
        "type_key_milestone": project.project_type.key_milestone_id,
        "managers": PersonSerializer(project.managers.all(), many=True).data,
        "passport": project.passport,
        "action_plan": project.action_plan,
        "imported": project.imported,
        "approved_at": project.approved_at,
        "template": project.template_id,
        "stage_manual": project.stage_manual,
        "passport_fields": PassportFieldSerializer(project.project_type.passport_fields.all(), many=True).data,
        "phases": PhaseSerializer(project.phases.all(), many=True).data,
        "tasks": TaskSerializer(tasks, many=True).data,
        "roadmap": summary.roadmap(project, live),
        "critical": services.critical_path(project, live),
        "can": perm.capabilities(user, project),
        "my_task_ids": [t.id for t in live if t.assignee_id == user.id],
    }


class ProjectViewSet(viewsets.ModelViewSet):
    queryset = Project.objects.all()
    serializer_class = ProjectWriteSerializer

    def get_queryset(self):
        qs = (Project.objects.select_related("project_type", "city__directorate", "owner__profile")
              .filter(perm.visible_projects_q(self.request.user)).distinct())
        if self.action == "list" and self.request.query_params.get("archived") != "1":
            qs = qs.exclude(status=Project.Status.ARCHIVED)
        return qs

    def list(self, request):
        return Response([summary.project_row(p, ts) for p, ts in summary.load_projects(self.get_queryset())])

    def retrieve(self, request, pk=None):
        return Response(_project_detail(self.get_object(), request.user))

    @action(detail=False, methods=["post"])
    def priority(self, request):
        """{order: [id…], priority: [id…]} — порядок проектов компании и ★ приоритетные."""
        if not perm.can_prioritize(request.user):
            raise PermissionDenied("Порядок проектов меняют администратор и директор по развитию.")
        order = [int(i) for i in request.data.get("order") or []]
        star = {int(i) for i in request.data.get("priority") or []}
        with transaction.atomic():
            ps = Project.objects.in_bulk(order)
            for i, pid in enumerate(order, 1):
                if p := ps.get(pid):
                    p.rank, p.is_priority = i, pid in star
            Project.objects.bulk_update(ps.values(), ["rank", "is_priority"])
        services.log(None, request.user, "Изменён порядок проектов", f"приоритетных: {len(star)}")
        return Response({"updated": len(ps)})

    def create(self, request):
        """Мастер: тип/шаблон, дата старта, правки плана → черновик (или сразу утвердить)."""
        if not perm.can_create(request.user):
            raise PermissionDenied("Создавать проекты могут сотрудники отдела развития.")
        d = request.data
        tpl = get_object_or_404(_template_qs(), pk=d.get("template"))
        start = _date(d.get("start_date"), "start_date")
        if not start or not d.get("name") or not d.get("city") or not d.get("owner"):
            raise ValidationError("Заполните название, город, владельца и дату старта.")
        owner = get_object_or_404(User, pk=d["owner"])
        overrides = {
            int(k): (_date(v[0], "overrides"), _date(v[1], "overrides"))
            for k, v in (d.get("overrides") or {}).items()
        }
        team = {int(k): int(v) for k, v in (d.get("team") or {}).items() if v}
        if User.objects.filter(pk__in=team.values(), is_active=True).count() != len(set(team.values())):
            raise ValidationError({"team": "Неизвестный исполнитель."})
        p = services.create_from_template(
            template=tpl, user=request.user, start_date=start, overrides=overrides, team=team,
            name=d["name"], city=get_object_or_404(City, pk=d["city"]), owner=owner,
            gpp_deadline=_date(d.get("gpp_deadline"), "gpp_deadline"),
            area_m2=d.get("area_m2") or None, volume_bn=d.get("volume_bn") or None,
        )
        managers = d.get("managers") or []
        if not managers and perm.role(request.user) == "dev_manager":
            managers = [request.user.id]
        p.managers.set(managers)
        if d.get("approve") and perm.can_manage(request.user, p):
            services.approve(p, request.user)
        return Response(_project_detail(p, request.user), status=201)

    def update(self, request, *args, **kwargs):
        p = self.get_object()
        if not perm.can_edit_project(request.user, p):
            raise PermissionDenied("Недостаточно прав.")
        data = request.data
        # срок ГПП и владелец — уровень manage
        if ("gpp_deadline" in data or "owner" in data) and not perm.can_manage(request.user, p):
            if p.status != Project.Status.DRAFT:
                raise PermissionDenied("Срок ГПП и владельца меняет владелец проекта или директор.")
        if "owner" in data and p.status != Project.Status.DRAFT and not perm.can_archive(request.user):
            raise PermissionDenied("Передать проект другому владельцу может директор по развитию.")
        ser = ProjectWriteSerializer(p, data=data, partial=True)
        ser.is_valid(raise_exception=True)
        old_owner = p.owner
        ser.save()
        services.log(p, request.user, "Карточка проекта изменена", ", ".join(data.keys()),
                     reason=data.get("reason", ""))
        if p.owner != old_owner:
            services.notify(p.owner, f"Вам передан проект «{p.name}»", p, actor=request.user)
        return Response(_project_detail(p, request.user))

    def destroy(self, request, pk=None):
        p = self.get_object()
        if not (p.status == Project.Status.DRAFT and perm.can_work(request.user, p)) and not request.user.is_superuser:
            raise PermissionDenied("Удалить можно только черновик. Остальные проекты — в архив.")
        p.delete()
        return Response(status=204)

    @action(detail=False, methods=["get"])
    def export(self, request):
        """Сроки всех видимых пользователю проектов в Excel."""
        qs = self.get_queryset().exclude(status=Project.Status.ARCHIVED)
        return _xlsx_response(excel.projects_workbook(qs), "Сроки проектов.xlsx")

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        p = self.get_object()
        services.approve(p, request.user)
        return Response(_project_detail(p, request.user))

    @action(detail=True, methods=["post"])
    def lifecycle(self, request, pk=None):
        p = self.get_object()
        services.set_status(p, request.user, request.data.get("action"), request.data.get("reason", ""))
        return Response(_project_detail(p, request.user))

    @action(detail=True, methods=["post"])
    def stage(self, request, pk=None):
        p = self.get_object()
        st = request.data.get("stage")
        if st not in Project.Stage.values:
            raise ValidationError("Неизвестная стадия.")
        services.set_stage(p, request.user, st)
        return Response(_project_detail(p, request.user))

    @action(detail=True, methods=["post"])
    def recalc(self, request, pk=None):
        p = self.get_object()
        if not perm.can_work(request.user, p):
            raise PermissionDenied("Недостаточно прав.")
        services.recalc_draft(p, request.user, _date(request.data.get("start_date"), "start_date"))
        return Response(_project_detail(p, request.user))

    @action(detail=True, methods=["get", "post"])
    def comments(self, request, pk=None):
        p = self.get_object()
        if request.method == "POST":
            text = (request.data.get("text") or "").strip()
            if not text:
                raise ValidationError({"text": "Пустой комментарий."})
            task = None
            if tid := request.data.get("task"):
                task = get_object_or_404(Task, pk=tid, project=p)
            if not (perm.can_work(request.user, p) or perm.tier(request.user, p) or (task and task.assignee_id == request.user.id)):
                raise PermissionDenied("Комментировать могут участники проекта.")
            Comment.objects.create(project=p, task=task, author=request.user, text=text)
            where = f"«{p.name}»" + (f", задача «{task.name}»" if task else "")
            for u in {p.owner, *(p.managers.all()), *([task.assignee] if task and task.assignee else [])}:
                services.notify(u, f"Комментарий в {where}: {text[:80]}", p, task, actor=request.user)
        qs = p.comments.select_related("author__profile", "task")
        if tid := request.query_params.get("task"):
            qs = qs.filter(task_id=tid)
        return Response(CommentSerializer(qs, many=True).data)

    @action(detail=True, methods=["get"])
    def history(self, request, pk=None):
        p = self.get_object()
        return Response({
            "changes": ChangeLogSerializer(p.changes.select_related("user__profile", "task")[:300], many=True).data,
            "baselines": BaselineSerializer(p.baselines.select_related("created_by"), many=True).data,
        })

    @action(detail=True, methods=["get", "post"], parser_classes=[MultiPartParser])
    def files(self, request, pk=None):
        p = self.get_object()
        tid = request.data.get("task") if request.method == "POST" else request.query_params.get("task")
        task = get_object_or_404(Task, pk=tid, project=p) if tid else None
        if request.method == "POST":
            allowed = perm.can_work_task(request.user, task) if task else perm.can_work(request.user, p)
            if not allowed:
                raise PermissionDenied("Загружать файлы могут участники проекта и исполнитель задачи.")
            f = request.FILES.get("file")
            if not f:
                raise ValidationError({"file": "Файл не передан."})
            Attachment.objects.create(project=p, task=task, file=f, name=f.name, size=f.size, uploaded_by=request.user)
            services.log(p, request.user, "Загружен файл", f.name, task=task)
        qs = p.attachments.select_related("uploaded_by__profile", "task")
        if task:
            qs = qs.filter(task=task)
        return Response(AttachmentSerializer(qs, many=True).data)

    @action(detail=True, methods=["get", "post"], parser_classes=[MultiPartParser])
    def photo(self, request, pk=None):
        p = self.get_object()
        if request.method == "POST":
            if not perm.can_work(request.user, p):
                raise PermissionDenied("Недостаточно прав.")
            f = request.FILES.get("file")
            if not f or not (f.content_type or "").startswith("image/"):
                raise ValidationError({"file": "Нужен файл изображения."})
            p.photo = f
            p.save(update_fields=["photo"])
            return Response(status=204)
        if not p.photo:
            return Response(status=404)
        return FileResponse(p.photo.open("rb"), content_type=mimetypes.guess_type(p.photo.name)[0] or "image/jpeg")


class AttachmentViewSet(mixins.DestroyModelMixin, viewsets.GenericViewSet):
    queryset = Attachment.objects.select_related("project")

    @action(detail=True, methods=["get"])
    def download(self, request, pk=None):
        # shortcut: файл идёт через бэкенд (проще права и MinIO внутри docker); для больших файлов — presigned URL
        a = self.get_object()
        return FileResponse(a.file.open("rb"), as_attachment=True, filename=a.name)

    def perform_destroy(self, a):
        if not (perm.can_manage(self.request.user, a.project) or a.uploaded_by_id == self.request.user.id):
            raise PermissionDenied("Удалить файл может автор или владелец проекта.")
        services.log(a.project, self.request.user, "Удалён файл", a.name)
        a.file.delete(save=False)
        a.delete()


# --- Задачи -------------------------------------------------------------------------------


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


class TierMemberViewSet(viewsets.ModelViewSet):
    """Админка «Тиры: доступ» — кто решает на каком уровне."""

    queryset = TierMember.objects.select_related("user__profile", "directorate").order_by("level", "user__last_name")
    serializer_class = TierMemberSerializer
    permission_classes = [perm.CanAdminUsers]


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


class AuditViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """Журнал действий для админа."""

    serializer_class = ChangeLogSerializer

    def get_queryset(self):
        if perm.perms(self.request.user)["audit"] != "read":
            raise PermissionDenied()
        return ChangeLog.objects.select_related("user", "task", "project")[:500]


@api_view(["GET"])
def workdays(request):
    """Подсказка для форм: финиш по старту и длительности в рабочих днях."""
    cal = load_calendar()
    start = _date(request.query_params.get("start"), "start")
    if not start:
        raise ValidationError({"start": "Укажите дату."})
    n = int(request.query_params.get("duration") or 1)
    return Response({"start": cal.next_working(start), "finish": cal.finish(start, n)})
