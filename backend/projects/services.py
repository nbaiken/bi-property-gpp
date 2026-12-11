"""Операции над проектом: создание из шаблона, закрытие задач, сдвиги, план."""
from datetime import date

from django.db import transaction
from django.db.models import F, Max
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from . import permissions as perm
from .models import (
    BaselineVersion,
    ChangeLog,
    Notification,
    Project,
    ProjectPhase,
    Task,
    TaskLink,
    Template,
    fio,
)
from .scheduling import CycleError, Item, Link, WorkCalendar, driving_path, load_calendar, reflow, schedule


def log(project, user, action, details="", task=None, reason=""):
    ChangeLog.objects.create(
        project=project, task=task, user=user, action=action, details=details, reason=reason
    )


def notify(user, text, project=None, task=None, actor=None):
    if user and user != actor:
        Notification.objects.create(user=user, text=text, project=project, task=task)


def _d(v):
    return v.strftime("%d.%m.%Y") if v else "—"


def _items(tasks, cal=None):
    """Задачи для расчёта: по прогнозу (с фактами) или, если дан cal, по плану (без фактов)."""
    if cal:
        return [Item(t.id, cal.count(t.base_start, t.base_finish) if t.base_start and t.base_finish else t.duration,
                     i, t.base_start, t.base_finish) for i, t in enumerate(tasks)]
    return [Item(t.id, t.duration, i, t.forecast_start, t.forecast_finish, t.actual_finish, t.actual_start, t.not_before)
            for i, t in enumerate(tasks)]


def _links(project):
    return [
        Link(l.pred_id, l.succ_id, l.type, l.lag)
        for l in TaskLink.objects.filter(pred__project=project, pred__is_deleted=False, succ__is_deleted=False)
    ]


def live_tasks(project):
    return list(project.tasks.filter(is_deleted=False).select_related("phase", "milestone"))


# --- Создание -----------------------------------------------------------------


def _scheduled(tasks, items, links, start, cal):
    """schedule() с понятной ошибкой о цикле: какие задачи ждут друг друга по кругу."""
    try:
        return schedule(items, links, start, cal)
    except CycleError as e:
        names = {t.id: f"{t.code} {t.name}".strip() for t in tasks}
        chain = " → ".join(names.get(i, str(i)) for i in [*e.ids, *e.ids[:1]])
        raise ValidationError(f"Связи задач образуют цикл: {chain}. Уберите одну из этих связей.")


def template_critical(tasks, dates) -> set[int]:
    """Критический путь рассчитанного шаблона — до последней по сроку задачи."""
    if not tasks:
        return set()
    items = [Item(t.id, t.duration, i, *dates[t.id]) for i, t in enumerate(tasks)]
    links = [Link(l.pred_id, l.succ_id, l.type, l.lag) for t in tasks for l in t.pred_links.all()]
    return driving_path(items, links, load_calendar(), max(tasks, key=lambda t: dates[t.id][1]).id)


def template_preview(template: Template, start: date, cal: WorkCalendar | None = None):
    """Расчёт шаблона от даты старта без сохранения (для мастера)."""
    cal = cal or load_calendar()
    tasks = [t for ph in template.phases.all() for t in ph.tasks.all()]
    items = [Item(t.id, t.duration, i) for i, t in enumerate(tasks)]
    links = [
        Link(l.pred_id, l.succ_id, l.type, l.lag)
        for t in tasks for l in t.pred_links.all()
    ]
    return tasks, _scheduled(tasks, items, links, start, cal)


def suggest_team(template: Template, city, owner) -> list[dict]:
    """Команда по ролям шаблона: единственный → из управления проекта → меньше открытых задач → владелец."""
    from django.contrib.auth import get_user_model
    from django.db.models import Count, Q
    fns = {}
    for ph in template.phases.all():
        for t in ph.tasks.all():
            if t.function_id:
                fns.setdefault(t.function_id, [t.function, 0])[1] += 1
    people = (get_user_model().objects.filter(is_active=True, profile__function_id__in=fns)
              .select_related("profile").order_by("last_name", "first_name")
              .annotate(load=Count("tasks", filter=Q(tasks__actual_finish__isnull=True, tasks__is_deleted=False))))
    team = []
    for fid, (fn, n) in fns.items():
        cands = [u for u in people if u.profile.function_id == fid]
        local = [u for u in cands if u.profile.directorate_id == city.directorate_id] or cands
        pick = min(local, key=lambda u: u.load) if local else owner
        team.append({"function": fid, "function_name": fn.name, "tasks": n, "user": pick.id if pick else None,
                     "candidates": [u.id for u in cands]})
    return sorted(team, key=lambda r: -r["tasks"])


@transaction.atomic
def create_from_template(*, template, user, start_date, overrides=None, team=None, **fields) -> Project:
    """overrides: {template_task_id: (start, finish)} — правки плана в мастере; team: {function_id: user_id}."""
    tasks, dates = template_preview(template, start_date)
    overrides = overrides or {}
    project = Project.objects.create(
        template=template, project_type=template.project_type, start_date=start_date,
        schedule_version=template.version, created_by=user, rank=(Project.objects.aggregate(m=Max("rank"))["m"] or 0) + 1, **fields,
    )
    phase_map, task_map = {}, {}
    for ph in template.phases.all():
        phase_map[ph.id] = ProjectPhase.objects.create(
            project=project, name=ph.name, group=ph.group, color=ph.color, order=ph.order
        )
    cal = load_calendar()
    for t in tasks:
        s, f = overrides.get(t.id, dates[t.id])
        task_map[t.id] = Task.objects.create(
            project=project, phase=phase_map[t.phase_id], code=t.code, name=t.name,
            order=t.order, duration=cal.count(s, f), function=t.function,
            assignee_id=(team or {}).get(t.function_id), milestone=t.milestone, base_start=s, base_finish=f, forecast_start=s, forecast_finish=f,
        )
    TaskLink.objects.bulk_create([
        TaskLink(pred=task_map[l.pred_id], succ=task_map[l.succ_id], type=l.type, lag=l.lag)
        for t in tasks for l in t.pred_links.all()
    ])
    log(project, user, "Проект создан", f"Шаблон «{template.name}», старт {_d(start_date)}")
    notify(project.owner, f"Вы назначены владельцем проекта «{project.name}»", project, actor=user)
    return project


@transaction.atomic
def recalc_draft(project, user, start_date=None):
    """В черновике: пересчитать весь план от (новой) даты старта."""
    if project.status != Project.Status.DRAFT:
        raise ValidationError("Пересчёт от даты старта доступен только в черновике.")
    if start_date:
        project.start_date = start_date
        project.save(update_fields=["start_date"])
    tasks = live_tasks(project)
    res = schedule(_items(tasks), _links(project), project.start_date, load_calendar())
    for t in tasks:
        t.base_start, t.base_finish = res[t.id]
        t.forecast_start, t.forecast_finish = res[t.id]
    Task.objects.bulk_update(tasks, ["base_start", "base_finish", "forecast_start", "forecast_finish"])
    log(project, user, "План пересчитан", f"от даты старта {_d(project.start_date)}")


def _snapshot(project):
    return {
        str(t.id): [t.code, t.name, str(t.base_start), str(t.base_finish)]
        for t in live_tasks(project)
    }


def _new_baseline(project, user, reason):
    n = (project.baselines.first().number + 1) if project.baselines.exists() else 1
    BaselineVersion.objects.create(
        project=project, number=n, reason=reason, snapshot=_snapshot(project), created_by=user
    )


@transaction.atomic
def approve(project, user):
    if not perm.can_manage(user, project):
        raise PermissionDenied("Утвердить график может владелец проекта или директор по развитию.")
    if project.status != Project.Status.DRAFT:
        raise ValidationError("График уже утверждён.")
    project.status = Project.Status.ACTIVE
    project.approved_at = timezone.now()
    project.save(update_fields=["status", "approved_at"])
    _new_baseline(project, user, "Утверждение графика")
    log(project, user, "График утверждён")
    for m in project.managers.all():
        notify(m, f"График проекта «{project.name}» утверждён", project, actor=user)


LIFECYCLE = {
    # действие: (из каких статусов, в какой, нужна ли роль архива)
    "pause": ({"active"}, "paused", False),
    "resume": ({"paused"}, "active", False),
    "complete": ({"active", "paused"}, "done", False),
    "archive": ({"done", "paused", "active", "draft"}, "archived", True),
    "unarchive": ({"archived"}, "active", True),
}


def set_status(project, user, action, reason=""):
    if action not in LIFECYCLE:
        raise ValidationError("Неизвестное действие.")
    src, dst, needs_archive = LIFECYCLE[action]
    allowed = perm.can_archive(user) if needs_archive else perm.can_lifecycle(user, project)
    if not allowed:
        raise PermissionDenied("Недостаточно прав.")
    if project.status not in src:
        raise ValidationError("Действие недоступно в текущем статусе.")
    old = project.get_status_display()
    project.status = dst
    project.save(update_fields=["status"])
    log(project, user, "Статус проекта", f"{old} → {project.get_status_display()}", reason=reason)
    notify(project.owner, f"Проект «{project.name}»: {project.get_status_display().lower()}", project, actor=user)


def set_stage(project, user, stage):
    if not perm.can_work(user, project):
        raise PermissionDenied("Недостаточно прав.")
    project.stage, project.stage_manual = stage, True
    project.save(update_fields=["stage", "stage_manual"])
    log(project, user, "Стадия изменена вручную", project.get_stage_display())


# --- Задачи -------------------------------------------------------------------


def _days(n):
    return f"{n:+d} дн"


def _snap(t, plan=False):
    """Задача как Item до правки — чтобы потомки сдвинулись на ту же дельту."""
    if plan:
        return Item(t.id, t.duration, 0, t.base_start, t.base_finish)
    return Item(t.id, t.duration, 0, t.forecast_start, t.forecast_finish, t.actual_finish, t.actual_start)


def _keep_gaps(project, task, before):
    """ver. 1 — потомки едут на ту же дельту (паузы из Excel целы); ver. 2 — встают вплотную по связям, как в MS Project."""
    return {task.id: before} if before and project.schedule_version == 1 else None


def _apply_cascade(project, user, task, dry_run, before=None):
    """Пересчёт прогноза следующих задач от изменённой — в обе стороны. Возвращает влияние на вехи."""
    tasks = live_tasks(project)
    by_id = {t.id: t for t in tasks}
    changed = reflow(_items(tasks), _links(project), load_calendar(), roots={task.id},
                     before=_keep_gaps(project, task, before))
    impact = []
    for tid, (s, f) in changed.items():
        t = by_id[tid]
        if t.milestone_id and f != t.forecast_finish:
            impact.append({
                "task": t.id, "name": f"{t.milestone.code} {t.milestone.name}",
                "from": t.forecast_finish, "to": f, "days": (f - t.forecast_finish).days,
            })
        if not dry_run:
            t.forecast_start, t.forecast_finish = s, f
    if not dry_run and changed:
        Task.objects.bulk_update([by_id[i] for i in changed], ["forecast_start", "forecast_finish"])
        log(project, user, "Пересчёт прогноза", f"Изменено задач: {len(changed)}", task=task)
        if impact:
            txt = "; ".join(f"{i['name']} {_days(i['days'])}" for i in impact)
            notify(project.owner, f"«{project.name}»: изменение «{task.name}» переносит {txt}", project, task, actor=user)
    return {"shifted": len(changed), "milestones": impact}


def _reflow_plan(project, task, before=None):
    """Ручная правка плана: план следующих задач сдвигается на ту же дельту. Возвращает их число."""
    cal = load_calendar()
    tasks = live_tasks(project)
    by_id = {t.id: t for t in tasks}
    changed = reflow(_items(tasks, cal), _links(project), cal, roots={task.id},
                     before=_keep_gaps(project, task, before))
    for tid, (s, f) in changed.items():
        by_id[tid].base_start, by_id[tid].base_finish = s, f
    Task.objects.bulk_update([by_id[i] for i in changed], ["base_start", "base_finish"])
    return len(changed)


@transaction.atomic
def complete(task, user, on: date | None = None):
    project = task.project
    if not perm.can_complete(user, task):
        raise PermissionDenied("Закрыть эту задачу ваша роль не позволяет.")
    today = timezone.localdate()
    on = on or today
    if on > today:
        raise ValidationError("Дата факта не может быть в будущем.")
    if on < today and not perm.can_backdate(user, project):
        raise PermissionDenied("Факт задним числом ваша роль ставить не может.")
    before = _snap(task)
    task.actual_finish, task.in_progress, task.forecast_finish = on, False, on
    task.forecast_start = min(task.forecast_start or on, on)
    # actual_start не трогаем: он есть только у начатых задач — по нему «Вернуть» восстанавливает статус
    task.completed_by, task.completed_at = user, timezone.now()
    task.save(update_fields=["actual_finish", "in_progress", "completed_by", "completed_at", "forecast_start", "forecast_finish"])
    log(project, user, "Задача выполнена", f"факт {_d(on)}", task=task)
    if task.milestone_id:
        notify(project.owner, f"«{project.name}»: веха {task.milestone.code} «{task.milestone.name}» закрыта", project, task, actor=user)
        if task.milestone.code == "КТ8" and not project.stage_manual:
            project.stage = Project.Stage.CONSTRUCTION
            project.save(update_fields=["stage"])
            log(project, user, "Стадия: Строительство", "автоматически по КТ8")
    return _apply_cascade(project, user, task, dry_run=False, before=before)


@transaction.atomic
def start(task, user, on: date | None = None):
    """Взять задачу в работу: факт начала = on (по умолчанию сегодня), прогноз считается от него."""
    if not perm.can_work_task(user, task):
        raise PermissionDenied("Брать в работу можно только свои задачи.")
    if task.done or task.project.status == Project.Status.DRAFT:
        raise ValidationError("Задачу нельзя взять в работу.")
    if on and on > timezone.localdate():
        raise ValidationError("Дата начала не может быть в будущем.")
    cal = load_calendar()
    before = _snap(task)
    task.in_progress = True
    task.actual_start = on or task.actual_start or timezone.localdate()
    # прогноз: с фактического начала на ту же длину, что сейчас в прогнозе
    dur = cal.count(task.forecast_start, task.forecast_finish) if task.forecast_start and task.forecast_finish else task.duration
    task.forecast_start = cal.next_working(task.actual_start)
    task.forecast_finish = cal.finish(task.forecast_start, dur)
    task.save(update_fields=["in_progress", "actual_start", "forecast_start", "forecast_finish"])
    log(task.project, user, "Задача в работе",
        f"начата {_d(task.actual_start)}, прогноз до {_d(task.forecast_finish)}", task=task)
    return _apply_cascade(task.project, user, task, dry_run=False, before=before)


def stop(task, user):
    """Вернуть задачу из работы в план."""
    if not perm.can_work_task(user, task):
        raise PermissionDenied("Недостаточно прав.")
    task.in_progress = False
    task.save(update_fields=["in_progress"])
    log(task.project, user, "Задача возвращена в план", task=task)


@transaction.atomic
def reopen(task, user):
    if not perm.can_reopen(user, task):
        raise PermissionDenied("Вернуть задачу может отметивший её в тот же день, позже — владелец проекта или директор.")
    before = _snap(task)
    # возвращается туда, где была: начатая — «В работе», иначе — в план
    task.actual_finish, task.in_progress = None, bool(task.actual_start and task.actual_start <= timezone.localdate())
    task.completed_by = task.completed_at = None
    task.save(update_fields=["actual_finish", "in_progress", "completed_by", "completed_at"])
    log(task.project, user, "Отметка о выполнении снята", task=task)
    return _apply_cascade(task.project, user, task, dry_run=False, before=before)


@transaction.atomic
def clear_fact(task, user, field):
    """Админ стирает ошибочно забитый факт (начало или окончание); прогноз встаёт обратно и пересчитывается."""
    if not (user.is_superuser or user.is_staff):
        raise PermissionDenied("Стирать факт может только администратор.")
    if field not in ("start", "finish"):
        raise ValidationError("Укажите, какой факт стереть: start или finish.")
    before, cal, was = _snap(task), load_calendar(), _d(getattr(task, f"actual_{field}"))
    if field == "finish":
        task.actual_finish = task.completed_by = task.completed_at = None
    else:
        task.actual_start = None
    task.in_progress = bool(not task.actual_finish and task.actual_start and task.actual_start <= timezone.localdate())
    if not task.actual_start and not task.actual_finish and task.base_start:  # фактов нет — прогноз снова за планом
        task.forecast_start = task.base_start
    if not task.actual_finish:
        task.forecast_finish = cal.finish(task.forecast_start, task.duration)
    task.save(update_fields=["actual_start", "actual_finish", "completed_by", "completed_at", "in_progress",
                             "forecast_start", "forecast_finish"])
    log(task.project, user, "Факт стёрт", f"{'начало' if field == 'start' else 'окончание'} {was}", task=task)
    return _apply_cascade(task.project, user, task, dry_run=False, before=before)


@transaction.atomic
def set_fact(task, user, *, fact_start=None, fact_finish=None):
    """Правка факта прямо в таблице. Невыполненной задаче факт начала = «взять в работу»,
    факт окончания = «выполнена»; у выполненной даты правятся по праву «задним числом»."""
    today = timezone.localdate()
    if any(d and d > today for d in (fact_start, fact_finish)):
        raise ValidationError("Факт не может быть в будущем.")
    if not task.done:
        impact = fact_start and start(task, user, fact_start)
        return complete(task, user, fact_finish) if fact_finish else impact
    if not perm.can_backdate(user, task.project):
        raise PermissionDenied("Факт выполненной задачи меняет владелец проекта или директор.")
    before = _snap(task)
    task.actual_start = fact_start or task.actual_start
    task.actual_finish = task.forecast_finish = fact_finish or task.actual_finish
    if task.actual_start and task.actual_start > task.actual_finish:
        raise ValidationError("Начало позже окончания.")
    task.save(update_fields=["actual_start", "actual_finish", "forecast_finish"])
    log(task.project, user, "Факт изменён", f"{_d(task.actual_start)}–{_d(task.actual_finish)}", task=task)
    return _apply_cascade(task.project, user, task, dry_run=False, before=before)


def _new_dates(task, start, finish, shift):
    cal = load_calendar()
    if task.forecast_start and task.forecast_finish:  # длина как в таблице, duration могла устареть
        task.duration = cal.count(task.forecast_start, task.forecast_finish)
    if shift is not None:
        start = cal.add(task.forecast_start, int(shift))
        finish = cal.finish(start, task.duration)
    if start and not finish:  # сдвинули начало — задача едет целиком
        finish = cal.finish(start, task.duration)
    if finish and not start and task.forecast_start and finish < task.forecast_start:
        start = cal.start_for(finish, task.duration)  # срок раньше начала — переносим задачу целиком
    start = start or task.forecast_start
    finish = finish or task.forecast_finish
    if start and finish and finish < start:
        raise ValidationError("Окончание раньше начала.")
    return start, finish, cal.count(start, finish)


@transaction.atomic
def set_forecast(task, user, *, start=None, finish=None, shift=None, reason="", dry_run=False):
    project = task.project
    if not perm.can_work_task(user, task):
        raise PermissionDenied("Недостаточно прав.")
    if task.done:
        raise ValidationError("Задача уже выполнена.")
    start, finish, duration = _new_dates(task, start, finish, shift)
    later = finish > task.forecast_finish
    if later and not reason.strip() and not dry_run:
        raise ValidationError({"reason": "Укажите причину переноса срока."})
    old = (task.forecast_start, task.forecast_finish)
    before = _snap(task)
    sid = transaction.savepoint()
    task.forecast_start, task.forecast_finish, task.duration = start, finish, duration
    if project.schedule_version == 2:  # ручная дата держится: предшественник раньше её не утянет
        task.not_before = start
    task.save(update_fields=["forecast_start", "forecast_finish", "duration", "not_before"])
    impact = _apply_cascade(project, user, task, dry_run=dry_run, before=before)
    if dry_run:
        transaction.savepoint_rollback(sid)
        return impact
    log(project, user, "Прогноз изменён", f"{_d(old[0])}–{_d(old[1])} → {_d(start)}–{_d(finish)}", task, reason)
    return impact


@transaction.atomic
def set_baseline(task, user, *, start=None, finish=None, reason=""):
    project = task.project
    caps = perm.capabilities(user, project)
    if not caps["edit_baseline"]:
        raise PermissionDenied("План после утверждения меняет владелец проекта или директор.")
    draft = project.status == Project.Status.DRAFT
    if not draft and not reason.strip():
        raise ValidationError({"reason": "Укажите причину изменения плана."})
    cal = load_calendar()
    old = (task.base_start, task.base_finish)
    before_plan, before = _snap(task, plan=True), _snap(task)
    base_len = cal.count(task.base_start, task.base_finish) if task.base_start and task.base_finish else task.duration
    if start and not finish:  # сдвинули начало — задача едет целиком
        finish = cal.finish(start, base_len)
    if finish and not start and task.base_start and finish < task.base_start:  # срок раньше начала — переносим задачу целиком
        start = cal.start_for(finish, base_len)
    task.base_start = start or task.base_start
    task.base_finish = finish or task.base_finish
    if task.base_finish < task.base_start:
        raise ValidationError("Окончание раньше начала.")
    fields = ["base_start", "base_finish"]
    if not task.actual_start and not task.done:  # пока фактов нет, прогноз идёт за планом
        task.forecast_start, task.forecast_finish = task.base_start, task.base_finish
        task.duration = cal.count(task.base_start, task.base_finish)
        fields += ["forecast_start", "forecast_finish", "duration"]
        if project.schedule_version == 2:
            task.not_before = task.base_start
            fields.append("not_before")
    task.save(update_fields=fields)
    moved = _reflow_plan(project, task, before_plan)
    log(project, user, "План изменён", f"{_d(old[0])}–{_d(old[1])} → {_d(task.base_start)}–{_d(task.base_finish)}"
        + (f"; план следующих задач пересчитан: {moved}" if moved else ""), task, reason)
    impact = _apply_cascade(project, user, task, dry_run=False, before=before)
    if not draft:
        _new_baseline(project, user, reason)
        notify(project.owner, f"«{project.name}»: изменён план задачи «{task.name}»", project, task, actor=user)
    return impact


def set_assignee(task, user, assignee):
    if not perm.can_work(user, task.project):
        raise PermissionDenied("Назначать исполнителей могут менеджеры и владелец проекта.")
    task.assignee = assignee
    task.save(update_fields=["assignee"])
    log(task.project, user, "Исполнитель", fio(assignee) or "—", task=task)
    if assignee:
        notify(assignee, f"Вам назначена задача «{task.name}» в проекте «{task.project.name}»", task.project, task, actor=user)


@transaction.atomic
@transaction.atomic
def add_task(project, user, *, phase, name, duration, after=None, then=None, code="", function=None):
    """after — после какой задачи, then — какая идёт следом (вставка в цепочку, как в MS Project)."""
    if not perm.can_work(user, project):
        raise PermissionDenied("Недостаточно прав.")
    cal = load_calendar()
    # план — после плана предшественника, прогноз — после его факта/прогноза
    base = cal.add(after.base_finish or after.forecast_finish, 1) if after else cal.next_working(project.start_date)
    fc = cal.add(after.actual_finish or after.forecast_finish, 1) if after else base
    if after and after.phase_id == phase.id:  # сразу под предшественником
        order = after.order + 1
    else:  # в выбранной фазе — по дате начала среди её задач
        nxt = project.tasks.filter(phase=phase, is_deleted=False, base_start__gt=base).order_by("order").first()
        order = nxt.order if nxt else (project.tasks.filter(phase=phase).aggregate(m=Max("order"))["m"] or 0) + 1
    project.tasks.filter(phase=phase, order__gte=order).update(order=F("order") + 1)
    task = Task.objects.create(
        project=project, phase=phase, name=name, code=code, duration=duration, order=order,
        function=function, base_start=base, base_finish=cal.finish(base, duration),
        forecast_start=fc, forecast_finish=cal.finish(fc, duration), is_custom=True,
    )
    if after:
        TaskLink.objects.create(pred=after, succ=task)
    if then:
        if then.id == getattr(after, "id", None):
            raise ValidationError("Следующая задача не может совпадать с предыдущей.")
        if after:  # была прямая связь «предыдущая → следующая» — новая встаёт между ними
            TaskLink.objects.filter(pred=after, succ=then).delete()
        TaskLink.objects.create(pred=task, succ=then)
        check_links(project)  # цикл — понятная ошибка и откат
    log(project, user, "Добавлена задача", name, task=task)
    if then:  # следующие задачи сдвигаются по прогнозу; план (утверждённый) не трогаем
        _apply_cascade(project, user, task, dry_run=False)
    return task


def delete_task(task, user, reason=""):
    if not perm.can_work(user, task.project):
        raise PermissionDenied("Недостаточно прав.")
    if task.milestone_id:
        raise ValidationError("Ключевую веху удалить нельзя.")
    task.is_deleted = True
    task.save(update_fields=["is_deleted"])
    log(task.project, user, "Задача удалена", task.name, task=task, reason=reason)


def restore_task(task, user):
    if not perm.can_work(user, task.project):
        raise PermissionDenied("Недостаточно прав.")
    task.is_deleted = False
    task.save(update_fields=["is_deleted"])
    log(task.project, user, "Задача восстановлена", task.name, task=task)


def critical_path(project, tasks) -> list[int]:
    """ver. 2: задачи, задержка которых сдвигает окончание проекта (последнюю по сроку задачу)."""
    if project.schedule_version != 2 or not tasks:
        return []
    end = max(tasks, key=lambda t: t.actual_finish or t.forecast_finish or date.min)
    return sorted(driving_path(_items(tasks), _links(project), load_calendar(), end.id))


def check_links(project):
    tasks = live_tasks(project)
    _scheduled(tasks, _items(tasks), _links(project), project.start_date, WorkCalendar())

