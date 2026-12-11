"""Общие помощники вьюх: разбор дат из запроса, выдача xlsx, базовый CRUD справочника."""
from datetime import date

from django.contrib.auth import get_user_model
from django.http import HttpResponse
from rest_framework import viewsets
from rest_framework.exceptions import ValidationError

from .. import permissions as perm

User = get_user_model()




def _date(v, field):
    if v in (None, ""):
        return None
    try:
        return date.fromisoformat(str(v)[:10])
    except ValueError:
        raise ValidationError({field: "Неверная дата."})


# --- Справочники (читать всем, менять админу) ------------------------------------


def _xlsx_response(wb, filename):
    from io import BytesIO
    from urllib.parse import quote

    buf = BytesIO()
    wb.save(buf)
    resp = HttpResponse(buf.getvalue(), content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    resp["Content-Disposition"] = f"attachment; filename*=UTF-8''{quote(filename)}"
    return resp


class _Catalog(viewsets.ModelViewSet):
    permission_classes = [perm.IsStaffOrReadOnly]
