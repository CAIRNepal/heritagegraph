from apps.stories import maintenance
from celery import shared_task


@shared_task
def refresh_stories() -> dict:
    r = maintenance.refresh_stories()
    return {"checked": r.checked, "stale": r.stale, "withdrawn": r.withdrawn}


@shared_task
def pretell_stories(limit: int = 20) -> int:
    return maintenance.pretell(limit)
