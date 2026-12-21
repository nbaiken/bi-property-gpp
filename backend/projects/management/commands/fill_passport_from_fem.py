"""Заполнение пустых полей паспорта проектов из ФЭМ (frontend/public/data/fem/).

ФЭМ отдаёт фронтенд: на проде — http://frontend/data/fem/ (по умолчанию), локально —
--src http://frontend:3000/data/fem/ или путь к папке. Проект ищется по точному названию
из index.json. Пишутся только пустые поля (--overwrite — перезаписать), только поля,
которые есть у типа проекта. --dry-run показывает, что будет записано, ничего не меняя.

Поля: Площадь (GBA / GLA), Себестоимость (использование средств без налогов и процентов),
Продажи и «Продажи (выручка с НДС)» (поступления), Чистая прибыль, IRR, PP (срок окупаемости
по накопленному денежному потоку).
"""
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from projects import services
from projects.models import Project

NOTE = "по ФЭМ"
NOT_COST = re.compile(r"налог|кпн|ндс|процент", re.I)


def _num(x, digits=1):
    s = f"{x:,.{digits}f}".replace(",", " ").replace(".", ",")
    return s[:-2] if digits and s.endswith(",0") else s


def _bn(mln):
    return f"{_num(mln / 1000)} млрд ₸"


def _years(x):
    n = _num(x)
    if "," in n:
        return f"{n} года"
    i = int(round(x))
    return f"{n} " + ("год" if i % 10 == 1 and i % 100 != 11 else "года" if 2 <= i % 10 <= 4 and not 12 <= i % 100 <= 14 else "лет")


def payback_years(cf):
    """Срок окупаемости в годах: когда накопленный поток впервые выходит из минуса в плюс."""
    per_year = 1 if cf.get("period") == "year" else 4
    acc, was_neg = 0.0, False
    for i, v in enumerate(cf.get("values") or []):
        prev, acc = acc, acc + v
        was_neg = was_neg or acc < 0
        if was_neg and acc >= 0 and prev < 0:
            return (i + (-prev / v if v else 0)) / per_year
    return None


def passport_values(fem):
    """{название поля паспорта: текст} из выгрузки ФЭМ; нет данных — поля нет."""
    k, out = fem.get("kpi") or {}, {}
    if fem.get("gba"):
        out["Площадь"] = f"{_num(fem['gba'], 0)} м²" + (
            f" (GLA: {_num(fem['gla'], 0)} м² · {NOTE})" if fem.get("gla") else f" ({NOTE})")
    cost = sum(i["value"] for i in (fem.get("uses") or {}).get("items", []) if not NOT_COST.search(i["label"]))
    if cost:
        out["Себестоимость"] = f"{_bn(cost)} (без налогов и процентов · {NOTE})"
    if k.get("revenue"):
        out["Продажи"] = f"{_bn(k['revenue'])} ({(k.get('revenue_label') or 'выручка от продаж').lower()} · {NOTE})"
        out["Продажи (выручка с НДС)"] = f"{_bn(k['revenue'])} ({NOTE})"
    if k.get("net_profit") is not None:
        ros = f"рентабельность {_num(k['ros'] * 100)}% · " if k.get("ros") is not None else ""
        out["Чистая прибыль"] = f"{_bn(k['net_profit'])} ({ros}{NOTE})"
    if k.get("irr") is not None:
        out["IRR"] = f"{_num(k['irr'] * 100)}% ({(k.get('irr_label') or 'IRR проекта')} · {NOTE})"
    pp = payback_years(fem.get("cashflow") or {})
    if pp is not None:
        out["PP"] = f"{_years(pp)} (срок окупаемости · {NOTE})"
    return out


class Command(BaseCommand):
    help = "Заполнить пустые поля паспорта проектов из ФЭМ"

    def add_arguments(self, parser):
        parser.add_argument("--src", default="http://frontend/data/fem/", help="URL или папка с index.json")
        parser.add_argument("--dry-run", action="store_true")
        parser.add_argument("--overwrite", action="store_true", help="перезаписать уже заполненные поля")

    def _load(self, src, name):
        try:
            if re.match(r"https?://", src):
                url = src.rstrip("/") + "/" + urllib.parse.quote(name)
                with urllib.request.urlopen(url, timeout=15) as r:
                    return json.load(r)
            return json.loads((Path(src) / name).read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            raise CommandError(f"Не удалось прочитать {name} из {src}: {e}")

    def handle(self, src, dry_run, overwrite, **_):
        for name, file in self._load(src, "index.json").items():
            p = Project.objects.filter(name=name).select_related("project_type").first()
            if not p:
                self.stdout.write(f"— {name}: проекта с таким названием нет, пропущен")
                continue
            fields = {f.label: str(f.id) for f in p.project_type.passport_fields.all()}
            passport, done = dict(p.passport or {}), []
            for label, text in passport_values(self._load(src, file)).items():
                fid = fields.get(label)
                if fid and (overwrite or not (passport.get(fid) or "").strip()):
                    passport[fid] = text
                    done.append(label)
                    self.stdout.write(f"  {name} · {label}: {text}")
            if done and not dry_run:
                p.passport = passport
                p.save(update_fields=["passport"])
                services.log(p, None, "Паспорт заполнен из ФЭМ", ", ".join(done))
            self.stdout.write(f"{'(проверка) ' if dry_run else ''}{name}: заполнено полей — {len(done)}")
