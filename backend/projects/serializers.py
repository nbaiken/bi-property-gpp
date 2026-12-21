from django.contrib.auth import get_user_model
from django.db import transaction
from rest_framework import serializers

from .models import (
    Attachment,
    BaselineVersion,
    CalendarDay,
    ChangeLog,
    City,
    Comment,
    Directorate,
    Function,
    Milestone,
    Notification,
    PassportField,
    Project,
    ProjectPhase,
    ProjectPhoto,
    ProjectType,
    Task,
    TaskLink,
    Template,
    TemplateLink,
    TemplatePhase,
    TemplateTask,
    PersonalTask,
    Escalation,
    ChecklistItem,
    TierMember,
    AccessRole,
    fio,
)

User = get_user_model()


def user_name(u):
    return fio(u)


class PersonSerializer(serializers.ModelSerializer):
    """Короткая карточка пользователя для выбора исполнителя."""

    name = serializers.SerializerMethodField()
    role = serializers.CharField(source="profile.role", default=None)
    function = serializers.CharField(source="profile.function.name", default=None)
    function_id = serializers.IntegerField(source="profile.function_id", default=None)
    can_own = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "name", "email", "role", "function", "function_id", "can_own"]

    def get_can_own(self, u):
        from .permissions import can_create
        return can_create(u)

    def get_name(self, u):
        return user_name(u)


# --- Справочники ---------------------------------------------------------------


class FunctionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Function
        fields = ["id", "name", "order"]


class DirectorateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Directorate
        fields = ["id", "name"]


class CitySerializer(serializers.ModelSerializer):
    directorate_name = serializers.CharField(source="directorate.name", read_only=True)

    class Meta:
        model = City
        fields = ["id", "name", "directorate", "directorate_name"]


class MilestoneSerializer(serializers.ModelSerializer):
    class Meta:
        model = Milestone
        fields = ["id", "code", "name", "order"]


class PassportFieldSerializer(serializers.ModelSerializer):
    class Meta:
        model = PassportField
        fields = ["id", "block", "label", "kind", "required", "order", "project_types"]
        read_only_fields = ["project_types"]


class ProjectTypeSerializer(serializers.ModelSerializer):
    passport_fields = serializers.PrimaryKeyRelatedField(
        many=True, required=False, queryset=PassportField.objects.all())
    template_count = serializers.IntegerField(read_only=True, default=0)
    ready_templates = serializers.IntegerField(read_only=True, default=0)
    project_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = ProjectType
        fields = ["id", "name", "description", "key_milestone", "passport_fields",
                  "template_count", "ready_templates", "project_count"]

    def create(self, data):
        fields = data.pop("passport_fields", None)
        t = ProjectType.objects.create(**data)
        if fields is None:
            # новый тип получает поля, которые есть у всех существующих типов
            others = ProjectType.objects.exclude(id=t.id)
            qs = PassportField.objects.all()
            for o in others:
                qs = qs.filter(project_types=o)
            fields = list(qs)
        t.passport_fields.set(fields)
        return t


class CalendarDaySerializer(serializers.ModelSerializer):
    class Meta:
        model = CalendarDay
        fields = ["id", "date", "is_working", "note"]


# --- Шаблоны -------------------------------------------------------------------


class TemplateLinkSerializer(serializers.ModelSerializer):
    class Meta:
        model = TemplateLink
        fields = ["id", "pred", "succ", "type", "lag"]

    def validate(self, attrs):
        pred, succ = attrs.get("pred"), attrs.get("succ")
        if pred and succ:
            if pred == succ:
                raise serializers.ValidationError("Задача не может зависеть от себя.")
            if pred.phase.template_id != succ.phase.template_id:
                raise serializers.ValidationError("Задачи из разных шаблонов.")
        return attrs


class TemplateTaskSerializer(serializers.ModelSerializer):
    preds = TemplateLinkSerializer(source="pred_links", many=True, read_only=True)

    class Meta:
        model = TemplateTask
        fields = ["id", "phase", "code", "name", "duration", "function", "milestone", "order", "preds"]


class TemplatePhaseSerializer(serializers.ModelSerializer):
    tasks = TemplateTaskSerializer(many=True, read_only=True)

    class Meta:
        model = TemplatePhase
        fields = ["id", "template", "name", "group", "color", "order", "tasks"]


class TemplateSerializer(serializers.ModelSerializer):
    phases = TemplatePhaseSerializer(many=True, read_only=True)
    project_type_name = serializers.CharField(source="project_type.name", read_only=True)
    task_count = serializers.SerializerMethodField()

    class Meta:
        model = Template
        fields = ["id", "project_type", "project_type_name", "name", "version", "is_draft", "is_active",
                  "updated_at", "task_count", "phases"]

    def get_task_count(self, t):
        return sum(len(ph.tasks.all()) for ph in t.phases.all())


class TemplateListSerializer(TemplateSerializer):
    class Meta(TemplateSerializer.Meta):
        fields = [f for f in TemplateSerializer.Meta.fields if f != "phases"]


# --- Проекты -------------------------------------------------------------------


class TaskLinkSerializer(serializers.ModelSerializer):
    class Meta:
        model = TaskLink
        fields = ["id", "pred", "succ", "type", "lag"]

    def validate(self, attrs):
        pred, succ = attrs.get("pred"), attrs.get("succ")
        if pred and succ and (pred == succ or pred.project_id != succ.project_id):
            raise serializers.ValidationError("Некорректная связь.")
        return attrs


class TaskSerializer(serializers.ModelSerializer):
    assignee_name = serializers.SerializerMethodField()
    function_name = serializers.CharField(source="function.name", default=None, read_only=True)
    milestone_code = serializers.CharField(source="milestone.code", default=None, read_only=True)
    milestone_name = serializers.CharField(source="milestone.name", default=None, read_only=True)
    done = serializers.BooleanField(read_only=True)
    state = serializers.CharField(read_only=True)
    overdue_days = serializers.IntegerField(read_only=True)
    delay_days = serializers.IntegerField(read_only=True)
    preds = TaskLinkSerializer(source="pred_links", many=True, read_only=True)
    project_name = serializers.CharField(source="project.name", read_only=True)
    phase_name = serializers.CharField(source="phase.name", read_only=True)
    phase_group = serializers.SerializerMethodField()
    # считаются аннотацией в карточке проекта и «Моих задачах»; в остальных ответах — 0
    comments_count = serializers.IntegerField(source="n_comments", default=0, read_only=True)
    files_count = serializers.IntegerField(source="n_files", default=0, read_only=True)
    escalation_level = serializers.IntegerField(source="esc_level", default=None, read_only=True)
    # аннотации task_annotations(); где их нет — нули/пусто
    checklist_total = serializers.IntegerField(source="n_check", default=0, read_only=True)
    checklist_done = serializers.IntegerField(source="n_check_done", default=0, read_only=True)
    last_comment = serializers.CharField(source="lc_text", default=None, read_only=True)
    last_comment_at = serializers.DateTimeField(source="lc_at", default=None, read_only=True)
    last_comment_author = serializers.CharField(source="lc_author", default=None, read_only=True)
    base_duration = serializers.SerializerMethodField()
    actual_duration = serializers.SerializerMethodField()

    class Meta:
        model = Task
        fields = [
            "id", "project", "project_name", "phase", "phase_name", "phase_group", "code", "name", "order", "duration",
            "function", "function_name", "milestone", "milestone_code", "milestone_name",
            "assignee", "assignee_name", "assignee_note",
            "base_start", "base_finish", "forecast_start", "forecast_finish", "actual_start", "actual_finish",
            "in_progress", "is_custom", "is_deleted", "done", "state", "overdue_days", "delay_days", "preds",
            "comments_count", "files_count", "escalation_level", "completed_by", "completed_at",
            "checklist_total", "checklist_done", "last_comment", "last_comment_at", "last_comment_author",
            "base_duration", "actual_duration",
        ]
        read_only_fields = [f for f in fields if f != "name"]  # статус — через start/stop/complete

    def get_assignee_name(self, t):
        return user_name(t.assignee)

    def get_phase_group(self, t):
        return t.phase.group or t.phase.name

    def _cal(self):
        from .scheduling import load_calendar
        return self.context.setdefault("_cal", load_calendar()) if isinstance(self.context, dict) else load_calendar()

    def get_base_duration(self, t):
        return self._cal().count(t.base_start, t.base_finish) if t.base_start and t.base_finish else None

    def get_actual_duration(self, t):
        return self._cal().count(t.actual_start, t.actual_finish) if t.actual_start and t.actual_finish else None


class PhaseSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProjectPhase
        fields = ["id", "name", "group", "color", "order"]


class ProjectWriteSerializer(serializers.ModelSerializer):
    """Поля карточки, которые правятся напрямую (не даты задач)."""

    class Meta:
        model = Project
        fields = ["name", "city", "owner", "managers", "gpp_deadline", "area_m2",
                  "volume_bn", "passport", "action_plan", "latitude", "longitude", "address"]

    def validate(self, data):
        lat = data.get("latitude", getattr(self.instance, "latitude", None))
        lng = data.get("longitude", getattr(self.instance, "longitude", None))
        if (lat is None) != (lng is None):
            raise serializers.ValidationError("Укажите обе координаты или уберите отметку целиком.")
        if lat is not None and not (-90 <= lat <= 90 and -180 <= lng <= 180):
            raise serializers.ValidationError("Координаты вне допустимого диапазона.")
        return data


class ProjectPhotoSerializer(serializers.ModelSerializer):
    uploaded_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ProjectPhoto
        fields = ["id", "caption", "taken_at", "order", "uploaded_by", "uploaded_by_name", "created_at"]
        read_only_fields = ["order", "uploaded_by", "created_at"]

    def get_uploaded_by_name(self, ph):
        return user_name(ph.uploaded_by)


class AttachmentSerializer(serializers.ModelSerializer):
    uploaded_by_name = serializers.SerializerMethodField()
    task_name = serializers.CharField(source="task.name", default=None, read_only=True)

    class Meta:
        model = Attachment
        fields = ["id", "task", "task_name", "name", "size", "uploaded_by_name", "created_at"]

    def get_uploaded_by_name(self, a):
        return user_name(a.uploaded_by)


class CommentSerializer(serializers.ModelSerializer):
    author_name = serializers.SerializerMethodField()
    task_name = serializers.CharField(source="task.name", default=None, read_only=True)

    class Meta:
        model = Comment
        fields = ["id", "task", "task_name", "text", "author_name", "created_at"]

    def get_author_name(self, c):
        return user_name(c.author)


class ChangeLogSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()
    task_name = serializers.CharField(source="task.name", default=None, read_only=True)
    project_name = serializers.CharField(source="project.name", default=None, read_only=True)

    class Meta:
        model = ChangeLog
        fields = ["id", "project", "project_name", "task", "task_name", "user_name",
                  "action", "details", "reason", "created_at"]

    def get_user_name(self, c):
        return user_name(c.user)


class BaselineSerializer(serializers.ModelSerializer):
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = BaselineVersion
        fields = ["id", "number", "reason", "created_by_name", "created_at"]

    def get_created_by_name(self, b):
        return user_name(b.created_by)


class ChecklistItemSerializer(serializers.ModelSerializer):
    done_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ChecklistItem
        fields = ["id", "task", "text", "done", "order", "done_by_name", "done_at"]
        read_only_fields = ["task", "done_by_name", "done_at"]

    def get_done_by_name(self, c):
        return user_name(c.done_by)


class AccessRoleSerializer(serializers.ModelSerializer):
    users_count = serializers.SerializerMethodField()

    class Meta:
        model = AccessRole
        fields = ["id", "code", "name", "permissions", "tier_level", "tier_by_directorate", "is_system", "order", "users_count", "function"]
        read_only_fields = ["code", "is_system", "users_count", "function"]

    def validate_name(self, v):
        # имя роли = имя должности в шаблонах и задачах, оно уникально
        clash = Function.objects.filter(name__iexact=v.strip())
        if self.instance and self.instance.function_id:
            clash = clash.exclude(pk=self.instance.function_id)
        if clash.exists():
            raise serializers.ValidationError("Роль с таким названием уже есть.")
        return v.strip()

    @transaction.atomic
    def create(self, data):
        import uuid
        fn = Function.objects.create(name=data["name"])
        return AccessRole.objects.create(code=f"role-{uuid.uuid4().hex[:8]}", function=fn, **data)

    @transaction.atomic
    def update(self, r, data):
        r = super().update(r, data)
        if r.function_id and "name" in data:
            Function.objects.filter(pk=r.function_id).update(name=r.name)
        return r

    def get_users_count(self, r):
        return User.objects.filter(profile__role=r.code, is_active=True).count()

    def validate_permissions(self, v):
        from .rbac import MINIMUM, OPTIONS
        for k, val in v.items():
            if k not in OPTIONS or val not in OPTIONS[k]:
                raise serializers.ValidationError(f"Неизвестное право или значение: {k}={val}")
        return {**MINIMUM, **v}

    def validate_tier_level(self, v):
        if v is not None and not 2 <= v <= 5:
            raise serializers.ValidationError("Тир от 2 до 5.")
        return v



class TierMemberSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()
    user_role = serializers.CharField(source="user.profile.role", default=None, read_only=True)
    user_role_name = serializers.SerializerMethodField()
    directorate_name = serializers.CharField(source="directorate.name", default=None, read_only=True)

    class Meta:
        model = TierMember
        fields = ["id", "level", "user", "user_name", "user_role", "user_role_name", "directorate", "directorate_name"]

    def get_user_role_name(self, m):
        from .permissions import role_def
        r = role_def(m.user)
        return r.name if r else None

    def validate_level(self, v):
        if not 2 <= v <= 5:
            raise serializers.ValidationError("Уровень от Tier 2 до Tier 5.")
        return v

    def validate(self, attrs):
        # unique_together не ловит дубль при пустом управлении (NULL в Postgres различны)
        level = attrs.get("level", getattr(self.instance, "level", None))
        user = attrs.get("user", getattr(self.instance, "user", None))
        d = attrs.get("directorate", getattr(self.instance, "directorate", None))
        qs = TierMember.objects.filter(level=level, user=user, directorate=d)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("Этот человек уже есть на этом тире с такой областью.")
        return attrs

    def get_user_name(self, m):
        return user_name(m.user)


class PersonalTaskSerializer(serializers.ModelSerializer):
    project_name = serializers.CharField(source="project.name", default=None, read_only=True)

    class Meta:
        model = PersonalTask
        fields = ["id", "title", "note", "due", "project", "project_name", "state", "done_at", "created_at"]
        read_only_fields = ["done_at", "created_at"]


class EscalationSerializer(serializers.ModelSerializer):
    task_name = serializers.CharField(source="task.name", read_only=True)
    task_code = serializers.CharField(source="task.code", read_only=True)
    project = serializers.IntegerField(source="task.project_id", read_only=True)
    project_name = serializers.CharField(source="task.project.name", read_only=True)
    directorate = serializers.CharField(source="task.project.city.directorate.name", read_only=True)
    directorate_id = serializers.IntegerField(source="task.project.city.directorate_id", read_only=True)
    assignee_name = serializers.SerializerMethodField()
    raised_by_name = serializers.SerializerMethodField()
    resolved_by_name = serializers.SerializerMethodField()
    forecast_finish = serializers.DateField(source="task.forecast_finish", read_only=True)
    overdue_days = serializers.IntegerField(source="task.overdue_days", read_only=True)
    milestone_code = serializers.CharField(source="task.milestone.code", default=None, read_only=True)
    can_act = serializers.SerializerMethodField()
    deciders = serializers.SerializerMethodField()
    stage = serializers.CharField(read_only=True)

    class Meta:
        model = Escalation
        fields = ["id", "task", "task_name", "task_code", "project", "project_name", "directorate", "directorate_id",
                  "assignee_name", "level", "question", "auto", "status", "decision", "raised_by_name",
                  "resolved_by_name", "created_at", "level_changed_at", "resolved_at", "forecast_finish",
                  "overdue_days", "milestone_code", "can_act", "deciders", "stage", "hold_until", "hold_reason"]

    def get_assignee_name(self, e):
        return user_name(e.task.assignee)

    def get_raised_by_name(self, e):
        return user_name(e.raised_by) if e.raised_by else ("система" if e.auto else None)

    def get_resolved_by_name(self, e):
        return user_name(e.resolved_by)

    def get_deciders(self, e):
        from .escalations import decider_names
        return decider_names(e, self.context.setdefault("_deciders", {}))

    def get_can_act(self, e):
        from .escalations import can_act
        return e.status == "open" and can_act(self.context["request"].user, e)


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = ["id", "project", "task", "text", "is_read", "created_at"]
