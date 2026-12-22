import shutil
import tempfile
from datetime import date

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase, override_settings
from rest_framework.test import APIClient

from projects.models import City, Directorate, Project, ProjectPhoto, ProjectType, Role
from projects.tests.test_escalations import mk

MEDIA = tempfile.mkdtemp()
GIF = (b"GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04\x01\x00\x00\x00\x00"
       b",\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;")


def img(name="a.gif"):
    return SimpleUploadedFile(name, GIF, content_type="image/gif")


@override_settings(MEDIA_ROOT=MEDIA, STORAGES={"default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
                                              "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"}})
class GalleryAndLocationTests(TestCase):
    """Галерея фото проекта и отметка на карте."""

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        city = City.objects.create(name="Астана", directorate=Directorate.objects.create(name="Север"))
        self.owner = mk("o@x", Role.DEV_HEAD)
        self.stranger = mk("s@x", Role.EXECUTOR)
        self.p = Project.objects.create(name="P", project_type=ProjectType.objects.create(name="Продажа"), city=city,
                                        owner=self.owner, start_date=date(2026, 12, 7), status=Project.Status.ACTIVE)
        self.c = APIClient()
        self.c.force_authenticate(self.owner)

    def test_upload_many_cover_and_delete(self):
        r = self.c.post(f"/api/projects/{self.p.id}/photos/", {"file": [img("1.gif"), img("2.gif")]}, format="multipart")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(len(r.data), 2)
        second = r.data[1]["id"]
        r = self.c.post(f"/api/project-photos/{second}/cover/")
        self.assertEqual(r.data[0]["id"], second)  # обложка — первая
        self.assertEqual(self.c.get(f"/api/projects/{self.p.id}/photo/").status_code, 200)
        r = self.c.patch(f"/api/project-photos/{second}/", {"caption": "Вид с юга", "taken_at": "2026-12-01"}, format="json")
        self.assertEqual((r.status_code, r.data["caption"]), (200, "Вид с юга"))
        self.assertEqual(self.c.delete(f"/api/project-photos/{second}/").status_code, 204)
        self.assertEqual(self.c.get(f"/api/projects/{self.p.id}/").data["photos"].__len__(), 1)

    def test_rejects_non_images_and_outsiders(self):
        bad = SimpleUploadedFile("a.pdf", b"%PDF", content_type="application/pdf")
        self.assertEqual(self.c.post(f"/api/projects/{self.p.id}/photos/", {"file": bad}, format="multipart").status_code, 400)
        ph = ProjectPhoto.objects.create(project=self.p, file=img())
        other = APIClient()
        other.force_authenticate(self.stranger)
        self.assertIn(other.post(f"/api/projects/{self.p.id}/photos/", {"file": img()}, format="multipart").status_code, (403, 404))
        self.assertIn(other.delete(f"/api/project-photos/{ph.id}/").status_code, (403, 404))
        self.assertTrue(ProjectPhoto.objects.filter(pk=ph.pk).exists())

    def test_location(self):
        r = self.c.patch(f"/api/projects/{self.p.id}/", {"latitude": "51.089", "longitude": "71.4168", "address": "EXPO"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((str(r.data["latitude"]), r.data["address"]), ("51.089000", "EXPO"))
        self.assertEqual(self.c.patch(f"/api/projects/{self.p.id}/", {"latitude": None}, format="json").status_code, 400)
        self.assertEqual(self.c.patch(f"/api/projects/{self.p.id}/", {"latitude": "95", "longitude": "1"}, format="json").status_code, 400)
        r = self.c.patch(f"/api/projects/{self.p.id}/", {"latitude": None, "longitude": None}, format="json")
        self.assertIsNone(r.data["latitude"])


class PhotoMigrationTests(TransactionTestCase):
    """0016: старое одиночное фото становится обложкой галереи."""

    def migrate(self, target):
        ex = MigrationExecutor(connection)
        ex.loader.build_graph()
        ex.migrate(target)
        return ex.loader.project_state(target).apps

    def tearDown(self):
        self.migrate(MigrationExecutor(connection).loader.graph.leaf_nodes())

    def test_single_photo_moves_to_gallery(self):
        apps = self.migrate([("projects", "0015_passport_library")])
        PT, Project = apps.get_model("projects", "ProjectType"), apps.get_model("projects", "Project")
        Dir, City, U = apps.get_model("projects", "Directorate"), apps.get_model("projects", "City"), apps.get_model("auth", "User")
        city = City.objects.create(name="Астана", directorate=Dir.objects.create(name="Север"))
        kw = dict(project_type=PT.objects.create(name="A"), city=city, owner=U.objects.create(username="u"), start_date=date(2026, 1, 1))
        with_photo = Project.objects.create(name="P", photo="photos/P01.jpg", **kw)
        Project.objects.create(name="Q", **kw)
        apps = self.migrate([("projects", "0016_project_photos_location")])
        Photo = apps.get_model("projects", "ProjectPhoto")
        self.assertEqual(list(Photo.objects.values_list("project_id", "file")), [(with_photo.id, "photos/P01.jpg")])
