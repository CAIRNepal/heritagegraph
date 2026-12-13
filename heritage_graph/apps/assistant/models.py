import uuid

from django.db import models


class AssistantSwitch(models.Model):
    """Durable copy of the assistant kill switch (one row, see ``guard``).

    The cache is read on every request; this row survives a cache flush and is
    what the management command and the admin edit.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    enabled = models.BooleanField(default=True)
    anonymous_enabled = models.BooleanField(
        default=True,
        help_text="Turn off to keep the assistant for signed-in users only.",
    )
    reason = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "assistant_switch"
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return "assistant on" if self.enabled else "assistant off"
