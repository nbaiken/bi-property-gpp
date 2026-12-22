"""python manage.py export_xlsx /tmp/out → «Сроки проектов.xlsx», «Шаблоны ГПР.xlsx»."""
from pathlib import Path

from django.core.management.base import BaseCommand

from projects.excel import projects_workbook, templates_workbook
from projects.models import Project


class Command(BaseCommand):
    def add_arguments(self, parser):
        parser.add_argument("out")

    def handle(self, *args, out, **o):
        out = Path(out)
        out.mkdir(parents=True, exist_ok=True)
        projects_workbook(Project.objects.exclude(status="archived")).save(out / "Сроки проектов.xlsx")
        templates_workbook().save(out / "Шаблоны ГПР.xlsx")
        self.stdout.write(f"Готово: {out}")
