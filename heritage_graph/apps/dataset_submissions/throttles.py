from rest_framework.throttling import UserRateThrottle


class DatasetUploadThrottle(UserRateThrottle):
    scope = "dataset_upload"
