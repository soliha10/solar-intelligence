from logging.config import fileConfig

from alembic import context
from geoalchemy2 import alembic_helpers
from sqlalchemy import create_engine, pool

from app.core.config import get_settings
from app.models import Base

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata

OWNED_TABLES = set(target_metadata.tables)


def include_object(obj, name, type_, reflected, compare_to):  # noqa: ANN001
    # Ignore PostGIS / TIGER geocoder tables that exist in the database but are not ours.
    if type_ == "table" and reflected and name not in OWNED_TABLES:
        return False
    table = getattr(obj, "table", None)
    if type_ in {"index", "column", "unique_constraint", "foreign_key_constraint"} and table is not None:
        if table.name not in OWNED_TABLES:
            return False
    return alembic_helpers.include_object(obj, name, type_, reflected, compare_to)


def get_url() -> str:
    return config.attributes.get("database_url") or get_settings().database_url


def run_migrations_offline() -> None:
    context.configure(url=get_url(), target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connectable = create_engine(get_url(), poolclass=pool.NullPool)
    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            include_object=include_object,
            process_revision_directives=alembic_helpers.writer,
            render_item=alembic_helpers.render_item,
            compare_type=True,
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
