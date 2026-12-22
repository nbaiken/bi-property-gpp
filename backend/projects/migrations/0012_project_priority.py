from django.db import migrations, models


def ranks(apps, schema_editor):
    Project = apps.get_model("projects", "Project")
    for i, p in enumerate(Project.objects.order_by("name"), 1):
        Project.objects.filter(pk=p.pk).update(rank=i)


class Migration(migrations.Migration):
    dependencies = [("projects", "0011_roles_are_positions")]

    operations = [
        migrations.AddField("project", "is_priority", models.BooleanField(default=False, verbose_name="Приоритетный")),
        migrations.AddField("project", "rank", models.PositiveIntegerField(default=0)),
        migrations.AlterModelOptions("project", {"ordering": ["-is_priority", "rank", "name"]}),
        migrations.RunPython(ranks, migrations.RunPython.noop),
    ]
