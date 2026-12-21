"""Сводки по проектам для дашборда, рабочего места и загрузки исполнителей."""
from collections import defaultdict
from datetime import timedelta

from django.utils import timezone

from .models import Project, Task, fio


def shift_days(tasks) -> int:
    """Насколько сдвинулся конец группы задач: (факт/прогноз) окончания минус план, календарных дней."""
    ends = [t.actual_finish or t.forecast_finish for t in tasks if t.actual_finish or t.forecast_finish]
    bases = [t.base_finish for t in tasks if t.base_finish]
    return (max(ends) - max(bases)).days if ends and bases else 0


def key_task(p, tasks):
    """Ключевая веха проекта: заданная типом проекта (КТ ввод / старт продаж).

    Если её нет в графике или у неё нет плановой даты (например, у БЦ без продаж нет дат «Старта продаж»),
    берём последнюю по плану веху — обычно ввод. Иначе проект с пустой вехой всегда выглядел «в графике».
    """
    km = p.project_type.key_milestone_id
    key = next((t for t in tasks if km and t.milestone_id == km), None)
    if key and key.base_finish:
        return key
    dated = [t for t in tasks if t.milestone_id and t.base_finish]
    return max(dated, key=lambda t: t.base_finish) if dated else key


def project_delay(p, tasks) -> int:
    """Отставание проекта — сдвиг ключевой вехи (КТ9 ввод / КТ7 старт продаж); без неё — конца проекта."""
    key = key_task(p, tasks)
    return key.delay_days if key else shift_days(tasks)


def project_status(p, tasks):
    """Светофор проекта как в исходном дашборде."""
    if p.status == Project.Status.PAUSED:
        return "paused", "Приостановлен"
    if p.status == Project.Status.DRAFT:
        return "draft", "Черновик"
    key = key_task(p, tasks)
    if key and p.gpp_deadline:
        end = key.actual_finish or key.forecast_finish
        if end and end > p.gpp_deadline:
            return "over", "Выход за срок ГПП"
    if project_delay(p, tasks) > 0:
        return "late", "Отставание"
    return "ok", "В графике"


def project_row(p, tasks):
    today = timezone.localdate()
    open_ = [t for t in tasks if not t.done]
    code, label = project_status(p, tasks)
    key = key_task(p, tasks)
    key_end = key and (key.actual_finish or key.forecast_finish)
    return {
        "id": p.id,
        "name": p.name,
        "is_priority": p.is_priority,
        "schedule_version": p.schedule_version,
        "rank": p.rank,
        "type": p.project_type.name,
        "type_id": p.project_type_id,
        "city": p.city.name,
        "directorate": p.city.directorate.name,
        "directorate_id": p.city.directorate_id,
        "stage": p.stage,
        "status": p.status,
        "health": code,
        "health_label": label,
        "owner": fio(p.owner),
        "owner_id": p.owner_id,
        "manager_ids": [m.id for m in p.managers.all()],
        "start_date": p.start_date,
        "gpp_deadline": p.gpp_deadline,
        "key_milestone": key and f"{key.milestone.code} {key.milestone.name}",
        "key_base": key and key.base_finish,
        "key_forecast": key_end,
        "gpp_over_days": (key_end - p.gpp_deadline).days if key_end and p.gpp_deadline else None,
        "delay": project_delay(p, tasks),
        "tasks_total": len(tasks),
        "tasks_done": len(tasks) - len(open_),
        "overdue": sum(1 for t in open_ if t.forecast_finish and t.forecast_finish < today),
        "late": sum(1 for t in open_ if t.delay_days > 0),
        "area_m2": p.area_m2,
        "volume_bn": p.volume_bn,
    }


def roadmap(p, tasks):
    """Сегменты групп фаз (план и прогноз) + вехи для Gantt."""
    groups = defaultdict(list)
    meta = {}
    for t in tasks:
        g = t.phase.group or t.phase.name
        groups[g].append(t)
        meta.setdefault(g, (t.phase.order, t.phase.color))
    segs = []
    for g, ts in sorted(groups.items(), key=lambda kv: meta[kv[0]][0]):
        def span(a, b):
            xs = [getattr(t, a) for t in ts if getattr(t, a)]
            ys = [getattr(t, b) for t in ts if getattr(t, b)]
            return (min(xs), max(ys)) if xs and ys else (None, None)

        bs, bf = span("base_start", "base_finish")
        fs, ff = span("forecast_start", "forecast_finish")
        segs.append({"group": g, "color": meta[g][1], "base": [bs, bf], "forecast": [fs, ff],
                     "delay": shift_days(ts)})
    ms = [
        {"code": t.milestone.code, "name": t.milestone.name, "base": t.base_finish,
         "forecast": t.actual_finish or t.forecast_finish, "done": t.done, "delay": t.delay_days}
        for t in tasks if t.milestone_id
    ]
    return {"segments": segs, "milestones": ms}


def load_projects(qs):
    """Проекты + их живые задачи одним проходом."""
    qs = qs.select_related("project_type", "city__directorate", "owner__profile").prefetch_related("managers")
    projects = list(qs)
    by_p = defaultdict(list)
    for t in (Task.objects.filter(project__in=projects, is_deleted=False)
              .select_related("phase", "milestone", "assignee")):
        by_p[t.project_id].append(t)
    return [(p, by_p[p.id]) for p in projects]


def workload(tasks, user_map):
    today = timezone.localdate()
    soon = today + timedelta(days=14)
    rows = defaultdict(lambda: {"open": 0, "overdue": 0, "soon": 0, "projects": set()})
    for t in tasks:
        if t.done or not t.assignee_id:
            continue
        r = rows[t.assignee_id]
        r["open"] += 1
        r["projects"].add(t.project_id)
        if t.forecast_finish and t.forecast_finish < today:
            r["overdue"] += 1
        elif t.forecast_finish and t.forecast_finish <= soon:
            r["soon"] += 1
    out = []
    for uid, r in rows.items():
        u = user_map.get(uid)
        if not u:
            continue
        prof = getattr(u, "profile", None)
        out.append({
            "user_id": uid, "name": fio(u),
            "function": prof.function.name if prof and prof.function else "",
            "open": r["open"], "overdue": r["overdue"], "soon": r["soon"],
            "projects": len(r["projects"]),
        })
    return sorted(out, key=lambda r: (-r["overdue"], -r["open"]))
