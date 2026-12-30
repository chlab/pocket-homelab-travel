CREATE TABLE plans (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
 activity_id INTEGER NOT NULL,
 start_date TEXT NOT NULL,
 end_date TEXT NOT NULL CHECK(end_date>=start_date),
 start_time TEXT NOT NULL DEFAULT '',
 end_time TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL,
 notes TEXT NOT NULL DEFAULT '',
 stages TEXT NOT NULL DEFAULT '[]',
 version INTEGER NOT NULL DEFAULT 1,
 UNIQUE(trip_id,id),
 FOREIGN KEY(trip_id,activity_id) REFERENCES activities(trip_id,id) ON DELETE CASCADE
);
CREATE INDEX plans_dates ON plans(trip_id,start_date,end_date);
CREATE TABLE plan_sources (
 trip_id INTEGER NOT NULL,
 plan_id INTEGER NOT NULL,
 entry_id INTEGER PRIMARY KEY,
 day_offset INTEGER NOT NULL,
 FOREIGN KEY(trip_id,plan_id) REFERENCES plans(trip_id,id) ON DELETE CASCADE,
 FOREIGN KEY(trip_id,entry_id) REFERENCES places(trip_id,id) ON DELETE CASCADE
);
