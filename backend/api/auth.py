"""Email-based JWT authentication on top of the built-in User model."""
from django.contrib.auth import authenticate, get_user_model
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

User = get_user_model()


class EmailTokenObtainPairSerializer(TokenObtainPairSerializer):
    """Authenticate by email + password instead of username.

    The project keeps Django's default User model, where ``username`` is the
    USERNAME_FIELD. We resolve the user by (case-insensitive) email and then
    delegate password checking to ``authenticate``.
    """

    username_field = "email"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        # Replace the inherited "username" field with an email field.
        self.fields.pop("username", None)
        self.fields["email"] = serializers.EmailField()
        self.fields["password"] = serializers.CharField(
            write_only=True, style={"input_type": "password"}, trim_whitespace=False
        )

    def validate(self, attrs):
        email = attrs.get("email", "").strip()
        password = attrs.get("password", "")

        user = User.objects.filter(email__iexact=email).first()
        if user is None:
            raise serializers.ValidationError(
                "Неверный email или пароль.", code="authorization"
            )

        authenticated = authenticate(
            request=self.context.get("request"),
            username=user.get_username(),
            password=password,
        )
        if authenticated is None:
            raise serializers.ValidationError(
                "Неверный email или пароль.", code="authorization"
            )
        if not authenticated.is_active:
            raise serializers.ValidationError(
                "Учётная запись отключена.", code="authorization"
            )

        refresh = self.get_token(authenticated)
        return {
            "refresh": str(refresh),
            "access": str(refresh.access_token),
        }
