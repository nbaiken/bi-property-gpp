"""Serializers for user management and the current-user endpoint."""
from django.contrib.auth import get_user_model
from rest_framework import serializers

from projects.models import Directorate, Function, Role, fio

User = get_user_model()


class MeSerializer(serializers.ModelSerializer):
    """Read-only view of the currently authenticated user."""

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "username",
            "first_name",
            "last_name",
            "is_staff",
            "is_superuser",
            "is_active",
            "role",
            "function",
            "directorate",
            "middle_name",
            "fio",
            "role_name",
            "perms",
        ]
        read_only_fields = fields

    middle_name = serializers.CharField(source="profile.middle_name", default="")
    fio = serializers.SerializerMethodField()
    role = serializers.CharField(source="profile.role", default=None)
    role_name = serializers.SerializerMethodField()
    perms = serializers.SerializerMethodField()

    def get_fio(self, u):
        return fio(u)

    def get_role_name(self, u):
        from projects.permissions import role_def
        r = role_def(u)
        return r.name if r else None

    def get_perms(self, u):
        from projects.permissions import perms
        return perms(u)
    function = serializers.CharField(source="profile.function.name", default=None)
    directorate = serializers.IntegerField(source="profile.directorate_id", default=None)


class UserSerializer(serializers.ModelSerializer):
    """Admin CRUD on users. Email is the login identifier and must be unique;
    ``username`` is kept in sync with the email (the model still requires it).
    """

    password = serializers.CharField(
        write_only=True, required=False, allow_blank=False, min_length=8
    )

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "first_name",
            "last_name",
            "is_active",
            "is_staff",
            "date_joined",
            "password",
            "role",
            "function",
            "directorate",
            "middle_name",
            "fio",
        ]
        read_only_fields = ["id", "date_joined", "fio"]

    middle_name = serializers.CharField(source="profile.middle_name", required=False, allow_blank=True)
    fio = serializers.SerializerMethodField()

    def get_fio(self, u):
        return fio(u)

    # Профиль (роль, функция, управление) правится вместе с пользователем.
    role = serializers.CharField(source="profile.role", required=False)
    function = serializers.PrimaryKeyRelatedField(
        source="profile.function", queryset=Function.objects.all(), required=False, allow_null=True
    )
    directorate = serializers.PrimaryKeyRelatedField(
        source="profile.directorate", queryset=Directorate.objects.all(), required=False, allow_null=True
    )

    def validate_role(self, value):
        from projects.models import AccessRole
        if not AccessRole.objects.filter(code=value).exists():
            raise serializers.ValidationError("Неизвестная роль.")
        return value

    def _save_profile(self, user, data):
        if data and "role" in data:
            from projects.models import AccessRole
            data["function"] = AccessRole.objects.get(code=data["role"]).function  # должность = роль
        if data:
            for k, v in data.items():
                setattr(user.profile, k, v)
            user.profile.save()

    def validate_email(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Email обязателен.")
        qs = User.objects.filter(email__iexact=value)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("Пользователь с таким email уже существует.")
        return value

    def create(self, validated_data):
        profile = validated_data.pop("profile", None)
        password = validated_data.pop("password", None)
        if not password:
            raise serializers.ValidationError({"password": "Пароль обязателен."})
        email = validated_data["email"]
        user = User(username=email, **validated_data)
        user.set_password(password)
        user.save()
        self._save_profile(user, profile)
        return user

    def update(self, instance, validated_data):
        profile = validated_data.pop("profile", None)
        password = validated_data.pop("password", None)
        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        # Keep username aligned with email.
        if "email" in validated_data:
            instance.username = validated_data["email"]
        if password:
            instance.set_password(password)
        instance.save()
        self._save_profile(instance, profile)
        return instance
