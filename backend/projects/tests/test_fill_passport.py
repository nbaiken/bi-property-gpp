"""Заполнение паспорта из ФЭМ: формат значений и запись только в пустые поля."""
import json
import tempfile
from io import StringIO
from pathlib import Path

from django.core.management import call_command
from django.test import TestCase

from projects.management.commands.fill_passport_from_fem import passport_values, payback_years
from datetime import date

from django.contrib.auth.models import User

from projects.models import City, Directorate, PassportField, Project, ProjectType

FEM = {
    "gba": 60000, "gla": 40000,
    "kpi": {"revenue": 100706.7, "net_profit": 14556.3, "ros": 0.168, "irr": 0.1829, "irr_label": "IRR проекта"},
    "uses": {"items": [{"label": "СМР БЦ", "value": 74500}, {"label": "КПН + НДС", "value": 6550},
                       {"label": "Земля", "value": 2800}, {"label": "Проценты по кредиту", "value": 100}]},
    "cashflow": {"period": "year", "labels": ["2026", "2027"], "values": [-4350, 18906]},
}


class FillPassportTests(TestCase):
    def test_values(self):
        v = passport_values(FEM)
        self.assertEqual(v["Площадь"], "60 000 м² (GLA: 40 000 м² · по ФЭМ)")
        self.assertEqual(v["Себестоимость"], "77,3 млрд ₸ (без налогов и процентов · по ФЭМ)")
        self.assertEqual(v["Чистая прибыль"], "14,6 млрд ₸ (рентабельность 16,8% · по ФЭМ)")
        self.assertEqual(v["IRR"], "18,3% (IRR проекта · по ФЭМ)")
        self.assertEqual(v["PP"], "1,2 года (срок окупаемости · по ФЭМ)")

    def test_payback(self):
        self.assertAlmostEqual(payback_years({"period": "quarter", "values": [-4, 2, 2, 1]}), 0.75)
        self.assertIsNone(payback_years({"period": "year", "values": [-5, 1, 1]}))
        self.assertEqual(passport_values({"cashflow": {"period": "year", "values": [-11] + [1] * 11}})["PP"],
                         "12 лет (срок окупаемости · по ФЭМ)")

    def test_fills_only_empty_fields(self):
        t = ProjectType.objects.create(name="Продажа")
        area = PassportField.objects.create(block="Площади", label="Площадь")
        irr = PassportField.objects.create(block="Экономика", label="IRR")
        PassportField.objects.create(block="Экономика", label="PP")  # не у типа — не пишется
        t.passport_fields.set([area, irr])
        city = City.objects.create(name="Астана", directorate=Directorate.objects.create(name="Север"))
        p = Project.objects.create(name="БЦ Тест", project_type=t, city=city, owner=User.objects.create(username="u"),
                                   start_date=date(2026, 1, 1),
                                   passport={str(irr.id): "24% (вручную)"})
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "index.json").write_text(json.dumps({"БЦ Тест": "t.json", "Нет такого": "x.json"}), encoding="utf-8")
            (Path(d) / "t.json").write_text(json.dumps(FEM), encoding="utf-8")
            call_command("fill_passport_from_fem", src=d, dry_run=True, stdout=StringIO())
            p.refresh_from_db()
            self.assertEqual(p.passport, {str(irr.id): "24% (вручную)"})
            call_command("fill_passport_from_fem", src=d, stdout=StringIO())
        p.refresh_from_db()
        self.assertEqual(p.passport, {str(irr.id): "24% (вручную)", str(area.id): "60 000 м² (GLA: 40 000 м² · по ФЭМ)"})
