"""Справочники, производственный календарь РК и демо-пользователи. Идемпотентно."""
import os

import holidays
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from projects.models import (
    CalendarDay, City, Directorate, Function, Milestone, PassportField, ProjectType, Role,
)

User = get_user_model()

CITIES = {"Север": ["Астана", "Атырау"], "Юг": ["Алматы", "Ташкент"]}
MILESTONES = [
    ("КТ1", "Утверждение на БИК"), ("КТ2", "Земля оформлена"), ("КТ3", "АПЗ и ТУ получены"),
    ("КТ4", "Эскизный проект согласован"), ("КТ5", "Госэкспертиза пройдена"),
    ("КТ6", "Разрешение на СМР"), ("КТ7", "Старт продаж"), ("КТ8", "Начало СМР"),
    ("КТ9", "Ввод в эксплуатацию"),
]
FUNCTIONS = [
    "Менеджер по развитию", "ГИП", "ГИД", "Юрист", "Специалист ОКА", "Менеджер по продажам",
    "Эксперт корп. финансирования", "Инженер развития инж. сетей", "Координатор УП",
    "Директор по развитию", "Зам. директора по развитию", "Руководитель группы РС",
]
TYPES = {"Продажа": "КТ7", "CI": "КТ9", "Asset": "КТ9"}
PASSPORT = [
    ("Паспорт", "Название в паспорте", "text"), ("Площади", "Площадь", "text"),
    ("Экономика", "Себестоимость", "text"), ("Экономика", "Продажи", "text"),
    ("Экономика", "Чистая прибыль", "text"), ("Экономика", "IRR", "text"),
    ("Экономика", "PP", "text"), ("Сроки", "Срок перед клиентом", "text"),
    ("ДК", "ИРД", "text"), ("ДК", "ПСД", "text"), ("ДК", "СМР", "text"),
]
# email, фамилия, имя, роль, функция, управление (ФИО: «Демо Юрист»)
DEMO = [
    ("ceo@bi-property.local", "Демо", "CEO", Role.CEO, None, None),
    ("director@bi-property.local", "Демо", "Директор по развитию", Role.DEV_DIRECTOR, "Директор по развитию", None),
    ("north@bi-property.local", "Демо", "Директор Север", Role.REGION_DIRECTOR, None, "Север"),
    ("south@bi-property.local", "Демо", "Директор Юг", Role.REGION_DIRECTOR, None, "Юг"),
    ("dev.north@bi-property.local", "Демо", "Директор по развитию Север", Role.REGION_DEV_DIRECTOR, "Директор по развитию", "Север"),
    ("dev.south@bi-property.local", "Демо", "Директор по развитию Юг", Role.REGION_DEV_DIRECTOR, "Директор по развитию", "Юг"),
    ("head.north@bi-property.local", "Демо", "Руководитель развития Север", Role.DEV_HEAD, "Менеджер по развитию", None),
    ("head.south@bi-property.local", "Демо", "Руководитель развития Юг", Role.DEV_HEAD, "Менеджер по развитию", None),
    ("manager@bi-property.local", "Демо", "Менеджер по развитию", Role.DEV_MANAGER, "Менеджер по развитию", None),
    ("lawyer@bi-property.local", "Демо", "Юрист", None, "Юрист", None),
    ("tech@bi-property.local", "Демо", "ГИП", None, "ГИП", None),
    ("assets@bi-property.local", "Демо", "Корп. активы", None, "Специалист ОКА", None),
]


class Command(BaseCommand):
    help = "Справочники, календарь РК и демо-пользователи (идемпотентно)."

    def add_arguments(self, parser):
        parser.add_argument("--demo-password", default=os.environ.get("DEMO_PASSWORD"))

    def handle(self, *args, **o):
        for dname, cities in CITIES.items():
            d, _ = Directorate.objects.get_or_create(name=dname)
            for c in cities:
                City.objects.get_or_create(name=c, defaults={"directorate": d})
        for i, (code, name) in enumerate(MILESTONES):
            Milestone.objects.get_or_create(code=code, defaults={"name": name, "order": i})
        for i, name in enumerate(FUNCTIONS):
            Function.objects.get_or_create(name=name, defaults={"order": i})
        for tname, kt in TYPES.items():
            t, created = ProjectType.objects.get_or_create(
                name=tname, defaults={"key_milestone": Milestone.objects.get(code=kt)})
            if created:
                for i, (block, label, kind) in enumerate(PASSPORT):
                    f, _ = PassportField.objects.get_or_create(block=block, label=label, defaults={"kind": kind, "order": i})
                    t.passport_fields.add(f)

        from projects.models import AccessRole
        from projects.rbac import create_default_roles, sync_position_roles
        create_default_roles(AccessRole, Function)
        sync_position_roles(AccessRole, Function)

        n = 0
        for y in range(2024, 2033):
            for d, name in holidays.KZ(years=y).items():
                if d.weekday() < 5:
                    _, c = CalendarDay.objects.get_or_create(date=d, defaults={"is_working": False, "note": name})
                    n += c
        self.stdout.write(f"Календарь: добавлено праздников {n}")

        pwd = o.get("demo_password")
        if not pwd:
            self.stdout.write(self.style.WARNING("DEMO_PASSWORD не задан — демо-пользователи не созданы."))
            return
        for email, last, first, role, fn, dirn in DEMO:
            u = User.objects.filter(email__iexact=email).first()
            if u:
                continue
            u = User.objects.create_user(username=email, email=email, password=pwd,
                                         first_name=first, last_name=last)
            r = AccessRole.objects.get(code=role) if role else AccessRole.objects.get(function__name=fn)
            u.profile.role, u.profile.function = r.code, r.function
            u.profile.directorate = Directorate.objects.filter(name=dirn).first() if dirn else None
            u.profile.save()
        self.stdout.write(self.style.SUCCESS("Справочники и демо-пользователи готовы."))

