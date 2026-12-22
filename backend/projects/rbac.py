"""Конструктор ролей: каталог прав и стартовые роли.

Права хранятся у роли (AccessRole.permissions: {ключ права: значение}).
Значения — области действия по проекту:
- owner — проекты, где пользователь владелец;
- team — владелец или менеджер проекта;
- directorate — проекты своего управления (и свои);
- all — все проекты.
"""

SCOPE = ["none", "owner", "team", "directorate", "all"]

OPTION_LABELS = {
    "none": "нет", "owner": "владелец", "team": "команда проекта", "directorate": "своё управление",
    "all": "все", "no": "нет", "yes": "да", "read": "чтение", "edit": "изменение",
    "assignee": "только исполнитель", "assignee_owner": "исполнитель или владелец",
}

CATALOG = [
    # (ключ, группа, название, варианты)
    ("projects_view", "Проекты", "Видеть проекты", ["team", "directorate", "all"]),
    ("project_create", "Проекты", "Создавать проекты", ["no", "yes"]),
    ("project_edit", "Проекты", "Карточка, паспорт, команда проекта", SCOPE),
    ("plan_manage", "Проекты", "Утверждать график, менять план и срок ГПП", SCOPE),
    ("project_lifecycle", "Проекты", "Приостановить, возобновить, завершить", SCOPE),
    ("project_archive", "Проекты", "Архив и передача проекта другому владельцу", ["no", "yes"]),
    ("tasks_manage", "Задачи", "Вести задачи: прогноз, исполнители, задачи вне шаблона, чек-листы, файлы", SCOPE),
    ("task_complete", "Задачи", "Закрывать задачи", ["none", "assignee", "assignee_owner", "team", "directorate", "all"]),
    ("task_backdate", "Задачи", "Факт задним числом, снять отметку в любой день", SCOPE),
    ("catalog_edit", "Администрирование", "Шаблоны, типы проектов, справочники, календарь", ["read", "edit"]),
    ("users_admin", "Администрирование", "Пользователи, роли, доступ к тирам", ["none", "edit"]),
    ("audit", "Администрирование", "Журнал действий", ["none", "read"]),
]
KEYS = [k for k, *_ in CATALOG]
OPTIONS = {k: opts for k, _, _, opts in CATALOG}
MINIMUM = {k: opts[0] for k, opts in OPTIONS.items()}  # чего нет в роли — самый узкий вариант
MAXIMUM = {k: opts[-1] for k, opts in OPTIONS.items()}  # администратор

_creator = dict(projects_view="all", project_create="yes", project_edit="team", plan_manage="owner",
                project_lifecycle="owner", tasks_manage="team", task_complete="team", task_backdate="owner")

# Стартовые роли = поведение системы до конструктора.
DEFAULT_ROLES = [
    # код, название, права, тир, область тира (True — своё управление)
    ("ceo", "CEO", dict(projects_view="all"), 5, False),
    ("dev_director", "Директор по развитию", {**MAXIMUM, "catalog_edit": "read", "users_admin": "none"}, 4, False),
    ("region_director", "Директор управления", dict(projects_view="all"), 4, True),
    ("region_dev_director", "Директор по развитию управления",
     {**_creator, **{k: "directorate" for k in ("project_edit", "plan_manage", "project_lifecycle", "tasks_manage", "task_complete", "task_backdate")}},
     3, True),
    ("dev_head", "Руководитель отдела развития", _creator, None, False),
    ("dev_manager", "Менеджер по развитию", _creator, None, False),
]


# Должности без особых прав (бывшие «функции»): все видят проекты и ведут сроки.
POSITION_PERMS = dict(projects_view="all", tasks_manage="all", plan_manage="all", task_complete="assignee")


def create_default_roles(role_model, function_model=None):
    for i, (code, name, perms, tier, by_dir) in enumerate(DEFAULT_ROLES):
        r, _ = role_model.objects.get_or_create(code=code, defaults=dict(
            name=name, permissions={**MINIMUM, **perms}, tier_level=tier,
            tier_by_directorate=by_dir, is_system=True, order=i))
        if function_model and not r.function_id:
            r.function = function_model.objects.get_or_create(name=name)[0]
            r.save(update_fields=["function"])


def sync_position_roles(role_model, function_model):
    """У каждой функции (должности) есть роль с тем же названием."""
    n = role_model.objects.count()
    for f in function_model.objects.filter(access_role__isnull=True):
        n += 1
        role_model.objects.create(code=f"fn-{f.id}", name=f.name, function=f, order=n,
                                  permissions={**MINIMUM, **POSITION_PERMS})
