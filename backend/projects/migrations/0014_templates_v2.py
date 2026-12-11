from django.db import migrations, models


def forwards(apps, schema_editor):
    """Копия каждого действующего шаблона как «… · ver. 2» — новые проекты считаются как в MS Project.
    Старые шаблоны и созданные по ним/импортированные проекты не меняются."""
    Template = apps.get_model("projects", "Template")
    TemplatePhase = apps.get_model("projects", "TemplatePhase")
    TemplateTask = apps.get_model("projects", "TemplateTask")
    TemplateLink = apps.get_model("projects", "TemplateLink")
    for src in Template.objects.filter(version=1, is_active=True):
        name = f"{src.name} · ver. 2"
        if Template.objects.filter(name=name, version=2).exists():
            continue
        copy = Template.objects.create(project_type_id=src.project_type_id, name=name, version=2,
                                       is_draft=src.is_draft, is_active=True)
        tmap = {}
        for ph in TemplatePhase.objects.filter(template=src).order_by("order", "id"):
            nph = TemplatePhase.objects.create(template=copy, name=ph.name, group=ph.group,
                                               color=ph.color, order=ph.order)
            for t in TemplateTask.objects.filter(phase=ph).order_by("order", "id"):
                tmap[t.id] = TemplateTask.objects.create(
                    phase=nph, code=t.code, name=t.name, duration=t.duration,
                    function_id=t.function_id, milestone_id=t.milestone_id, order=t.order)
        TemplateLink.objects.bulk_create([
            TemplateLink(pred=tmap[l.pred_id], succ=tmap[l.succ_id], type=l.type, lag=l.lag)
            for l in TemplateLink.objects.filter(succ__phase__template=src)
        ])


class Migration(migrations.Migration):
    dependencies = [("projects", "0013_schedule_v2")]
    operations = [
        migrations.RunPython(forwards, migrations.RunPython.noop),
        # существующие шаблоны остались ver. 1, новые создаются сразу ver. 2
        migrations.AlterField(model_name="template", name="version",
                              field=models.PositiveSmallIntegerField(default=2)),
    ]
