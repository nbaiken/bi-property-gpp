"""Создать S3 bucket, если его нет (локальный RustFS; в бою bucket обычно есть)."""
import time

from django.conf import settings
from django.core.files.storage import default_storage
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = "Создаёт S3 bucket при необходимости."

    def handle(self, *args, **o):
        if not settings.S3_BUCKET:
            self.stdout.write("S3 не настроен — файлы хранятся локально.")
            return
        client = default_storage.connection.meta.client
        for attempt in range(30):  # хранилище может подниматься дольше бэкенда
            try:
                existing = {b["Name"] for b in client.list_buckets().get("Buckets", [])}
                if settings.S3_BUCKET not in existing:
                    client.create_bucket(Bucket=settings.S3_BUCKET)
                    self.stdout.write(self.style.SUCCESS(f"Bucket {settings.S3_BUCKET} создан."))
                return
            except Exception as e:  # noqa: BLE001
                if attempt == 29:
                    raise
                self.stdout.write(f"S3 недоступен ({e.__class__.__name__}), жду…")
                time.sleep(2)
