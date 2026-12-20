from datetime import date

from django.contrib.auth.models import User
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase

from projects.models import PassportField, ProjectType


class ForTypeTests(TestCase):
    def test_common_and_own_fields(self):
        a, b = ProjectType.objects.create(name="A"), ProjectType.objects.create(name="B")
        common = PassportField.objects.create(label="Площадь")
        own = PassportField.objects.create(label="Кол-во мест", project_type=b)
        self.assertEqual(list(PassportField.for_type(a.id)), [common])
        self.assertEqual(set(PassportField.for_type(b.id)), {common, own})


class MergeMigrationTests(TransactionTestCase):
    """0015: одинаковые у всех типов поля сливаются в общее, значения проектов переносятся."""

    before, after = [("projects", "0014_templates_v2")], [("projects", "0015_common_passport")]

    def migrate(self, target):
        ex = MigrationExecutor(connection)
        ex.loader.build_graph()
        ex.migrate(target)
        return ex.loader.project_state(target).apps

    def tearDown(self):
        self.migrate(MigrationExecutor(connection).loader.graph.leaf_nodes())

    def test_merge(self):
        apps = self.migrate(self.before)
        PT, PF, Project = (apps.get_model("projects", m) for m in ("ProjectType", "PassportField", "Project"))
        Dir, City, U = apps.get_model("projects", "Directorate"), apps.get_model("projects", "City"), apps.get_model("auth", "User")
        city = City.objects.create(name="Астана", directorate=Dir.objects.create(name="Север"))
        u = U.objects.create(username="u")
        a, b = PT.objects.create(name="A"), PT.objects.create(name="B")
        fa, fb = (PF.objects.create(project_type=t, block="Площади", label="Площадь") for t in (a, b))
        only_b = PF.objects.create(project_type=b, block="Школа", label="Кол-во мест")
        pb = Project.objects.create(name="P", project_type=b, city=city, owner=u, start_date=date(2026, 1, 1),
                                    passport={str(fb.id): "1000", str(only_b.id): "600"})

        apps = self.migrate(self.after)
        PF, Project = apps.get_model("projects", "PassportField"), apps.get_model("projects", "Project")
        common = PF.objects.get(label="Площадь")
        self.assertIsNone(common.project_type_id)
        self.assertEqual(common.id, fa.id)
        self.assertEqual(PF.objects.get(id=only_b.id).project_type_id, b.id)
        self.assertEqual(Project.objects.get(id=pb.id).passport, {str(fa.id): "1000", str(only_b.id): "600"})
