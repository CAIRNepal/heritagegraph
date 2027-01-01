"""Reviewer workflow rules. The review views call these; nothing here is a view."""

from django.utils.translation import gettext_lazy as _
from rest_framework import status
from rest_framework.exceptions import APIException


class Refused(APIException):
    """The action is valid in general but not for the record as it stands."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = _("This action is not possible for the record as it stands.")
    default_code = "refused"
