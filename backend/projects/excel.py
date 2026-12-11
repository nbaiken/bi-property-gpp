"""Excel: выгрузка сроков проектов и шаблонов ГПР, загрузка шаблонов обратно."""
import re
from datetime import date
from django.db import transaction
from django.db.models import Count
from django.utils import timezone
from openpyxl import Workbook, load_workbook
from openpyxl.comments import Comment as XComment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.hyperlink import Hyperlink
from openpyxl.worksheet.datavalidation import DataValidation

from projects.models import (
    Function, Milestone, ProjectType, Task, Template, TemplateLink, TemplatePhase, TemplateTask, fio,
)
from projects.scheduling import CycleError, Item, Link, WorkCalendar, load_calendar, schedule
from projects.summary import load_projects, project_row

FONT = "Arial"
HEAD = PatternFill("solid", fgColor="27348B")
EDIT = PatternFill("solid", fgColor="FFFFFF")
LOCK = PatternFill("solid", fgColor="EEF0FA")
PHASE = PatternFill("solid", fgColor="DADEEF")
THIN = Border(bottom=Side(style="thin", color="D0D4E4"))
DATE = "DD.MM.YYYY"
STATUS = {"done": "Выполнена", "in_progress": "В работе", "should_start": "Пора начать", "planned": "Запланирована"}


def sheet(ws, headers, widths):
    ws.append(headers)
    for i, w in enumerate(widths, 1):
        c = ws.cell(row=1, column=i)
        c.font = Font(name=FONT, bold=True, color="FFFFFF")
        c.fill = HEAD
        c.alignment = Alignment(wrap_text=True, vertical="center")
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.row_dimensions[1].height = 34
    ws.freeze_panes = "A2"


def style_rows(ws, date_cols=(), wrap_cols=()):
    for row in ws.iter_rows(min_row=2):
        for c in row:
            c.font = Font(name=FONT, size=10)
            c.border = THIN
            if c.column in date_cols:
                c.number_format = DATE
            if c.column in wrap_cols:
                c.alignment = Alignment(wrap_text=True, vertical="top")
    ws.auto_filter.ref = ws.dimensions


TAB = {"over": "E5484D", "late": "F59F00", "ok": "2FA36B", "paused": "999999", "draft": "6767DB"}


def _sheet_title(name, used):
    """Имя листа Excel: без запрещённых []:*?/\\ символов, до 31 символа, уникальное."""
    base = re.sub(r"[\[\]:*?/\\]", " ", name).strip()[:31] or "Проект"
    title, i = base, 2
    while title.lower() in used:
        suffix = f" ({i})"
        title, i = base[:31 - len(suffix)] + suffix, i + 1
    used.add(title.lower())
    return title


def projects_workbook(projects_qs):
    """Сроки проектов: «Сводка» (оглавление со ссылками) и по листу на каждый проект."""
    cal = load_calendar()
    wb = Workbook()
    wb.calculation.fullCalcOnLoad = True
    ws = wb.active
    ws.title = "Сводка"
    sheet(ws, ["Проект (ссылка на лист)", "Тип", "Город", "Управление", "Статус", "Стадия", "Владелец", "Старт",
               "Срок ГПП", "Ключевая веха", "Веха: план", "Веха: прогноз", "Прогноз позже ГПП, дн",
               "Задач", "Выполнено", "Просрочено", "Состояние"],
          [34, 11, 11, 12, 13, 15, 30, 12, 12, 26, 12, 12, 13, 8, 10, 11, 18])
    rows = sorted(load_projects(projects_qs), key=lambda r: (r[0].city.directorate.name, r[0].name))
    last = {}
    for c in (Task.objects.filter(project__in=[p for p, _ in rows], is_deleted=False, comments__isnull=False)
              .values("id", "comments__text", "comments__created_at").order_by("id", "-comments__created_at")):
        last.setdefault(c["id"], c["comments__text"])

    used = {"сводка", "о файле"}
    for p, ts in rows:
        r = project_row(p, ts)
        title = _sheet_title(p.name, used)
        n = ws.max_row + 1
        ws.append([p.name, r["type"], r["city"], r["directorate"], p.get_status_display(), p.get_stage_display(),
                   fio(p.owner), p.start_date, p.gpp_deadline, r["key_milestone"], r["key_base"], r["key_forecast"],
                   f'=IF(OR(I{n}="",L{n}=""),"",L{n}-I{n})', r["tasks_total"], r["tasks_done"], r["overdue"], r["health_label"]])
        ws.cell(row=n, column=1).hyperlink = Hyperlink(ref=f"A{n}", location=f"'{title}'!A1")

        wt = wb.create_sheet(title)
        wt.sheet_properties.tabColor = TAB.get(r["health"], "999999")
        sheet(wt, ["ID", "Фаза", "Код", "Задача", "Веха", "Статус", "Исполнитель", "Функция",
                   "План: начало", "План: окончание", "План: длит., раб. дн.",
                   "Факт: начало", "Факт: окончание",
                   "Прогноз: начало", "Прогноз: окончание", "Откл. от плана, дн", "Последний комментарий"],
              [7, 24, 9, 48, 6, 14, 22, 22, 12, 12, 10, 12, 12, 12, 12, 10, 50])
        wt["A1"].comment = XComment("ID задачи в системе — не меняйте.", "Property GPP")
        for t in sorted(ts, key=lambda t: (t.phase.order, t.order)):
            k = wt.max_row + 1
            wt.append([t.id, t.phase.name, t.code, t.name, t.milestone.code if t.milestone else "",
                       STATUS[t.state], fio(t.assignee) if t.assignee else "", t.function.name if t.function else "",
                       t.base_start, t.base_finish,
                       cal.count(t.base_start, t.base_finish) if t.base_start and t.base_finish else None,
                       t.actual_start, t.actual_finish, t.forecast_start, t.forecast_finish,
                       f'=IF(J{k}="","",IF(M{k}<>"",M{k},O{k})-J{k})', last.get(t.id, "")])
        style_rows(wt, date_cols=(9, 10, 12, 13, 14, 15), wrap_cols=(4, 17))
    style_rows(ws, date_cols=(8, 9, 11, 12))
    for row in ws.iter_rows(min_row=2, max_col=1):
        row[0].font = Font(name=FONT, size=10, color="27348B", underline="single")

    note = wb.create_sheet("О файле")
    note.append([f"Выгрузка из Property GPP · {timezone.localtime():%d.%m.%Y %H:%M}"])
    note.append(["«Сводка» — все проекты; клик по названию открывает лист проекта. Цвет ярлыка листа: зелёный — в графике, "
                 "оранжевый — задержка вех, красный — выход за срок ГПП, серый — приостановлен."])
    note.append(["Длительность — в рабочих днях (календарь РК). Отклонение — календарные дни: факт (или прогноз) окончания минус план."])
    note.append(["«Прогноз позже ГПП, дн» > 0 — ключевая веха выходит за срок ГПП."])
    for r in note.iter_rows():
        r[0].font = Font(name=FONT)
    note.column_dimensions["A"].width = 140
    return wb


def templates_workbook():
    """Все шаблоны одним файлом для правки и обратной загрузки (import_templates)."""
    wb = Workbook()
    guide = wb.active
    guide.title = "Инструкция"
    heads = ["Шаблон", "Тип проекта", "Фаза", "Группа на дорожной карте", "Код", "Задача",
             "Длительность, раб. дн.", "Функция (ответственный)", "Веха (КТ)", "Зависит от", "ID задачи"]
    tpls = (Template.objects.select_related("project_type").prefetch_related("phases__tasks__pred_links")
            .annotate(n=Count("phases__tasks")).filter(n__gt=0).order_by("project_type__name", "name"))
    used, sheets = {"инструкция", "справочники"}, []
    for tpl in tpls or [None]:
        ws = wb.create_sheet(_sheet_title(tpl.name, used) if tpl else "Шаблоны")
        sheets.append(ws)
        sheet(ws, heads, [34, 12, 26, 24, 10, 52, 12, 26, 9, 30, 9])
        if not tpl:
            continue
        tasks = [t for ph in tpl.phases.all() for t in ph.tasks.all()]
        code = {t.id: t.code or f"#{t.id}" for t in tasks}
        for ph in tpl.phases.all():
            for t in ph.tasks.all():
                deps = []
                for l in t.pred_links.all():
                    s = code.get(l.pred_id, f"#{l.pred_id}") + ("" if l.type == "FS" else f" {l.type}")
                    deps.append(s + (f" {l.lag:+d}" if l.lag else ""))
                ws.append([tpl.name, tpl.project_type.name, ph.name, ph.group, t.code, t.name, t.duration,
                           t.function.name if t.function else "", t.milestone.code if t.milestone else "",
                           "; ".join(deps), t.id])
        style_rows(ws, wrap_cols=(6,))
        for row in ws.iter_rows(min_row=2):
            row[10].fill = LOCK  # ID — служебный
    ref = wb.create_sheet("Справочники")

    # справочники для выпадающих списков
    lists = [("Типы проектов", [t.name for t in ProjectType.objects.all()]),
             ("Функции", [f.name for f in Function.objects.all()]),
             ("Вехи", [m.code for m in Milestone.objects.all()]),
             ("Вехи: название", [m.name for m in Milestone.objects.all()])]
    for i, (title, vals) in enumerate(lists, 1):
        ref.cell(row=1, column=i, value=title).font = Font(name=FONT, bold=True)
        ref.column_dimensions[get_column_letter(i)].width = 30
        for j, v in enumerate(vals, 2):
            ref.cell(row=j, column=i, value=v).font = Font(name=FONT)
    n_types, n_fn, n_ms = (len(v) + 1 for _, v in lists[:3])
    for ws in sheets:
        last = ws.max_row
        for col, rng, msg in (("B", f"Справочники!$A$2:$A${n_types}", "Тип из справочника"),
                              ("H", f"Справочники!$B$2:$B${n_fn}", "Функция из справочника"),
                              ("I", f"Справочники!$C$2:$C${n_ms}", "КТ1…КТ9 или пусто")):
            dv = DataValidation(type="list", formula1=rng, allow_blank=True, showErrorMessage=True, errorTitle="Нет в справочнике", error=msg)
            dv.add(f"{col}2:{col}{last + 300}")
            ws.add_data_validation(dv)
        dur = DataValidation(type="whole", operator="between", formula1="1", formula2="2000", showErrorMessage=True,
                             error="Целое число рабочих дней от 1")
        dur.add(f"G2:G{last + 300}")
        ws.add_data_validation(dur)

    text = [
        ("Шаблоны ГПР — правка коллегами", True),
        (f"Выгрузка из Property GPP · {timezone.localtime():%d.%m.%Y %H:%M}", False),
        ("", False),
        ("Каждый шаблон — на своём листе. Что можно менять:", True),
        ("• Задача, Фаза, Группа, Длительность (рабочие дни), Функция, Веха, Зависит от — правьте прямо в ячейках.", False),
        ("• Порядок задач = порядок строк: чтобы переставить задачу, переместите строку внутри своей фазы.", False),
        ("• Новая задача — новая строка с тем же «Шаблон» и «Фаза»; ID задачи оставьте пустым, Код придумайте уникальный в шаблоне.", False),
        ("• Удалить задачу — удалите строку.", False),
        ("• Новый шаблон — скопируйте лист и впишите новое название в столбец «Шаблон» и тип проекта; ID задач очистите.", False),
        ("• Лист, удалённый из файла, при загрузке не трогает свой шаблон.", False),
        ("• Не меняйте столбец «ID задачи» (серый) — по нему задача узнаётся при загрузке.", False),
        ("• Тип проекта, Функция и Веха выбираются из списка (лист «Справочники»).", False),
        ("", False),
        ("Как писать «Зависит от» (несколько — через точку с запятой):", True),
        ("PRE-01            — начать после окончания PRE-01", False),
        ("PRE-01 +5        — через 5 рабочих дней после окончания PRE-01", False),
        ("PRE-01 -3         — начать за 3 рабочих дня до окончания PRE-01 (нахлёст)", False),
        ("PRE-01 SS        — начать одновременно с PRE-01 (параллельно)", False),
        ("PRE-01 SS +10  — через 10 рабочих дней после начала PRE-01", False),
        ("PRE-01 FF        — закончить не раньше окончания PRE-01 (ver. 2)", False),
        ("PRE-01 SF        — закончить к началу PRE-01 (ver. 2)", False),
        ("PRE-01; ZU-02  — ждать обе задачи", False),
        ("Пусто — задача стартует с даты старта проекта (для первой задачи шаблона).", False),
        ("", False),
        ("Пример строки:", True),
    ]
    for s, bold in text:
        guide.append([s])
        guide.cell(row=guide.max_row, column=1).font = Font(name=FONT, bold=bold, size=12 if bold else 10)
    guide.append(heads)
    for c in guide[guide.max_row]:
        c.font = Font(name=FONT, bold=True, color="FFFFFF")
        c.fill = HEAD
    guide.append(["Продажа — базовый", "Продажа", "Сбор ИРД", "Сбор ИРД", "IRD-03", "Технические условия (ТУ)",
                  10, "ГИП", "КТ3", "IRD-01; IRD-02 SS +5", ""])
    for c in guide[guide.max_row]:
        c.font = Font(name=FONT, size=10)
    guide.column_dimensions["A"].width = 34
    for i, w in enumerate([12, 26, 24, 10, 52, 12, 26, 9, 30, 9], 2):
        guide.column_dimensions[get_column_letter(i)].width = w
    wb.active = 1
    return wb


# --- загрузка шаблонов ----------------------------------------------------------------

COLS = {"Шаблон": "template", "Тип проекта": "type", "Фаза": "phase", "Группа на дорожной карте": "group",
        "Код": "code", "Задача": "name", "Длительность, раб. дн.": "duration",
        "Функция (ответственный)": "function", "Веха (КТ)": "milestone", "Зависит от": "deps", "ID задачи": "id"}
DEP_RE = re.compile(r"^(\S+?)(?:\s+(SS|FS|FF|SF))?(?:\s+([+-]\d+))?$", re.IGNORECASE)


class _DryRun(Exception):
    pass


def _s(v):
    return "" if v is None else str(v).strip()


def parse_deps(text):
    """'PRE-01; PRE-02 SS +10' → [('PRE-01','FS',0), ('PRE-02','SS',10)]; None — ошибка формата."""
    out = []
    for tok in (t.strip() for t in _s(text).split(";")):
        if not tok:
            continue
        m = DEP_RE.match(tok)
        if not m:
            return None
        out.append((m.group(1), (m.group(2) or "FS").upper(), int(m.group(3) or 0)))
    return out


def import_templates(fileobj, dry_run=False) -> dict:
    """Загрузка файла «Шаблоны ГПР.xlsx». Ошибки — без изменений; иначе шаблоны из файла
    перестраиваются целиком (фазы, задачи, порядок, связи). Шаблоны, которых нет в файле, не меняются."""
    try:
        wb = load_workbook(fileobj, data_only=True)
    except Exception:  # noqa: BLE001
        return {"errors": ["Не удалось прочитать файл — нужен .xlsx из выгрузки «Шаблоны ГПР»."]}
    # листы шаблонов — все, где есть нужная шапка («Инструкция» и «Справочники» её не имеют)
    data = [(ws, [_s(c.value) for c in ws[1]]) for ws in wb.worksheets if ws.max_row >= 1]
    data = [(ws, head) for ws, head in data if "Шаблон" in head and "ID задачи" in head]
    if not data:
        return {"errors": ["В файле нет листов шаблонов — нужен .xlsx из выгрузки «Шаблоны ГПР»."]}
    for ws, head in data:
        missing = [h for h in COLS if h not in head]
        if missing:
            return {"errors": [f"Лист «{ws.title}»: нет столбцов {', '.join(missing)}. Возьмите свежую выгрузку."]}

    types = {t.name: t for t in ProjectType.objects.all()}
    fns = {f.name: f for f in Function.objects.all()}
    mss = {m.code: m for m in Milestone.objects.all()}
    errors, groups = [], {}
    rows = [(ws.title, n, row, {COLS[h]: head.index(h) for h in COLS})
            for ws, head in data for n, row in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2)]
    for title, n, row, idx in rows:
        if all(_s(v) == "" for v in row):
            continue
        r = {k: row[i] if i < len(row) else None for k, i in idx.items()}
        r["row"] = f"Лист «{title}», строка {n}"
        err = lambda msg: errors.append(f"Лист «{title}», строка {n}: {msg}")  # noqa: E731
        for k, label in (("template", "Шаблон"), ("type", "Тип проекта"), ("phase", "Фаза"), ("name", "Задача")):
            if not _s(r[k]):
                err(f"не заполнено «{label}»")
        if _s(r["type"]) and _s(r["type"]) not in types:
            err(f"тип проекта «{_s(r['type'])}» не найден")
        try:
            r["duration"] = int(float(_s(r["duration"])))
            if r["duration"] < 1:
                raise ValueError
        except ValueError:
            err("длительность — целое число рабочих дней от 1")
        if _s(r["function"]) and _s(r["function"]) not in fns:
            err(f"функция «{_s(r['function'])}» не найдена в справочнике")
        if _s(r["milestone"]) and _s(r["milestone"]) not in mss:
            err(f"веха «{_s(r['milestone'])}» не найдена (КТ1…КТ9)")
        r["deps_parsed"] = parse_deps(r["deps"])
        if r["deps_parsed"] is None:
            err(f"не разобрать «Зависит от»: «{_s(r['deps'])}». Пример: PRE-01; PRE-02 SS +5")
        if _s(r["id"]):
            try:
                r["id"] = int(float(_s(r["id"])))
            except ValueError:
                err("ID задачи испорчен — верните значение из выгрузки или очистите ячейку")
        else:
            r["id"] = None
        groups.setdefault(_s(r["template"]), []).append(r)

    existing = {t.name: t for t in Template.objects.all()}
    for name, rows in groups.items():
        tps = {_s(r["type"]) for r in rows}
        if len(tps) > 1:
            errors.append(f"Шаблон «{name}»: разные типы проекта в строках ({', '.join(tps)})")
        codes = [_s(r["code"]) for r in rows if _s(r["code"])]
        for c in {c for c in codes if codes.count(c) > 1}:
            errors.append(f"Шаблон «{name}»: код «{c}» повторяется — коды в шаблоне должны быть разными")
        tpl = existing.get(name)
        own = set(TemplateTask.objects.filter(phase__template=tpl).values_list("id", flat=True)) if tpl else set()
        for r in rows:
            if r["id"] and r["id"] not in own:
                errors.append(f"{r['row']}: ID {r['id']} не из шаблона «{name}» — очистите ячейку, если это новая задача")
            for code, _, _ in r["deps_parsed"] or []:
                if code not in codes:
                    errors.append(f"{r['row']}: «Зависит от» ссылается на код «{code}», которого нет в шаблоне «{name}»")
                elif code == _s(r["code"]):
                    errors.append(f"{r['row']}: задача не может зависеть от самой себя")
        if not errors:  # циклы — только когда ссылки корректны
            pos = {_s(r["code"]): i for i, r in enumerate(rows) if _s(r["code"])}
            items = [Item(i, 1, i) for i in range(len(rows))]
            links = [Link(pos[c], i, t, lag) for i, r in enumerate(rows) for c, t, lag in r["deps_parsed"] or []]
            try:
                schedule(items, links, date(2027, 1, 4), WorkCalendar())
            except CycleError:
                errors.append(f"Шаблон «{name}»: связи образуют цикл (задачи ждут друг друга по кругу)")
    if errors:
        return {"errors": errors[:200], "total_errors": len(errors)}

    summary = []
    try:
        with transaction.atomic():
            for name, rows in groups.items():
                summary.append(_apply_template(name, rows, existing.get(name), types, fns, mss))
            if dry_run:
                raise _DryRun
    except _DryRun:
        pass
    return {"errors": [], "templates": summary, "applied": not dry_run}


def _apply_template(name, rows, tpl, types, fns, mss):
    ptype = types[_s(rows[0]["type"])]
    created = tpl is None
    if created:
        tpl = Template.objects.create(project_type=ptype, name=name, is_draft=True)
    elif tpl.project_type_id != ptype.id:
        tpl.project_type = ptype
        tpl.save(update_fields=["project_type"])
    phases = {p.name: p for p in tpl.phases.all()}
    old = {t.id: t for t in TemplateTask.objects.filter(phase__template=tpl)}
    stats = {"template": name, "created": created, "added": 0, "updated": 0, "deleted": 0, "phases": 0}
    order_in_phase, kept, by_code = {}, set(), {}
    for i, ph_name in enumerate(dict.fromkeys(_s(r["phase"]) for r in rows)):
        group = next((_s(r["group"]) for r in rows if _s(r["phase"]) == ph_name and _s(r["group"])), "")
        ph = phases.get(ph_name) or TemplatePhase.objects.create(template=tpl, name=ph_name, order=i)
        if (ph.order, ph.group) != (i, group):
            ph.order, ph.group = i, group
            ph.save(update_fields=["order", "group"])
        phases[ph_name] = ph
    for r in rows:
        ph = phases[_s(r["phase"])]
        o = order_in_phase[ph.id] = order_in_phase.get(ph.id, -1) + 1
        vals = dict(phase=ph, code=_s(r["code"]), name=_s(r["name"]), duration=r["duration"],
                    function=fns.get(_s(r["function"])), milestone=mss.get(_s(r["milestone"])), order=o)
        t = old.get(r["id"]) if r["id"] else None
        if t:
            changed = any(getattr(t, k) != v for k, v in vals.items())
            if changed:
                for k, v in vals.items():
                    setattr(t, k, v)
                t.save()
                stats["updated"] += 1
            kept.add(t.id)
        else:
            t = TemplateTask.objects.create(**vals)
            stats["added"] += 1
        if t.code:
            by_code[t.code] = t
        r["obj"] = t
    for tid, t in old.items():
        if tid not in kept:
            t.delete()
            stats["deleted"] += 1
    TemplateLink.objects.filter(succ__phase__template=tpl).delete()
    TemplateLink.objects.bulk_create([
        TemplateLink(pred=by_code[c], succ=r["obj"], type=typ, lag=lag)
        for r in rows for c, typ, lag in r["deps_parsed"]
    ])
    used = {r["obj"].phase_id for r in rows}
    stats["phases"] = len(used)
    tpl.phases.exclude(id__in=used).delete()
    if created or stats["added"] or stats["updated"] or stats["deleted"]:
        tpl.save()  # дата «Изменён» — только при реальных изменениях
    return stats
