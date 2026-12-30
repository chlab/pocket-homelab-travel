-- Use only explicit trip-scoped links from the earlier conversion. No matching
-- on a name, a date alone or a guessed geographic location.
CREATE TEMP TABLE imported_days AS
WITH ordered AS (
 SELECT e.trip_id,e.activity_id,e.entry_id,p.name,p.description,p.day_date,p.start_time,p.status,e.keep_place,
   lag(p.day_date) OVER (PARTITION BY e.activity_id ORDER BY p.day_date,p.id) AS previous,
   json_extract(a.details,'$.max_days') AS duration,json_extract(a.details,'$.category') AS category
 FROM activity_entries e JOIN places p ON p.id=e.entry_id
 JOIN activities a ON a.id=e.activity_id
 JOIN trips t ON t.id=e.trip_id
 WHERE p.day_date BETWEEN t.start_date AND t.end_date AND p.day_date<>''
 AND NOT EXISTS (SELECT 1 FROM plan_sources WHERE entry_id=e.entry_id)
), grouped AS (
 SELECT *, sum(CASE WHEN category IN ('hiking','canoeing','kayaking','cycling','camping','excursions')
   AND duration>1 AND date(previous,'+1 day')=day_date THEN 0 ELSE 1 END)
   OVER (PARTITION BY activity_id ORDER BY day_date,entry_id) AS visit
 FROM ordered
), spans AS (
 SELECT *, min(day_date) OVER w AS first, max(day_date) OVER w AS last,
 min(entry_id) OVER w AS anchor FROM grouped WINDOW w AS (PARTITION BY activity_id,visit)
)
SELECT *, CAST(julianday(day_date)-julianday(first) AS INTEGER) AS offset,
 (SELECT coalesce(max(id),0) FROM plans)+dense_rank() OVER (ORDER BY first,anchor) AS plan_id,
 count(*) OVER (PARTITION BY trip_id,day_date) AS on_day
FROM spans;

INSERT INTO plans(id,trip_id,activity_id,start_date,end_date,start_time,status,stages)
SELECT d.plan_id,d.trip_id,d.activity_id,d.first,d.last,
 coalesce(max(CASE WHEN d.offset=0 THEN d.start_time END),''),
 CASE WHEN max(d.status='booked') THEN 'booked'
      WHEN min(d.status='visited') THEN 'completed'
      WHEN min(d.status='skipped') THEN 'cancelled'
      WHEN max(d.name LIKE 'TBC %') THEN 'tentative' ELSE 'scheduled' END,
 json_group_array(json_object('offset',d.offset,'title',d.name,'description',d.description,
 'overnight',coalesce(o.location,''),'routes',json_array(),
 'place_ids',json(CASE WHEN d.keep_place THEN json_array(d.entry_id) ELSE '[]' END))
 ORDER BY d.offset)
FROM imported_days d LEFT JOIN overnights o ON o.trip_id=d.trip_id AND o.night=d.day_date
 AND d.day_date<d.last AND d.on_day=1
GROUP BY d.plan_id;

INSERT INTO plan_sources(trip_id,plan_id,entry_id,day_offset)
SELECT trip_id,plan_id,entry_id,offset FROM imported_days;

-- Only nights now owned by one stage move with that stage. Shared, standalone
-- and return nights remain date-specific overrides.
DELETE FROM overnights WHERE (trip_id,night) IN
 (SELECT trip_id,day_date FROM imported_days WHERE day_date<last AND on_day=1);
DROP TABLE imported_days;
