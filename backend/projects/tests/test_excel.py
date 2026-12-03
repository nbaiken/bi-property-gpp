from io import BytesIO

from django.test import TestCase

from projects.excel import import_templates, parse_deps, templates_workbook
from projects.models import Function, ProjectType, Template, TemplateLink, TemplatePhase, TemplateTask


def to_file(wb):
    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


class TemplateExcelTests(TestCase):
    def setUp(self):
        self.type = ProjectType.objects.create(name="Продажа")
        Function.objects.create(name="ГИП")
        self.tpl = Template.objects.create(project_type=self.type, name="Продажа — база")
        ph = TemplatePhase.objects.create(template=self.tpl, name="Сбор ИРД", group="ИРД", order=0)
        self.a = TemplateTask.objects.create(phase=ph, code="IRD-01", name="Топосъёмка", duration=5, order=0)
        self.b = TemplateTask.objects.create(phase=ph, code="IRD-02", name="Геология", duration=10, order=1)
        TemplateLink.objects.create(pred=self.a, succ=self.b, type="SS", lag=3)

    def test_parse_deps(self):
        self.assertEqual(parse_deps("PRE-01; PRE-02 SS +10; PRE-03 -3"),
                         [("PRE-01", "FS", 0), ("PRE-02", "SS", 10), ("PRE-03", "FS", -3)])
        self.assertIsNone(parse_deps("PRE-01 потом"))

    def test_roundtrip_without_changes_changes_nothing(self):
        res = import_templates(to_file(templates_workbook()))
        self.assertEqual(res["errors"], [])
        self.assertEqual([(t["added"], t["updated"], t["deleted"]) for t in res["templates"]], [(0, 0, 0)])
        link = TemplateLink.objects.get()
        self.assertEqual((link.pred_id, link.succ_id, link.type, link.lag), (self.a.id, self.b.id, "SS", 3))

    def test_each_template_on_own_sheet(self):
        tpl2 = Template.objects.create(project_type=self.type, name="Продажа: [мини]")
        ph = TemplatePhase.objects.create(template=tpl2, name="Старт", order=0)
        TemplateTask.objects.create(phase=ph, code="S-1", name="Старт", duration=1, order=0)
        wb = templates_workbook()
        self.assertEqual(wb.sheetnames, ["Инструкция", "Продажа — база", "Продажа   мини", "Справочники"])
        wb["Продажа   мини"]["G2"] = 4
        res = import_templates(to_file(wb))
        self.assertEqual(res["errors"], [])
        self.assertEqual(sorted((t["updated"]) for t in res["templates"]), [0, 1])
        wb["Продажа   мини"]["G2"] = "x"
        self.assertTrue(any("Лист «Продажа   мини», строка 2" in e for e in import_templates(to_file(wb))["errors"]))

    def test_edits_apply_and_dry_run_does_not(self):
        wb = templates_workbook()
        ws = wb.worksheets[1]
        ws["G3"] = 15                    # длительность IRD-02
        ws["J3"] = "IRD-01 -2"           # связь: после окончания с нахлёстом
        ws.append(["Продажа — база", "Продажа", "Сбор ИРД", "ИРД", "IRD-03", "ТУ", 7, "ГИП", "", "IRD-02", None])
        f = to_file(wb)
        dry = import_templates(f, dry_run=True)
        self.assertEqual((dry["templates"][0]["added"], dry["applied"]), (1, False))
        self.assertEqual(TemplateTask.objects.count(), 2)  # проверка ничего не записала
        f.seek(0)
        res = import_templates(f)
        t = res["templates"][0]
        self.assertEqual((t["added"], t["updated"], t["deleted"]), (1, 1, 0))
        self.b.refresh_from_db()
        self.assertEqual(self.b.duration, 15)
        self.assertEqual(TemplateLink.objects.get(succ=self.b).lag, -2)
        self.assertTrue(TemplateLink.objects.filter(succ__code="IRD-03", pred=self.b).exists())

    def test_deleted_row_removes_task_and_new_template_is_created(self):
        wb = templates_workbook()
        ws = wb.worksheets[1]
        ws.delete_rows(3)  # IRD-02
        ws.append(["Новый шаблон", "Продажа", "Фаза 1", "", "N-1", "Первая", 3, "", "", "", None])
        res = import_templates(to_file(wb))
        self.assertEqual(res["errors"], [])
        self.assertFalse(TemplateTask.objects.filter(id=self.b.id).exists())
        self.assertTrue(Template.objects.filter(name="Новый шаблон").exists())

    def test_errors_change_nothing(self):
        wb = templates_workbook()
        ws = wb.worksheets[1]
        ws["G2"] = "пять"
        ws["J2"] = "IRD-02"  # вместе с IRD-02 ← IRD-01 дало бы цикл, но сначала ошибка длительности
        ws["J3"] = "NOPE-1"
        res = import_templates(to_file(wb))
        self.assertTrue(any("длительность" in e for e in res["errors"]))
        self.assertTrue(any("NOPE-1" in e for e in res["errors"]))
        self.a.refresh_from_db()
        self.assertEqual(self.a.duration, 5)

    def test_cycle_is_reported(self):
        wb = templates_workbook()
        wb.worksheets[1]["J2"] = "IRD-02"
        res = import_templates(to_file(wb))
        self.assertTrue(any("цикл" in e for e in res["errors"]))
        self.assertEqual(TemplateLink.objects.count(), 1)  # связи не тронуты
