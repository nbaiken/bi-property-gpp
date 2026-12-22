from django.db import migrations, models
import django.db.models.deletion


def forwards(apps, schema_editor):
    """Роли = должности: у каждой роли своя функция, «Исполнитель» и пустые роли уходят."""
    from projects.rbac import MINIMUM, POSITION_PERMS
    AccessRole = apps.get_model("projects", "AccessRole")
    Function = apps.get_model("projects", "Function")
    Profile = apps.get_model("projects", "Profile")
    gone = {"executor"} | {r.code for r in AccessRole.objects.filter(is_system=False, name="Новая роль")}
    executor = AccessRole.objects.filter(code="executor").first()
    perms = executor.permissions if executor else {**MINIMUM, **POSITION_PERMS}
    for r in AccessRole.objects.exclude(code__in=gone):
        r.function = Function.objects.get_or_create(name=r.name)[0]
        r.save(update_fields=["function"])
    n = AccessRole.objects.count()
    for f in Function.objects.filter(access_role__isnull=True):
        n += 1
        AccessRole.objects.create(code=f"fn-{f.id}", name=f.name, function=f, order=n, permissions=perms)
    by_fn = {r.function_id: r for r in AccessRole.objects.exclude(code__in=gone)}
    roles = {r.code: r for r in by_fn.values()}
    for p in Profile.objects.all():
        if p.role not in roles:
            p.role = by_fn[p.function_id].code if p.function_id in by_fn else "dev_manager"
        p.function_id = roles[p.role].function_id
        p.save(update_fields=["role", "function"])
    AccessRole.objects.filter(code__in=gone).delete()


class Migration(migrations.Migration):
    dependencies = [("projects", "0010_access_roles")]

    operations = [
        migrations.AddField(
            model_name="accessrole", name="function",
            field=models.OneToOneField(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL,
                                       related_name="access_role", to="projects.function"),
        ),
        migrations.AlterField(model_name="profile", name="role", field=models.CharField(default="dev_manager", max_length=40)),
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
