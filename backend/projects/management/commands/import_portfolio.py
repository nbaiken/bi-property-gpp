"""Импорт 32 проектов из исходного HTML-дашборда (fixtures/portfolio.json).

Даты переносятся как есть: план = base_finish, прогноз = forecast_finish.
Начало задачи в исходных данных нет — берётся окончание предыдущей задачи
фазы (или начало фазы), поэтому связи «после окончания» внутри фазы не
сдвигают ни одной даты. После импорта из этих же данных собираются черновые
шаблоны по типам проектов. Повторный запуск ничего не делает.
"""
import json
import re
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path
from statistics import median

from django.contrib.auth import get_user_model
from django.core.files import File
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from projects.models import (
    BaselineVersion, City, Comment, Function, Milestone, PassportField, Profile, Project,
    ProjectPhase, ProjectPhoto, ProjectType, Role, Task, TaskLink, Template, TemplateLink, TemplatePhase,
    TemplateTask,
)
from projects.scheduling import load_calendar

User = get_user_model()
FIX = Path(__file__).resolve().parents[2] / "fixtures"

# Группы фаз на дорожной карте — как в исходном дашборде (+ две фазы, которых там не было).
GROUPS = [
    ("Подготовка и земля", "#C9CCE0", ["Pre-invest", "Юр. вопросы и ЗУ", "Финансирование"]),
    ("Сбор ИРД", "#9DB8F0", ["Сбор ИРД"]),
    ("Проектирование", "#4989E8", ["Эскизное проектирование", "Рабочее проектирование", "Дизайн-проект"]),
    ("Экспертиза и разрешение", "#6767DB", ["Экспертиза", "Предпродажная подготовка", "Разрешение на СМР"]),
    ("Строительство и ввод", "#27348B", ["СМР и ввод"]),
    ("Продажи и коммерциализация", "#F4A98A", ["Маркетинг и продажи", "Коммерциализация (CI)"]),
]
PHASE_GROUP = {ph: (g, c) for g, c, phs in GROUPS for ph in phs}
STAGE = {"Перспективные": Project.Stage.PROSPECT, "Строительство": Project.Stage.CONSTRUCTION}


def d(s):
    return date.fromisoformat(s) if s else None


def demo_assign():
    """Демо-учёткам — проекты и задачи, только там, где исполнитель не указан."""
    by_email = {u.email: u for u in User.objects.filter(email__endswith="@bi-property.local")}
    manager = by_email.get("manager@bi-property.local")
    if not manager:
        return
    projects = list(Project.objects.filter(imported=True, status=Project.Status.ACTIVE).order_by("id")[:5])
    for p in projects:
        p.managers.add(manager)
    for email, fn in (("lawyer@bi-property.local", "Юрист"), ("tech@bi-property.local", "ГИП"),
                      ("assets@bi-property.local", "Специалист ОКА"),
                      ("manager@bi-property.local", "Менеджер по развитию")):
        if email in by_email:
            Task.objects.filter(project__in=projects, function__name=fn, assignee__isnull=True,
                                actual_finish__isnull=True).update(assignee=by_email[email])


class Command(BaseCommand):
    help = "Импорт проектов из исходного дашборда и черновые шаблоны."

    @transaction.atomic
    def handle(self, *args, **o):
        if Project.objects.filter(imported=True).exists():
            self.stdout.write("Проекты уже импортированы — пропускаю.")
            return
        data = json.loads((FIX / "portfolio.json").read_text(encoding="utf-8"))
        self.cal = load_calendar()
        self.fn = {f.name: f for f in Function.objects.all()}
        self.ms = {m.code: m for m in Milestone.objects.all()}
        self.people = {}
        heads = {
            "Север": User.objects.filter(profile__role=Role.DEV_HEAD, first_name__icontains="Север").first(),
            "Юг": User.objects.filter(profile__role=Role.DEV_HEAD, first_name__icontains="Юг").first(),
        }
        fallback = User.objects.filter(is_superuser=True).first()
        if not fallback and not any(heads.values()):
            self.stderr.write("Нет пользователей: сначала manage.py seed и create_admin.")
            return

        phases_by = defaultdict(list)
        for r in data["phases"]:
            phases_by[r["id"]].append(r)
        tasks_by = defaultdict(list)
        for r in data["tasks"]:
            tasks_by[r["id"]].append(r)

        self.samples = defaultdict(list)  # тип -> задачи для шаблонов
        for pr in data["projects"]:
            city = City.objects.get(name=pr["city"])
            owner = heads.get(city.directorate.name) or fallback
            self._project(pr, city, owner, phases_by[pr["id"]], tasks_by[pr["id"]])
        for tname, rows in self.samples.items():
            self._template(ProjectType.objects.get(name=tname), rows)
        demo_assign()
        self.stdout.write(self.style.SUCCESS(f"Импортировано проектов: {len(data['projects'])}"))

    # --- люди --------------------------------------------------------------------

    def _person(self, name, role_name):
        name = name.strip().rstrip(".")
        if not name:
            return None
        if name not in self.people:
            parts = name.split()
            last, first = (parts[0], " ".join(parts[1:])) if len(parts) > 1 else ("", parts[0])
            email = f"person{len(self.people) + 1}@bi-property.local"
            u = User.objects.filter(email=email).first() or User.objects.create(
                username=email, email=email, first_name=first, last_name=last)
            u.set_unusable_password()
            u.save()
            Profile.objects.filter(user=u).update(
                role=Role.DEV_MANAGER if role_name == "Менеджер по развитию" else Role.EXECUTOR,
                function=self.fn.get(role_name),
            )
            self.people[name] = u
        return self.people[name]

    # --- проект ------------------------------------------------------------------

    def _project(self, pr, city, owner, phases, tasks):
        ptype = ProjectType.objects.get(name=pr["type"])
        p = Project.objects.create(
            name=pr["project"], project_type=ptype, city=city, owner=owner,
            status=Project.Status.PAUSED if pr["status"] == "Приостановлен" else Project.Status.ACTIVE,
            stage=STAGE.get(pr["stage"], Project.Stage.PROSPECT),
            start_date=d(pr["base_start"]) or min(d(r["base_start"]) for r in phases if r["base_start"]),
            gpp_deadline=d(pr["gpp_deadline"]), area_m2=pr["area_m2"], volume_bn=pr["volume_bn_kzt"],
            imported=True, approved_at=timezone.now(),
        )
        # паспорт: поля по меткам; недостающие берутся из общего списка или создаются и включаются у типа
        passport, plan = {}, ""
        for x in pr.get("passport") or []:
            if x["block"] == "Action Plan":
                plan = x["value"]
                continue
            if x["label"] == "Фото":
                continue
            f = (ptype.passport_fields.filter(label=x["label"]).first()
                 or PassportField.objects.filter(block=x["block"], label=x["label"]).first()
                 or PassportField.objects.create(block=x["block"], label=x["label"], order=50))
            ptype.passport_fields.add(f)
            passport[str(f.id)] = x["value"] + (f" ({x['note']})" if x.get("note") else "")
        p.passport, p.action_plan = passport, plan
        p.save()
        photo = FIX / "photos" / f"{pr['id']}.jpg"
        if photo.exists():
            with photo.open("rb") as fh:
                ProjectPhoto.objects.create(project=p, file=File(fh, name=f"{pr['id']}.jpg"))

        # фазы
        ph_map = {}
        for r in sorted(phases, key=lambda r: r["order"]):
            g, c = PHASE_GROUP.get(r["phase"], (r["phase"], "#4989E8"))
            ph_map[r["phase"]] = (ProjectPhase.objects.create(
                project=p, name=r["phase"], group=g, color=c, order=r["order"]), r)
        for r in tasks:  # фаза задачи, которой нет в списке фаз
            if r["phase"] not in ph_map:
                g, c = PHASE_GROUP.get(r["phase"], (r["phase"], "#4989E8"))
                ph_map[r["phase"]] = (ProjectPhase.objects.create(
                    project=p, name=r["phase"], group=g, color=c, order=99), {})

        managers = Counter()
        by_phase = defaultdict(list)
        for i, r in enumerate(tasks):
            by_phase[r["phase"]].append((i, r))
        for phase_name, rows in by_phase.items():
            phase, praw = ph_map[phase_name]
            prev_b = d(praw.get("base_start")) if praw else None
            prev_f = d(praw.get("forecast_start")) if praw else None
            prev_task = None
            for order, (_, r) in enumerate(rows):
                bf, ff = d(r["base_finish"]), d(r["forecast_finish"]) or d(r["base_finish"])
                bs = min(prev_b, bf) if prev_b and bf else bf
                fs = min(prev_f, ff) if prev_f and ff else ff
                names = [n for n in re.split(r"[/,]", r["assignee"] or "") if n.strip()]
                assignee = self._person(names[0], r["owner_role"]) if names else None
                for n in names[1:]:
                    self._person(n, r["owner_role"])
                if assignee and r["owner_role"] == "Менеджер по развитию":
                    managers[assignee.id] += 1
                t = Task.objects.create(
                    project=p, phase=phase, code=r["code"] or "", name=r["task"], order=order,
                    duration=self.cal.count(fs, ff) if fs and ff else 1,
                    function=self.fn.get(r["owner_role"]), milestone=self.ms.get(r["kt"]),
                    assignee=assignee, assignee_note=r["assignee"] if len(names) > 1 else "",
                    base_start=bs, base_finish=bf, forecast_start=fs, forecast_finish=ff,
                    actual_finish=(ff or bf) if r["status"] == "Выполнено" else None,
                    # начала в исходнике нет — для выполненных/начатых берём восстановленный старт
                    actual_start=fs if r["status"] in ("Выполнено", "В работе") else None,
                    in_progress=r["status"] == "В работе",
                )
                if r.get("question"):
                    Comment.objects.create(project=p, task=t, text=r["question"])
                # связь только там, где она уже выполняется — иначе первый же сдвиг потянул бы даты
                if prev_task and prev_task.forecast_finish and fs and self.cal.add(prev_task.forecast_finish, 1) <= fs:
                    TaskLink.objects.create(pred=prev_task, succ=t)
                prev_task = t
                if bf:
                    prev_b = bf + timedelta(days=1)
                if ff:
                    prev_f = ff + timedelta(days=1)
                self.samples[pr["type"]].append((p.id, phase.name, phase.order, order, t))
        if managers:
            p.managers.set([managers.most_common(1)[0][0]])
        BaselineVersion.objects.create(project=p, number=1, reason="Импорт из дашборда ГПП",
                                       snapshot={str(t.id): [t.code, str(t.base_start), str(t.base_finish)]
                                                 for t in p.tasks.all()})

    # --- черновой шаблон ------------------------------------------------------------

    def _template(self, ptype, rows):
        """Шаблон по одному типичному проекту типа.

        Коды задач в разных проектах не согласованы (один код — разные задачи),
        поэтому берём реальную структуру проекта с медианным числом задач и
        максимумом вех: фазы, порядок, длительности, вехи. Внутри фазы задачи
        идут друг за другом, фаза стартует от старта предыдущей с тем же
        сдвигом, что в проекте-образце.
        """
        by_p = defaultdict(list)
        for pid, _, _, _, t in rows:
            by_p[pid].append(t)
        med = median(len(ts) for ts in by_p.values())
        pid = min(by_p, key=lambda k: (-sum(1 for t in by_p[k] if t.milestone_id), abs(len(by_p[k]) - med)))
        src = Project.objects.get(pk=pid)
        tpl = Template.objects.create(project_type=ptype, is_draft=True,
                                      name=f"{ptype.name} — черновик (по проекту «{src.name}»)")
        prev_first = None
        for i, ph in enumerate(src.phases.order_by("order")):
            ts = [t for t in by_p[pid] if t.phase_id == ph.id]
            if not ts:
                continue
            tph = TemplatePhase.objects.create(template=tpl, name=ph.name, group=ph.group, color=ph.color, order=i)
            prev = None
            for j, t in enumerate(sorted(ts, key=lambda t: t.order)):
                tt = TemplateTask.objects.create(phase=tph, code=t.code, name=t.name, duration=t.duration,
                                                 function=t.function, milestone=t.milestone, order=j)
                if prev:
                    TemplateLink.objects.create(pred=prev, succ=tt)
                elif prev_first:
                    a, b = prev_first[1].base_start, t.base_start
                    lag = self.cal.count(a, b) - 1 if a and b and b > a else 0
                    TemplateLink.objects.create(pred=prev_first[0], succ=tt, type="SS", lag=lag)
                if j == 0:
                    first = (tt, t)
                prev = tt
            prev_first = first
