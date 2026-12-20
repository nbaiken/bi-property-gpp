"""Справочники: функции, управления, города, вехи, типы, поля паспорта, календарь, люди."""

from django.contrib.auth import get_user_model
from django.db.models import Count, Q
from rest_framework import viewsets
from rest_framework.decorators import api_view
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from ..models import (
    CalendarDay,
    City,
    Directorate,
    Function,
    Milestone,
    PassportField,
    ProjectType,
)
from ..scheduling import load_calendar
from ..serializers import (
    CalendarDaySerializer,
    CitySerializer,
    DirectorateSerializer,
    FunctionSerializer,
    MilestoneSerializer,
    PassportFieldSerializer,
    PersonSerializer,
    ProjectTypeSerializer,
)

User = get_user_model()


from .common import _Catalog, _date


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
    queryset = ProjectType.objects.prefetch_related("passport_fields").annotate(
        template_count=Count("templates", distinct=True),
        ready_templates=Count("templates", filter=Q(templates__is_active=True, templates__version=2), distinct=True),
        project_count=Count("project", distinct=True),
    ).order_by("name")  # annotate с GROUP BY теряет Meta.ordering
    serializer_class = ProjectTypeSerializer

    def destroy(self, request, *args, **kwargs):
        if self.get_object().project_set.exists():
            return Response({"detail": "По этому типу есть проекты — удалить нельзя."}, status=400)
        return super().destroy(request, *args, **kwargs)


class PassportFieldViewSet(_Catalog):
    """Общий список полей паспорта; у какого типа какие поля — ProjectType.passport_fields."""

    queryset = PassportField.objects.prefetch_related("project_types")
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


@api_view(["GET"])
def workdays(request):
    """Подсказка для форм: финиш по старту и длительности в рабочих днях."""
    cal = load_calendar()
    start = _date(request.query_params.get("start"), "start")
    if not start:
        raise ValidationError({"start": "Укажите дату."})
    n = int(request.query_params.get("duration") or 1)
    return Response({"start": cal.next_working(start), "finish": cal.finish(start, n)})
