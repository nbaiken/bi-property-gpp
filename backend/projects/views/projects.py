"""Проекты: карточка (_project_detail), жизненный цикл, комментарии, история, файлы."""
import mimetypes

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, Max, OuterRef, Q, Subquery, Value
from django.db.models.functions import Concat
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response

from .. import excel, services, summary
from .. import permissions as perm
from ..models import (
    Attachment,
    City,
    Comment,
    Project,
    ProjectPhoto,
    Task,
)
from ..serializers import (
    AttachmentSerializer,
    BaselineSerializer,
    ChangeLogSerializer,
    CommentSerializer,
    PassportFieldSerializer,
    PersonSerializer,
    PhaseSerializer,
    ProjectPhotoSerializer,
    ProjectWriteSerializer,
    TaskSerializer,
)

User = get_user_model()


from .common import _date, _xlsx_response
from .templates import _template_qs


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
        "latitude": project.latitude,
        "longitude": project.longitude,
        "address": project.address,
        "photos": ProjectPhotoSerializer(project.photos.select_related("uploaded_by__profile"), many=True).data,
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
    def photos(self, request, pk=None):
        """Галерея: список и загрузка (несколько файлов за раз в поле file)."""
        p = self.get_object()
        if request.method == "POST":
            if not perm.can_work(request.user, p):
                raise PermissionDenied("Загружать фото могут участники проекта.")
            files = request.FILES.getlist("file")
            if not files:
                raise ValidationError({"file": "Файл не передан."})
            for f in files:
                if not (f.content_type or "").startswith("image/"):
                    raise ValidationError({"file": f"«{f.name}» — не изображение."})
                if f.size > PHOTO_MAX_MB * 1024 * 1024:
                    raise ValidationError({"file": f"«{f.name}» больше {PHOTO_MAX_MB} МБ."})
            last = p.photos.aggregate(m=Max("order"))["m"]
            start = 0 if last is None else last + 1
            for i, f in enumerate(files):
                ProjectPhoto.objects.create(project=p, file=f, order=start + i, uploaded_by=request.user)
            services.log(p, request.user, "Загружены фото", ", ".join(f.name for f in files))
        return Response(ProjectPhotoSerializer(p.photos.select_related("uploaded_by__profile"), many=True).data)

    @action(detail=True, methods=["get"])
    def photo(self, request, pk=None):
        """Обложка проекта (первое фото галереи)."""
        cover = self.get_object().photos.first()
        if not cover:
            return Response(status=404)
        return _image_response(cover)


PHOTO_MAX_MB = 20


def _image_response(ph):
    return FileResponse(ph.file.open("rb"), content_type=mimetypes.guess_type(ph.file.name)[0] or "image/jpeg")


class ProjectPhotoViewSet(mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    """Одно фото галереи: файл, подпись и дата, обложка, удаление."""
    queryset = ProjectPhoto.objects.select_related("project", "uploaded_by__profile")
    serializer_class = ProjectPhotoSerializer
    http_method_names = ["get", "patch", "post", "delete"]

    def get_queryset(self):
        # видимость — как у проектов: фото чужого проекта не отдаём
        return self.queryset.filter(project__in=Project.objects.filter(perm.visible_projects_q(self.request.user)))

    @action(detail=True, methods=["get"])
    def file(self, request, pk=None):
        return _image_response(self.get_object())

    def perform_update(self, ser):
        ph = ser.instance
        if not perm.can_work(self.request.user, ph.project):
            raise PermissionDenied("Менять подписи могут участники проекта.")
        ser.save()

    @action(detail=True, methods=["post"])
    def cover(self, request, pk=None):
        ph = self.get_object()
        if not perm.can_work(request.user, ph.project):
            raise PermissionDenied("Выбрать обложку могут участники проекта.")
        first = ph.project.photos.first()
        if first and first.pk != ph.pk:
            ph.order = first.order - 1
            ph.save(update_fields=["order"])
            services.log(ph.project, request.user, "Выбрана обложка проекта")
        return Response(ProjectPhotoSerializer(ph.project.photos.select_related("uploaded_by__profile"), many=True).data)

    def perform_destroy(self, ph):
        if not (perm.can_manage(self.request.user, ph.project) or ph.uploaded_by_id == self.request.user.id):
            raise PermissionDenied("Удалить фото может автор или владелец проекта.")
        services.log(ph.project, self.request.user, "Удалено фото", ph.caption)
        if not Project.objects.filter(photo=ph.file.name).exists():  # файл старого поля photo нужен для отката
            ph.file.delete(save=False)
        ph.delete()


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
