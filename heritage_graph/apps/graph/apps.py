from django.apps import AppConfig


class GraphConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.graph"
    verbose_name = "Graph / RDF Sync"

    def ready(self) -> None:
        import apps.graph.models  # noqa: F401
        from apps.graph.kg_engine.museum_media import clear_upload_media_index
        from django.db.models.signals import post_delete, post_save

        from apps.graph.kg_engine.graph_cache import mark_graph_changed

        # New or removed uploads must reach the museum without a restart.
        for signal in (post_save, post_delete):
            signal.connect(
                clear_upload_media_index,
                sender="heritage_data.Media",
                dispatch_uid=f"graph-upload-index-{signal is post_save}",
            )
            # The cached kg/graph payload also reads these rows directly from
            # Postgres (images, edge provenance, identity clusters), not only
            # through the store, so their changes must stale it as well.
            for sender in (
                "heritage_data.Media",
                "cidoc_data.HeritageAssertion",
                "cidoc_data.EntityCluster",
            ):
                signal.connect(
                    mark_graph_changed,
                    sender=sender,
                    dispatch_uid=f"graph-cache-{sender}-{signal is post_save}",
                )

