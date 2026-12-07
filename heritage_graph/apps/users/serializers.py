import re

from django.contrib.auth import get_user_model
from rest_framework import serializers

User = get_user_model()

USERNAME_RE = re.compile(r"^[a-zA-Z0-9_-]+$")
USERNAME_MIN = 3
USERNAME_MAX = 30
# Names that would impersonate the platform or collide with routes/system users.
RESERVED_USERNAMES = frozenset(
    {
        "admin",
        "administrator",
        "root",
        "system",
        "support",
        "staff",
        "moderator",
        "heritagegraph",
        "cair-nepal",
        "api",
        "null",
        "none",
        "anonymous",
    }
)


def check_username(value, exclude_pk=None) -> tuple[str, str | None]:
    """Normalise a candidate username and say why it can't be used.

    Returns ``(normalised, error)``; ``error`` is None when it is available.
    Uniqueness is case-insensitive, so "Alice" and "alice" cannot coexist.
    """
    value = (value or "").strip().lower()
    if not value:
        return value, "Username cannot be empty."
    if len(value) < USERNAME_MIN:
        return value, f"Username must be at least {USERNAME_MIN} characters."
    if len(value) > USERNAME_MAX:
        return value, f"Username must be at most {USERNAME_MAX} characters."
    if not USERNAME_RE.match(value):
        return (
            value,
            "Username can only contain letters, numbers, underscores, and dashes.",
        )
    if value in RESERVED_USERNAMES:
        return value, "That username is reserved."
    qs = User.objects.filter(username__iexact=value)
    if exclude_pk is not None:
        qs = qs.exclude(pk=exclude_pk)
    if qs.exists():
        return value, "Username already taken."
    return value, None


class UpdateUsernameSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["username", "username_chosen"]
        read_only_fields = ["username_chosen"]
        # Uniqueness is enforced (case-insensitively) in validate_username.
        extra_kwargs = {"username": {"validators": []}}

    def validate_username(self, value):
        current = self.instance.username
        # Keeping the current name (e.g. "keep my suggested username") is always
        # allowed, even for legacy names that wouldn't pass today's format rules.
        if (value or "").strip() == current:
            return current
        value, error = check_username(value, exclude_pk=self.instance.pk)
        if error:
            raise serializers.ValidationError(error)
        return value

    def update(self, instance, validated_data):
        instance.username = validated_data["username"]
        instance.username_chosen = True
        instance.save(update_fields=["username", "username_chosen"])
        return instance
