"""OpenAPI generation for views that declare no serializer."""

from drf_spectacular.openapi import AutoSchema as SpectacularAutoSchema
from drf_spectacular.types import OpenApiTypes


class AutoSchema(SpectacularAutoSchema):
    def _get_serializer(self):
        """Document a plain view as a free-form object instead of leaving it out."""
        declared = ("get_serializer", "get_serializer_class", "serializer_class")
        if not any(hasattr(self.view, name) for name in declared):
            return OpenApiTypes.OBJECT
        return super()._get_serializer()
