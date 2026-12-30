-- Rebuild both tables together so dropping the old parent cannot cascade
-- through the imported itinerary rows.
ALTER TABLE plan_sources RENAME TO old_sources;
ALTER TABLE plans RENAME TO old_plans;
CREATE TABLE plans (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
 activity_id INTEGER,
 start_date TEXT NOT NULL,
 end_date TEXT NOT NULL CHECK(end_date>=start_date),
 start_time TEXT NOT NULL DEFAULT '',
 end_time TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL,
 notes TEXT NOT NULL DEFAULT '',
 stages TEXT NOT NULL DEFAULT '[]',
 version INTEGER NOT NULL DEFAULT 1,
 branch_id INTEGER REFERENCES branches(id) ON DELETE CASCADE,
 title TEXT NOT NULL DEFAULT '',
 CHECK ((activity_id IS NULL AND length(trim(title))>0) OR
        (activity_id IS NOT NULL AND title='')),
 UNIQUE(trip_id,id),
 FOREIGN KEY(trip_id,activity_id) REFERENCES activities(trip_id,id) ON DELETE CASCADE
);
INSERT INTO plans SELECT *, '' FROM old_plans;
UPDATE sqlite_sequence SET seq=max(seq,coalesce((SELECT seq FROM sqlite_sequence WHERE name='old_plans'),0)) WHERE name='plans';
CREATE TABLE plan_sources (
 trip_id INTEGER NOT NULL,
 plan_id INTEGER NOT NULL,
 entry_id INTEGER PRIMARY KEY,
 day_offset INTEGER NOT NULL,
 FOREIGN KEY(trip_id,plan_id) REFERENCES plans(trip_id,id) ON DELETE CASCADE,
 FOREIGN KEY(trip_id,entry_id) REFERENCES places(trip_id,id) ON DELETE CASCADE
);
INSERT INTO plan_sources SELECT * FROM old_sources;
DROP TABLE old_sources;
DROP TABLE old_plans;
CREATE INDEX plans_dates ON plans(trip_id,start_date,end_date);
CREATE INDEX plan_branches ON plans(trip_id,branch_id);
