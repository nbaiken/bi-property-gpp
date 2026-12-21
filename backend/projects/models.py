"""Справочники, шаблоны и проекты.

Шаблон копируется в проект при создании: правка шаблона не меняет идущие
проекты. Даты задач: base_* — утверждённый план, forecast_* — прогноз,
actual_finish — факт.
"""
from django.conf import settings
from django.db import models
from django.db.models.signals import post_save
from django.dispatch import receiver
from django.utils import timezone

User = settings.AUTH_USER_MODEL


# --- Пользователи ---------------------------------------------------------


class Role(models.TextChoices):
    CEO = "ceo", "CEO"
    DEV_DIRECTOR = "dev_director", "Директор по развитию"
    REGION_DIRECTOR = "region_director", "Директор управления"
    REGION_DEV_DIRECTOR = "region_dev_director", "Директор по развитию управления"
    DEV_HEAD = "dev_head", "Руководитель отдела развития"
    DEV_MANAGER = "dev_manager", "Менеджер по развитию"
    EXECUTOR = "executor", "Исполнитель"


class AccessRole(models.Model):
    """Роль из конструктора ролей: права (rbac.CATALOG) и тир на доске тиров."""

    code = models.SlugField(max_length=40, unique=True)
    name = models.CharField("Название", max_length=120)
    permissions = models.JSONField(default=dict, blank=True)
    tier_level = models.PositiveSmallIntegerField(null=True, blank=True)
    tier_by_directorate = models.BooleanField(default=False, help_text="Тир только по своему управлению.")
    is_system = models.BooleanField(default=False)
    order = models.PositiveIntegerField(default=0)
    # роль = должность: её «функция» в шаблонах и задачах (по ней подбирается исполнитель)
    function = models.OneToOneField("Function", null=True, blank=True, on_delete=models.SET_NULL, related_name="access_role")

    class Meta:
        ordering = ["order", "name"]

    def __str__(self):
        return self.name


class Function(models.Model):
    """Функция-ответственный в задаче: Юрист, ГИП, Специалист ОКА…"""

    name = models.CharField("Название", max_length=120, unique=True)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order", "name"]

    def __str__(self):
        return self.name


class Directorate(models.Model):
    """Управление (Север, Юг…)."""

    name = models.CharField("Название", max_length=120, unique=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class City(models.Model):
    name = models.CharField("Город", max_length=120, unique=True)
    directorate = models.ForeignKey(
        Directorate, on_delete=models.PROTECT, related_name="cities"
    )

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class Profile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="profile")
    middle_name = models.CharField("Отчество", max_length=150, blank=True)
    role = models.CharField(max_length=40, default=Role.DEV_MANAGER)  # AccessRole.code
    function = models.ForeignKey(
        Function, null=True, blank=True, on_delete=models.SET_NULL
    )
    directorate = models.ForeignKey(
        Directorate, null=True, blank=True, on_delete=models.SET_NULL,
        help_text="Для директора управления — регион по умолчанию.",
    )


def fio(user) -> str | None:
    """ФИО: «Фамилия Имя Отчество», иначе email."""
    if user is None:
        return None
    p = getattr(user, "profile", None)
    parts = [user.last_name, user.first_name, p.middle_name if p else ""]
    return " ".join(x for x in parts if x) or user.email


# --- Справочники ------------------------------------------------------------


class Milestone(models.Model):
    """Ключевая веха (КТ1…КТ9)."""

    code = models.CharField(max_length=16, unique=True)
    name = models.CharField(max_length=160)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order"]

    def __str__(self):
        return f"{self.code} {self.name}"


class ProjectType(models.Model):
    """Тип проекта: ключевая веха для срока ГПП, набор полей паспорта и свои шаблоны."""

    name = models.CharField("Название", max_length=120, unique=True)
    description = models.CharField(max_length=255, blank=True)
    key_milestone = models.ForeignKey(
        Milestone, null=True, blank=True, on_delete=models.SET_NULL,
        help_text="Веха, с которой сравнивается срок ГПП.",
    )
    passport_fields = models.ManyToManyField(
        "PassportField", blank=True, related_name="project_types",
        help_text="Какие поля из общего списка есть в паспорте проектов этого типа.",
    )

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class PassportField(models.Model):
    """Поле паспорта из общего списка. Какие поля у какого типа — ProjectType.passport_fields."""

    class Kind(models.TextChoices):
        TEXT = "text", "Текст"
        NUMBER = "number", "Число"
        MONEY = "money", "Деньги, млрд ₸"
        AREA = "area", "Площадь, м²"
        DATE = "date", "Дата"

    block = models.CharField("Блок", max_length=80, default="Паспорт")
    label = models.CharField("Поле", max_length=120)
    kind = models.CharField(max_length=16, choices=Kind.choices, default=Kind.TEXT)
    required = models.BooleanField(default=False)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order", "id"]


class CalendarDay(models.Model):
    """Исключение из правила «пн–пт рабочие»: праздник или рабочая суббота."""

    date = models.DateField(unique=True)
    is_working = models.BooleanField(default=False)
    note = models.CharField(max_length=160, blank=True)

    class Meta:
        ordering = ["date"]


# --- Шаблоны ------------------------------------------------------------------


class LinkType(models.TextChoices):
    FS = "FS", "После окончания"
    SS = "SS", "Параллельно (от начала)"
    FF = "FF", "Окончание к окончанию"
    SF = "SF", "Начало к окончанию"


class Template(models.Model):
    project_type = models.ForeignKey(
        ProjectType, on_delete=models.CASCADE, related_name="templates"
    )
    name = models.CharField(max_length=160)
    # 1 — прежний расчёт (сдвиг на дельту), 2 — как в MS Project (пересчёт по связям вплотную)
    version = models.PositiveSmallIntegerField(default=2)  # новые шаблоны — сразу ver. 2
    is_draft = models.BooleanField(default=True)
    is_active = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["project_type__name", "name"]

    def __str__(self):
        return self.name


class TemplatePhase(models.Model):
    template = models.ForeignKey(Template, on_delete=models.CASCADE, related_name="phases")
    name = models.CharField(max_length=160)
    group = models.CharField("Группа на дорожной карте", max_length=80, blank=True)
    color = models.CharField(max_length=16, default="#4989E8")
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order", "id"]


class TemplateTask(models.Model):
    phase = models.ForeignKey(TemplatePhase, on_delete=models.CASCADE, related_name="tasks")
    code = models.CharField(max_length=32, blank=True)
    name = models.CharField(max_length=400)
    duration = models.PositiveIntegerField("Длительность, раб. дн.", default=5)
    function = models.ForeignKey(Function, null=True, blank=True, on_delete=models.SET_NULL)
    milestone = models.ForeignKey(Milestone, null=True, blank=True, on_delete=models.SET_NULL)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["phase__order", "order", "id"]


class TemplateLink(models.Model):
    pred = models.ForeignKey(TemplateTask, on_delete=models.CASCADE, related_name="succ_links")
    succ = models.ForeignKey(TemplateTask, on_delete=models.CASCADE, related_name="pred_links")
    type = models.CharField(max_length=2, choices=LinkType.choices, default=LinkType.FS)
    lag = models.IntegerField("Сдвиг, раб. дн. (минус — нахлёст)", default=0)

    class Meta:
        unique_together = [("pred", "succ")]


# --- Проекты ------------------------------------------------------------------


class Project(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Черновик"
        ACTIVE = "active", "В работе"
        PAUSED = "paused", "Приостановлен"
        DONE = "done", "Завершён"
        ARCHIVED = "archived", "Архив"

    class Stage(models.TextChoices):
        PROSPECT = "prospect", "Перспективный"
        CONSTRUCTION = "construction", "Строительство"

    name = models.CharField(max_length=200)
    project_type = models.ForeignKey(ProjectType, on_delete=models.PROTECT)
    template = models.ForeignKey(Template, null=True, blank=True, on_delete=models.SET_NULL)
    city = models.ForeignKey(City, on_delete=models.PROTECT)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.DRAFT)
    stage = models.CharField(max_length=16, choices=Stage.choices, default=Stage.PROSPECT)
    stage_manual = models.BooleanField(default=False, help_text="Стадия задана вручную.")
    owner = models.ForeignKey(User, on_delete=models.PROTECT, related_name="owned_projects")
    managers = models.ManyToManyField(User, blank=True, related_name="managed_projects")
    start_date = models.DateField()
    gpp_deadline = models.DateField("Срок ГПП", null=True, blank=True)
    area_m2 = models.DecimalField(max_digits=12, decimal_places=1, null=True, blank=True)
    volume_bn = models.DecimalField(
        "Потенциал, млрд ₸", max_digits=10, decimal_places=2, null=True, blank=True
    )
    passport = models.JSONField(default=dict, blank=True)
    action_plan = models.TextField(blank=True)
    # устаревшее одиночное фото: перенесено в ProjectPhoto (0016), поле оставлено ради отката
    photo = models.FileField(upload_to="photos/", null=True, blank=True)
    latitude = models.DecimalField("Широта", max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField("Долгота", max_digits=9, decimal_places=6, null=True, blank=True)
    address = models.CharField("Адрес", max_length=255, blank=True)
    approved_at = models.DateTimeField(null=True, blank=True)
    imported = models.BooleanField(default=False)
    created_by = models.ForeignKey(
        User, null=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    # приоритет компании: ★ и ручной порядок (админ и директор по развитию)
    is_priority = models.BooleanField("Приоритетный", default=False)
    rank = models.PositiveIntegerField(default=0)
    schedule_version = models.PositiveSmallIntegerField("Логика расчёта (версия шаблона)", default=1)

    class Meta:
        ordering = ["-is_priority", "rank", "name"]

    def __str__(self):
        return self.name


class ProjectPhase(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="phases")
    name = models.CharField(max_length=160)
    group = models.CharField(max_length=80, blank=True)
    color = models.CharField(max_length=16, default="#4989E8")
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order", "id"]


class Task(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="tasks")
    phase = models.ForeignKey(ProjectPhase, on_delete=models.CASCADE, related_name="tasks")
    code = models.CharField(max_length=32, blank=True)
    name = models.CharField(max_length=400)
    order = models.PositiveIntegerField(default=0)
    duration = models.PositiveIntegerField(default=5)
    function = models.ForeignKey(Function, null=True, blank=True, on_delete=models.SET_NULL)
    milestone = models.ForeignKey(Milestone, null=True, blank=True, on_delete=models.SET_NULL)
    assignee = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name="tasks"
    )
    assignee_note = models.CharField(max_length=160, blank=True)
    base_start = models.DateField(null=True, blank=True)
    base_finish = models.DateField(null=True, blank=True)
    forecast_start = models.DateField(null=True, blank=True)
    forecast_finish = models.DateField(null=True, blank=True)
    not_before = models.DateField("Начало не раньше (ver. 2)", null=True, blank=True)
    actual_start = models.DateField(null=True, blank=True)
    actual_finish = models.DateField(null=True, blank=True)
    in_progress = models.BooleanField(default=False)
    completed_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    completed_at = models.DateTimeField(null=True, blank=True)
    is_custom = models.BooleanField(default=False, help_text="Добавлена вне шаблона.")
    is_deleted = models.BooleanField(default=False)

    class Meta:
        ordering = ["phase__order", "order", "id"]

    def __str__(self):
        return f"{self.code} {self.name}".strip()

    @property
    def done(self):
        return self.actual_finish is not None

    @property
    def state(self):
        """done | in_progress | should_start (срок начала прошёл) | planned."""
        if self.actual_finish:
            return "done"
        if self.in_progress:
            return "in_progress"
        if self.forecast_start and self.forecast_start <= timezone.localdate():
            return "should_start"
        return "planned"

    @property
    def overdue_days(self):
        """На сколько дней просрочен прогноз окончания (0 — не просрочен)."""
        if self.actual_finish or not self.forecast_finish:
            return 0
        return max(0, (timezone.localdate() - self.forecast_finish).days)

    @property
    def delay_days(self):
        """Отставание прогноза (или факта) от плана, календарных дней."""
        end = self.actual_finish or self.forecast_finish
        if not end or not self.base_finish:
            return 0
        return (end - self.base_finish).days


class TaskLink(models.Model):
    pred = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="succ_links")
    succ = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="pred_links")
    type = models.CharField(max_length=2, choices=LinkType.choices, default=LinkType.FS)
    lag = models.IntegerField(default=0)

    class Meta:
        unique_together = [("pred", "succ")]


class BaselineVersion(models.Model):
    """Снимок плана при утверждении и каждом пересмотре."""

    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="baselines")
    number = models.PositiveIntegerField()
    reason = models.TextField(blank=True)
    snapshot = models.JSONField(default=dict)
    created_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-number"]


class Comment(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="comments")
    task = models.ForeignKey(
        Task, null=True, blank=True, on_delete=models.CASCADE, related_name="comments"
    )
    author = models.ForeignKey(User, null=True, on_delete=models.SET_NULL)
    text = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class Attachment(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="attachments")
    task = models.ForeignKey(
        Task, null=True, blank=True, on_delete=models.SET_NULL, related_name="attachments"
    )
    file = models.FileField(upload_to="attachments/%Y/%m/")
    name = models.CharField(max_length=255)
    size = models.PositiveBigIntegerField(default=0)
    uploaded_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class ProjectPhoto(models.Model):
    """Фото площадки. Обложка — первое по order."""

    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="photos")
    file = models.FileField(upload_to="photos/%Y/%m/")
    caption = models.CharField(max_length=255, blank=True)
    taken_at = models.DateField(null=True, blank=True)
    order = models.IntegerField(default=0)
    uploaded_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["order", "id"]


class ChangeLog(models.Model):
    project = models.ForeignKey(
        Project, null=True, blank=True, on_delete=models.CASCADE, related_name="changes"
    )
    task = models.ForeignKey(Task, null=True, blank=True, on_delete=models.SET_NULL)
    user = models.ForeignKey(User, null=True, on_delete=models.SET_NULL)
    action = models.CharField(max_length=60)
    details = models.TextField(blank=True)
    reason = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class Notification(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="notifications")
    project = models.ForeignKey(Project, null=True, blank=True, on_delete=models.CASCADE)
    task = models.ForeignKey(Task, null=True, blank=True, on_delete=models.SET_NULL)
    text = models.TextField()
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class ChecklistItem(models.Model):
    """Пункт чек-листа задачи ГПР."""

    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="checklist")
    text = models.CharField(max_length=400)
    done = models.BooleanField(default=False)
    order = models.PositiveIntegerField(default=0)
    done_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    done_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["order", "id"]


class PersonalTask(models.Model):
    """Личная задача вне ГПР — видит только автор."""

    class State(models.TextChoices):
        TODO = "todo", "Запланирована"
        DOING = "doing", "В работе"
        DONE = "done", "Выполнена"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="personal_tasks")
    title = models.CharField(max_length=400)
    note = models.TextField(blank=True)
    due = models.DateField(null=True, blank=True)
    project = models.ForeignKey(Project, null=True, blank=True, on_delete=models.SET_NULL)
    state = models.CharField(max_length=8, choices=State.choices, default=State.TODO)
    done_at = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["due", "id"]


class TierMember(models.Model):
    """Доступ к доске тиров: человек решает вопросы на уровне level.

    directorate пусто — по всем управлениям. Tier 2 по своим проектам у
    владельца проекта есть всегда, без записи здесь.
    """

    level = models.PositiveSmallIntegerField()
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="tier_memberships")
    directorate = models.ForeignKey(Directorate, null=True, blank=True, on_delete=models.CASCADE)

    class Meta:
        ordering = ["level", "id"]
        unique_together = [("level", "user", "directorate")]


# стартовые назначения по должностям (до появления админки права считались так)
ROLE_TIERS = {"ceo": (5, False), "dev_director": (4, False), "region_director": (4, True), "region_dev_director": (3, True)}


def tier_members_from_roles(user_model, member_model):
    """Назначить на тиры по должностям тех, у кого назначений ещё нет."""
    for u in user_model.objects.filter(profile__role__in=ROLE_TIERS, tier_memberships__isnull=True).select_related("profile"):
        level, by_dir = ROLE_TIERS[u.profile.role]
        member_model.objects.get_or_create(level=level, user=u, directorate_id=u.profile.directorate_id if by_dir else None)


class Escalation(models.Model):
    """Вопрос по задаче ГПР, вынесенный на уровень выше (доска тиров).

    Tier 2 — руководитель отдела развития (владелец проекта), 3 — директор по
    развитию управления, 4 — директор управления и директор по развитию, 5 — CEO.
    """

    class Status(models.TextChoices):
        OPEN = "open", "Открыт"
        RESOLVED = "resolved", "Решён"

    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="escalations")
    level = models.PositiveSmallIntegerField(default=2)
    question = models.TextField()
    auto = models.BooleanField(default=False, help_text="Создана автоматически по просрочке.")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN)
    decision = models.TextField(blank=True)
    raised_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    resolved_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    level_changed_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    hold_until = models.DateField("На стопе до", null=True, blank=True)
    hold_reason = models.TextField(blank=True)

    class Meta:
        ordering = ["-level", "created_at"]

    @property
    def stage(self):
        """work | hold | done — колонка на доске тиров (истёкший стоп — снова в работе)."""
        if self.status == self.Status.RESOLVED:
            return "done"
        if self.hold_until and self.hold_until >= timezone.localdate():
            return "hold"
        return "work"


@receiver(post_save, sender=settings.AUTH_USER_MODEL)
def ensure_profile(sender, instance, created, **kwargs):
    if created:
        Profile.objects.get_or_create(user=instance)
