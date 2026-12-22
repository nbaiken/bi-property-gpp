"""Поля паспорта становятся общим списком, а тип отмечает, какие из них ему нужны.

Было: каждое поле заведено отдельно у каждого типа (11 полей × 3 типа = 33 строки).
Стало: одно поле «Экономика · IRR» в общем списке и галочки у типов, где оно есть.
Значения в паспортах проектов переносятся на оставшееся поле."""

from django.db import migrations, models


def forwards(apps, schema_editor):
    PassportField = apps.get_model("projects", "PassportField")
    ProjectType = apps.get_model("projects", "ProjectType")
    Project = apps.get_model("projects", "Project")
    groups = {}
    for f in PassportField.objects.order_by("order", "id"):
        groups.setdefault((f.block.strip(), f.label.strip()), []).append(f)
    remap, drop = {}, []
    for fields in groups.values():
        keep = fields[0]
        for f in fields:
            if f.project_type_id:
                ProjectType.objects.get(id=f.project_type_id).passport_fields.add(keep)
            if f.id != keep.id:
                remap[str(f.id)] = str(keep.id)
                drop.append(f.id)
    for p in Project.objects.exclude(passport={}):
        new = {}
        for k, v in p.passport.items():
            k = remap.get(k, k)
            if v or k not in new:
                new[k] = v
        if new != p.passport:
            p.passport = new
            p.save(update_fields=["passport"])
    PassportField.objects.filter(id__in=drop).delete()


def backwards(apps, schema_editor):
    """Снова копия поля у каждого типа; значения проектов — на копию своего типа."""
    PassportField = apps.get_model("projects", "PassportField")
    ProjectType = apps.get_model("projects", "ProjectType")
    Project = apps.get_model("projects", "Project")
    copies = {}  # (id поля, id типа) → id копии
    for f in list(PassportField.objects.all()):
        types = list(ProjectType.objects.filter(passport_fields=f).order_by("id"))
        if not types:
            f.delete()
            continue
        f.project_type_id = types[0].id
        f.save(update_fields=["project_type"])
        copies[(f.id, types[0].id)] = f.id
        for t in types[1:]:
            c = PassportField.objects.create(project_type=t, block=f.block, label=f.label,
                                             kind=f.kind, required=f.required, order=f.order)
            copies[(f.id, t.id)] = c.id
    for p in Project.objects.exclude(passport={}):
        new = {}
        for k, v in p.passport.items():
            c = copies.get((int(k), p.project_type_id)) if k.isdigit() else None
            if c:
                new[str(c)] = v
        if new != p.passport:
            p.passport = new
            p.save(update_fields=["passport"])


class Migration(migrations.Migration):
    dependencies = [("projects", "0014_templates_v2")]

    operations = [
        migrations.AlterField(
            model_name="passportfield", name="project_type",
            field=models.ForeignKey(null=True, blank=True, on_delete=models.CASCADE,
                                    related_name="+", to="projects.projecttype"),
        ),
        migrations.AddField(
            model_name="projecttype", name="passport_fields",
            field=models.ManyToManyField(
                blank=True, related_name="project_types", to="projects.passportfield",
                help_text="Какие поля из общего списка есть в паспорте проектов этого типа."),
        ),
        migrations.RunPython(forwards, backwards),
        migrations.RemoveField(model_name="passportfield", name="project_type"),
    ]
