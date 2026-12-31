ALTER TABLE trip_notes ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
DROP INDEX trip_notes_trip;
CREATE INDEX trip_notes_trip ON trip_notes(trip_id, sort_order, id DESC);
