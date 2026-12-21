"""API домена, разложенный по областям. urls.py берёт всё отсюда."""
from .admin import AccessRoleViewSet, AuditViewSet  # noqa: F401
from .catalogs import (  # noqa: F401
    CalendarDayViewSet,
    CityViewSet,
    DirectorateViewSet,
    FunctionViewSet,
    MilestoneViewSet,
    PassportFieldViewSet,
    PeopleViewSet,
    ProjectTypeViewSet,
    workdays,
)
from .projects import (  # noqa: F401
    AttachmentViewSet,
    ProjectPhotoViewSet,
    ProjectViewSet,
    _project_detail,
    task_annotations,
)
from .tasks import ChecklistItemViewSet, TaskLinkViewSet, TaskViewSet  # noqa: F401
from .templates import (  # noqa: F401
    TemplateLinkViewSet,
    TemplatePhaseViewSet,
    TemplateTaskViewSet,
    TemplateViewSet,
)
from .tiers import EscalationViewSet, TierMemberViewSet  # noqa: F401
from .workspace import (  # noqa: F401
    NotificationViewSet,
    PersonalTaskViewSet,
    dashboard,
    my_tasks,
    person_tasks,
    project_phase_tasks,
    workspace,
)
