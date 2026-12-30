CREATE TABLE activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  details TEXT NOT NULL,
  cover BLOB,
  cover_version INTEGER NOT NULL DEFAULT 0,
  UNIQUE(trip_id,id)
);
CREATE UNIQUE INDEX places_trip_id_id ON places(trip_id,id);
CREATE TABLE activity_places (
  trip_id INTEGER NOT NULL,
  activity_id INTEGER NOT NULL,
  place_id INTEGER NOT NULL,
  PRIMARY KEY(trip_id,activity_id,place_id),
  FOREIGN KEY(trip_id,activity_id) REFERENCES activities(trip_id,id) ON DELETE CASCADE,
  FOREIGN KEY(trip_id,place_id) REFERENCES places(trip_id,id) ON DELETE CASCADE
);
