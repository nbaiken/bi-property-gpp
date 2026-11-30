from django.contrib.auth import get_user_model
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
    ProjectType,
    Task,
    TaskLink,
    Template,
    TemplateLink,
    TemplatePhase,
    TemplateTask,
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

    class Meta:
        model = User
        fields = ["id", "name", "email", "role", "function", "function_id"]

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
        fields = ["id", "project_type", "block", "label", "kind", "required", "order"]


class ProjectTypeSerializer(serializers.ModelSerializer):
    passport_fields = PassportFieldSerializer(many=True, read_only=True)

    class Meta:
        model = ProjectType
        fields = ["id", "name", "description", "key_milestone", "passport_fields"]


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
        fields = ["id", "project_type", "project_type_name", "name", "is_draft", "is_active",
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

    class Meta:
        model = Task
        fields = [
            "id", "project", "project_name", "phase", "phase_name", "phase_group", "code", "name", "order", "duration",
            "function", "function_name", "milestone", "milestone_code", "milestone_name",
            "assignee", "assignee_name", "assignee_note",
            "base_start", "base_finish", "forecast_start", "forecast_finish", "actual_start", "actual_finish",
            "in_progress", "is_custom", "is_deleted", "done", "state", "overdue_days", "delay_days", "preds",
            "comments_count", "files_count",
        ]
        read_only_fields = [f for f in fields if f != "name"]  # статус — через start/stop/complete

    def get_assignee_name(self, t):
        return user_name(t.assignee)

    def get_phase_group(self, t):
        return t.phase.group or t.phase.name


class PhaseSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProjectPhase
        fields = ["id", "name", "group", "color", "order"]


class ProjectWriteSerializer(serializers.ModelSerializer):
    """Поля карточки, которые правятся напрямую (не даты задач)."""

    class Meta:
        model = Project
        fields = ["name", "city", "owner", "managers", "gpp_deadline", "area_m2",
                  "volume_bn", "passport", "action_plan"]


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


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = ["id", "project", "task", "text", "is_read", "created_at"]
