from django.conf import settings
from django.db import models


class AiUsage(models.Model):
    """How many generations a person has used on one of their own (local) days."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    day = models.DateField()
    used = models.PositiveIntegerField(default=0)

    class Meta:
        constraints = [models.UniqueConstraint("user", "day", name="ai_usage_user_day")]

    def __str__(self):
        return f"{self.user_id} {self.day}: {self.used}"
