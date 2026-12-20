from datetime import date

from django.contrib.auth.models import User
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase
from rest_framework.test import APIClient

from projects.models import PassportField, ProjectType


class TypeApiTests(TestCase):
    def setUp(self):
        self.c = APIClient()
        self.c.force_authenticate(User.objects.create(username="admin", is_staff=True, is_superuser=True))

    def test_new_type_gets_fields_common_to_all_types(self):
        area, irr, seats = (PassportField.objects.create(label=x) for x in ("Площадь", "IRR", "Кол-во мест"))
        a, b = ProjectType.objects.create(name="A"), ProjectType.objects.create(name="B")
        a.passport_fields.set([area, irr])
        b.passport_fields.set([area, seats])
        r = self.c.post("/api/project-types/", {"name": "Школа"}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.data["passport_fields"], [area.id])

    def test_toggle_fields_and_counts(self):
        f = PassportField.objects.create(label="Площадь")
        t = ProjectType.objects.create(name="A")
        r = self.c.patch(f"/api/project-types/{t.id}/", {"passport_fields": [f.id]}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        row = self.c.get("/api/project-types/").data[0]
        self.assertEqual((row["passport_fields"], row["template_count"], row["project_count"]), ([f.id], 0, 0))
        self.assertEqual(self.c.get("/api/passport-fields/").data[0]["project_types"], [t.id])


class LibraryMigrationTests(TransactionTestCase):
    """0015: одинаковые поля у разных типов сливаются в одно, значения проектов переносятся."""

    before, after = [("projects", "0014_templates_v2")], [("projects", "0015_passport_library")]

    def migrate(self, target):
        ex = MigrationExecutor(connection)
        ex.loader.build_graph()
        ex.migrate(target)
        return ex.loader.project_state(target).apps

    def tearDown(self):
        self.migrate(MigrationExecutor(connection).loader.graph.leaf_nodes())

    def test_merge_and_back(self):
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
        PT, PF, Project = (apps.get_model("projects", m) for m in ("ProjectType", "PassportField", "Project"))
        self.assertEqual(PF.objects.count(), 2)
        self.assertEqual(set(PT.objects.get(id=a.id).passport_fields.values_list("id", flat=True)), {fa.id})
        self.assertEqual(set(PT.objects.get(id=b.id).passport_fields.values_list("id", flat=True)), {fa.id, only_b.id})
        self.assertEqual(Project.objects.get(id=pb.id).passport, {str(fa.id): "1000", str(only_b.id): "600"})

        apps = self.migrate(self.before)
        PF, Project = apps.get_model("projects", "PassportField"), apps.get_model("projects", "Project")
        self.assertEqual(PF.objects.count(), 3)
        own = PF.objects.get(project_type_id=b.id, label="Площадь")
        self.assertEqual(Project.objects.get(id=pb.id).passport, {str(own.id): "1000", str(only_b.id): "600"})
