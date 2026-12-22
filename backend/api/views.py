from django.conf import settings
from django.contrib.auth import get_user_model
from rest_framework import status, viewsets
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAdminUser, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from projects.permissions import CanAdminUsers

from .auth import EmailTokenObtainPairSerializer
from .serializers import MeSerializer, UserSerializer

User = get_user_model()


@api_view(["GET"])
@permission_classes([AllowAny])
def health(request: Request) -> Response:
    """Simple health-check endpoint used by the frontend to verify connectivity."""
    return Response({"status": "ok"})


@api_view(["GET"])
@permission_classes([AllowAny])
def auth_config(request: Request) -> Response:
    """Режим входа для фронта: local (email + пароль) или keycloak."""
    return Response({
        "mode": settings.AUTH_MODE,
        "keycloak": {
            "url": settings.KEYCLOAK_PUBLIC_URL,
            "realm": settings.KEYCLOAK_REALM,
            "clientId": settings.KEYCLOAK_CLIENT_ID,
        } if settings.AUTH_MODE == "keycloak" else None,
    })


def _set_refresh_cookie(response: Response, refresh: str) -> None:
    response.set_cookie(
        key=settings.REFRESH_COOKIE_NAME,
        value=refresh,
        httponly=True,
        secure=settings.REFRESH_COOKIE_SECURE,
        samesite=settings.REFRESH_COOKIE_SAMESITE,
        path=settings.REFRESH_COOKIE_PATH,
        max_age=int(settings.SIMPLE_JWT["REFRESH_TOKEN_LIFETIME"].total_seconds()),
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=settings.REFRESH_COOKIE_NAME,
        path=settings.REFRESH_COOKIE_PATH,
        samesite=settings.REFRESH_COOKIE_SAMESITE,
    )


class LoginView(APIView):
    """Authenticate by email + password.

    Returns the access token in the JSON body and sets the refresh token in an
    httpOnly cookie (never exposed to JS).
    """

    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    def post(self, request: Request) -> Response:
        serializer = EmailTokenObtainPairSerializer(
            data=request.data, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        response = Response({"access": data["access"]})
        _set_refresh_cookie(response, data["refresh"])
        return response


class RefreshView(APIView):
    """Issue a fresh access token using the refresh cookie. Rotates the refresh
    token (the old one is blacklisted) and updates the cookie."""

    permission_classes = [AllowAny]

    def post(self, request: Request) -> Response:
        raw = request.COOKIES.get(settings.REFRESH_COOKIE_NAME)
        if not raw:
            return Response(
                {"detail": "Refresh-токен отсутствует."},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        try:
            refresh = RefreshToken(raw)
            access = str(refresh.access_token)
            # Rotation: blacklist the used token and mint a new refresh.
            if settings.SIMPLE_JWT.get("ROTATE_REFRESH_TOKENS"):
                try:
                    refresh.blacklist()
                except AttributeError:
                    pass
                refresh.set_jti()
                refresh.set_exp()
                refresh.set_iat()
        except TokenError as exc:
            raise InvalidToken(str(exc))

        response = Response({"access": access})
        _set_refresh_cookie(response, str(refresh))
        return response


class LogoutView(APIView):
    """Blacklist the refresh token and clear the cookie."""

    permission_classes = [AllowAny]

    def post(self, request: Request) -> Response:
        raw = request.COOKIES.get(settings.REFRESH_COOKIE_NAME)
        if raw:
            try:
                RefreshToken(raw).blacklist()
            except (TokenError, AttributeError):
                pass
        response = Response(status=status.HTTP_205_RESET_CONTENT)
        _clear_refresh_cookie(response)
        return response


class MeView(APIView):
    """Return the currently authenticated user."""

    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        return Response(MeSerializer(request.user).data)


class UserViewSet(viewsets.ModelViewSet):
    """Admin-only CRUD over users."""

    queryset = User.objects.select_related("profile").order_by("last_name", "first_name")
    serializer_class = UserSerializer
    permission_classes = [CanAdminUsers]

    def perform_destroy(self, instance):
        if instance.pk == self.request.user.pk:
            from rest_framework.exceptions import ValidationError

            raise ValidationError("Нельзя удалить собственную учётную запись.")
        instance.delete()
