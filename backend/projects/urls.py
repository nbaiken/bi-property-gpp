from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register(r"functions", views.FunctionViewSet)
router.register(r"directorates", views.DirectorateViewSet)
router.register(r"cities", views.CityViewSet)
router.register(r"milestones", views.MilestoneViewSet)
router.register(r"project-types", views.ProjectTypeViewSet)
router.register(r"passport-fields", views.PassportFieldViewSet)
router.register(r"calendar", views.CalendarDayViewSet, basename="calendar")
router.register(r"people", views.PeopleViewSet)
router.register(r"templates", views.TemplateViewSet, basename="template")
router.register(r"template-phases", views.TemplatePhaseViewSet)
router.register(r"template-tasks", views.TemplateTaskViewSet)
router.register(r"template-links", views.TemplateLinkViewSet)
router.register(r"projects", views.ProjectViewSet)
router.register(r"tasks", views.TaskViewSet)
router.register(r"task-links", views.TaskLinkViewSet)
router.register(r"attachments", views.AttachmentViewSet)
router.register(r"project-photos", views.ProjectPhotoViewSet)
router.register(r"roles", views.AccessRoleViewSet)
router.register(r"tier-members", views.TierMemberViewSet)
router.register(r"checklist-items", views.ChecklistItemViewSet)
router.register(r"personal-tasks", views.PersonalTaskViewSet, basename="personal-task")
router.register(r"escalations", views.EscalationViewSet, basename="escalation")
router.register(r"notifications", views.NotificationViewSet, basename="notification")
router.register(r"audit", views.AuditViewSet, basename="audit")

urlpatterns = [
    path("my-tasks/", views.my_tasks),
    path("workspace/", views.workspace),
    path("dashboard/", views.dashboard),
    path("dashboard/projects/<int:pk>/tasks/", views.project_phase_tasks),
    path("people/<int:pk>/tasks/", views.person_tasks),
    path("workdays/", views.workdays),
    path("", include(router.urls)),
]
