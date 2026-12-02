"""Вход через Keycloak (AUTH_MODE=keycloak).

Фронт получает access-токен у Keycloak (keycloak-js) и шлёт его как Bearer.
Здесь токен проверяется по JWKS realm'а, пользователь находится по email (или
создаётся), роль берётся из realm-ролей с теми же кодами, что Role в
projects.models (dev_director, dev_head, ...). Realm-роль "admin" даёт is_staff.
"""
import jwt
from django.conf import settings
from django.contrib.auth import get_user_model
from rest_framework import authentication, exceptions

User = get_user_model()
_jwks = None


def _client():
    global _jwks
    if _jwks is None:
        base = f"{settings.KEYCLOAK_URL}/realms/{settings.KEYCLOAK_REALM}"
        _jwks = jwt.PyJWKClient(f"{base}/protocol/openid-connect/certs", cache_keys=True)
    return _jwks


def _sync_user(claims):
    from projects.models import Role

    email = (claims.get("email") or "").lower()
    if not email:
        raise exceptions.AuthenticationFailed("В токене нет email.")
    user = User.objects.filter(email__iexact=email).first()
    if user is None:
        user = User.objects.create(email=email, username=email)
        user.set_unusable_password()
    roles = set(claims.get("realm_access", {}).get("roles", []))
    user.first_name = claims.get("given_name", user.first_name)
    user.last_name = claims.get("family_name", user.last_name)
    middle = claims.get("middle_name")
    user.is_staff = "admin" in roles
    user.save()
    if middle is not None and user.profile.middle_name != middle:
        user.profile.middle_name = middle
        user.profile.save(update_fields=["middle_name"])
    from projects.models import AccessRole
    role = next((c for c in AccessRole.objects.values_list("code", flat=True) if c in roles), None)
    if role and user.profile.role != role:
        user.profile.role = role
        user.profile.save(update_fields=["role"])
    return user


class KeycloakAuthentication(authentication.BaseAuthentication):
    def authenticate(self, request):
        header = authentication.get_authorization_header(request).decode()
        if not header.startswith("Bearer "):
            return None
        token = header[7:]
        try:
            key = _client().get_signing_key_from_jwt(token).key
            claims = jwt.decode(
                token, key, algorithms=["RS256"],
                issuer=f"{settings.KEYCLOAK_PUBLIC_URL}/realms/{settings.KEYCLOAK_REALM}",
                options={"verify_aud": False},  # access-токен Keycloak несёт aud=account
            )
        except jwt.PyJWTError as e:
            raise exceptions.AuthenticationFailed(f"Неверный токен: {e}")
        if claims.get("azp") != settings.KEYCLOAK_CLIENT_ID:
            raise exceptions.AuthenticationFailed("Токен выдан другому клиенту.")
        return _sync_user(claims), claims

    def authenticate_header(self, request):
        return "Bearer"
