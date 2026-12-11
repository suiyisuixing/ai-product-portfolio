"""A source membership lease must still be valid when an async result is published."""

class JobCanceled(RuntimeError):
    """Raised at a safe cooperative cancellation checkpoint."""


class KnowledgeScopeChangedError(JobCanceled):
    """The user withdrew or changed evidence while work was in flight."""


def scope_signature(context, knowledge_base_id):
    with context.database.transaction():
        library = context.knowledge_bases.get(knowledge_base_id, include_deleted=False)
        row = context.database.query_one(
            "SELECT generation FROM knowledge_scope_versions WHERE knowledge_base_id=?",
            (knowledge_base_id,),
        )
        sources = context.knowledge_bases.list_sources(knowledge_base_id, selected_only=True)
        return (
            library.course_id,
            library.active_build_id,
            int(row["generation"]) if row else 0,
            tuple(sorted((item.id, item.source_sha256) for item in sources)),
        )


def require_scope(context, knowledge_base_id, expected):
    try:
        current = scope_signature(context, knowledge_base_id)
    except KeyError as error:
        raise KnowledgeScopeChangedError("资料范围已更改，请在当前范围内重新操作。") from error
    if current != expected:
        raise KnowledgeScopeChangedError("资料范围已更改，请在当前范围内重新操作。")
