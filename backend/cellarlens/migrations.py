"""Schema upgrades, tracked with SQLite's own user_version counter."""

from sqlalchemy import Connection, Engine, MetaData, inspect
from sqlalchemy.schema import CreateTable

from .models import Base, Bottle

VERSION = 8


def migrate(engine: Engine) -> None:
    with engine.connect() as db:
        existing = inspect(db).get_table_names()
        version = db.exec_driver_sql("PRAGMA user_version").scalar()
        db.rollback()
        if existing and version < 1:
            _real_cellars(db)
        with_rooms = "rooms" in existing
        if with_rooms and version == 1:
            # Version 2: 3D scans of the room.
            db.exec_driver_sql("ALTER TABLE rooms ADD COLUMN scan_file VARCHAR(64)")
            db.exec_driver_sql("ALTER TABLE rooms ADD COLUMN scanned_at DATETIME")
        if with_rooms and version < 3:
            # Version 3: things standing on the floor.
            db.exec_driver_sql("ALTER TABLE rooms ADD COLUMN decor JSON NOT NULL DEFAULT '[]'")
        if existing and version < 4:
            # Version 4: empty bottles and what wines are worth.
            if version > 0:
                db.exec_driver_sql(
                    "ALTER TABLE bottles ADD COLUMN empty BOOLEAN NOT NULL DEFAULT 0"
                )
            for column in (
                "value_low FLOAT",
                "value_high FLOAT",
                "value_at DATETIME",
                "value_sources JSON NOT NULL DEFAULT '[]'",
            ):
                db.exec_driver_sql(f"ALTER TABLE wines ADD COLUMN {column}")
        if existing and version < 5:
            # Version 5: several cellars.
            db.exec_driver_sql("ALTER TABLE racks ADD COLUMN place VARCHAR(60) NOT NULL DEFAULT ''")
        if existing and version < 6:
            # Version 6: labels cut out of their photo, and look-alikes told apart.
            db.exec_driver_sql("ALTER TABLE wines ADD COLUMN not_same JSON NOT NULL DEFAULT '[]'")
            db.exec_driver_sql("ALTER TABLE photos ADD COLUMN quad JSON")
            db.exec_driver_sql("ALTER TABLE photos ADD COLUMN label_file VARCHAR(64)")
        if existing and version < 7:
            # Version 7: the town of the estate.
            db.exec_driver_sql("ALTER TABLE wines ADD COLUMN town VARCHAR(80) NOT NULL DEFAULT ''")
        if existing and 0 < version < 8:
            # Version 8: labels photographed now and read later.
            db.exec_driver_sql(
                "ALTER TABLE bottles ADD COLUMN reading_id VARCHAR(12) "
                "REFERENCES readings (id) ON DELETE SET NULL"
            )
        Base.metadata.create_all(db)
        db.exec_driver_sql(f"PRAGMA user_version = {VERSION}")
        db.commit()


def _real_cellars(db: Connection) -> None:
    """Version 1: niches, terracotta, and bottles nobody has identified yet."""
    # SQLite cannot make a column nullable, so the table is copied. Foreign keys
    # must be off, or dropping the old table would take the photos with it.
    db.exec_driver_sql("PRAGMA foreign_keys = OFF")
    for column in (
        "material VARCHAR(16) NOT NULL DEFAULT 'wood'",
        "missing JSON NOT NULL DEFAULT '[]'",
        "marker_slots JSON",
    ):
        db.exec_driver_sql(f"ALTER TABLE racks ADD COLUMN {column}")
    copy = MetaData()
    for table in Base.metadata.sorted_tables:
        if table is not Bottle.__table__:
            table.to_metadata(copy)
    db.execute(CreateTable(Bottle.__table__.to_metadata(copy, name="bottles_new")))
    kept = "id, wine_id, rack_id, row, col, added_at, opened_at, rating, tasting_note"
    db.exec_driver_sql(
        f"INSERT INTO bottles_new ({kept}, look, flipped, empty) "
        f"SELECT {kept}, '{{}}', 0, 0 FROM bottles"
    )
    db.exec_driver_sql("DROP TABLE bottles")
    db.exec_driver_sql("ALTER TABLE bottles_new RENAME TO bottles")
    for index in Bottle.__table__.indexes:
        index.create(db)
    db.commit()
    db.exec_driver_sql("PRAGMA foreign_keys = ON")
