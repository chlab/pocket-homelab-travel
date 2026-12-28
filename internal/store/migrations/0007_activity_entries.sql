-- Reuse itinerary rows so converting a visit keeps its date, order, status,
-- coordinates and photo ownership. Only actual locations stay in Places.
CREATE TABLE activity_entries (
  trip_id INTEGER NOT NULL,
  entry_id INTEGER PRIMARY KEY,
  activity_id INTEGER NOT NULL,
  keep_place INTEGER NOT NULL DEFAULT 0 CHECK (keep_place IN (0,1)),
  FOREIGN KEY (trip_id,entry_id) REFERENCES places(trip_id,id) ON DELETE CASCADE,
  FOREIGN KEY (trip_id,activity_id) REFERENCES activities(trip_id,id) ON DELETE CASCADE
);
CREATE INDEX activity_entries_trip ON activity_entries(trip_id,activity_id);
CREATE VIEW activity_only AS SELECT entry_id FROM activity_entries WHERE keep_place=0;

-- Preserve secondary links when a linked place becomes an activity itself.
CREATE TABLE related_activities (
  trip_id INTEGER NOT NULL,
  activity_id INTEGER NOT NULL,
  related_id INTEGER NOT NULL,
  PRIMARY KEY (trip_id,activity_id,related_id),
  CHECK (activity_id <> related_id),
  FOREIGN KEY (trip_id,activity_id) REFERENCES activities(trip_id,id) ON DELETE CASCADE,
  FOREIGN KEY (trip_id,related_id) REFERENCES activities(trip_id,id) ON DELETE CASCADE
);
