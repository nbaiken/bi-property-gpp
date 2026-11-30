"""Create (or report) an admin superuser non-interactively.

Reads ADMIN_EMAIL / ADMIN_PASSWORD from the environment or accepts --email /
--password. Idempotent: if a user with the email already exists it is left
untouched. Handy for docker-based bootstrap; the built-in ``createsuperuser``
remains available for interactive use.
"""
import os

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

User = get_user_model()


class Command(BaseCommand):
    help = "Create an admin superuser non-interactively (idempotent)."

    def add_arguments(self, parser):
        parser.add_argument("--email", default=os.environ.get("ADMIN_EMAIL"))
        parser.add_argument("--password", default=os.environ.get("ADMIN_PASSWORD"))

    def handle(self, *args, **options):
        email = (options.get("email") or "").strip()
        password = options.get("password")

        if not email or not password:
            raise CommandError(
                "Укажите email и пароль через --email/--password "
                "или переменные ADMIN_EMAIL/ADMIN_PASSWORD."
            )

        if User.objects.filter(email__iexact=email).exists():
            self.stdout.write(
                self.style.WARNING(f"Пользователь {email} уже существует — пропускаю.")
            )
            return

        User.objects.create_superuser(username=email, email=email, password=password)
        self.stdout.write(self.style.SUCCESS(f"Админ {email} создан."))
