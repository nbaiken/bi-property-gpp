from django.db import migrations, models
import django.db.models.deletion


def forwards(apps, schema_editor):
    """Поля паспорта, которые одинаково заведены у каждого типа (блок + поле), становятся одним
    общим полем без типа. Значения в паспортах проектов переносятся на общее поле."""
    ProjectType = apps.get_model("projects", "ProjectType")
    PassportField = apps.get_model("projects", "PassportField")
    Project = apps.get_model("projects", "Project")
    all_types = set(ProjectType.objects.values_list("id", flat=True))
    if not all_types:
        return
    groups = {}
    for f in PassportField.objects.exclude(project_type=None).order_by("order", "id"):
        groups.setdefault((f.block.strip(), f.label.strip()), []).append(f)
    remap = {}  # id поля типа → id общего поля
    for fields in groups.values():
        if {f.project_type_id for f in fields} != all_types:
            continue  # поле есть не у всех типов — остаётся у своих типов
        keep, rest = fields[0], fields[1:]
        keep.project_type = None
        keep.save(update_fields=["project_type"])
        for f in rest:
            remap[str(f.id)] = str(keep.id)
    if not remap:
        return
    for p in Project.objects.exclude(passport={}):
        new = dict(p.passport)
        for old, keep in remap.items():
            if old in new:
                v = new.pop(old)
                if v and not new.get(keep):
                    new[keep] = v
        if new != p.passport:
            p.passport = new
            p.save(update_fields=["passport"])
    PassportField.objects.filter(id__in=[int(x) for x in remap]).delete()


def backwards(apps, schema_editor):
    """Общее поле снова копируется в каждый тип (значения проектов — на копию своего типа)."""
    ProjectType = apps.get_model("projects", "ProjectType")
    PassportField = apps.get_model("projects", "PassportField")
    Project = apps.get_model("projects", "Project")
    types = list(ProjectType.objects.order_by("id"))
    for f in PassportField.objects.filter(project_type=None):
        if not types:
            f.delete()
            continue
        copies = {types[0].id: f}
        for t in types[1:]:
            copies[t.id] = PassportField.objects.create(
                project_type=t, block=f.block, label=f.label, kind=f.kind, required=f.required, order=f.order)
        f.project_type = types[0]
        f.save(update_fields=["project_type"])
        for p in Project.objects.exclude(passport={}):
            key = str(f.id)
            if key in p.passport and p.project_type_id != types[0].id:
                p.passport[str(copies[p.project_type_id].id)] = p.passport.pop(key)
                p.save(update_fields=["passport"])


class Migration(migrations.Migration):
    dependencies = [("projects", "0014_templates_v2")]

    operations = [
        migrations.AlterField(
            model_name="passportfield",
            name="project_type",
            field=models.ForeignKey(
                blank=True, null=True, help_text="Пусто — поле есть у всех типов проектов.",
                on_delete=django.db.models.deletion.CASCADE, related_name="passport_fields",
                to="projects.projecttype"),
        ),
        migrations.RunPython(forwards, backwards),
    ]
