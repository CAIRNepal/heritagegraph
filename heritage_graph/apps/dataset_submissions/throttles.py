from rest_framework.throttling import UserRateThrottle


class DatasetUploadThrottle(UserRateThrottle):
    scope = "dataset_upload"


class DatasetValidateThrottle(UserRateThrottle):
    """Validation costs as much CPU as an upload, but people iterate on it."""

    scope = "dataset_validate"
