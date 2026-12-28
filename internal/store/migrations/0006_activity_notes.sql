-- Keep existing prose first, then one labelled line per former field.
UPDATE activities
SET details = json_remove(json_set(details, '$.notes',
  concat_ws(char(10) || char(10),
    nullif(json_extract(details, '$.notes'), ''),
    (SELECT group_concat(
       CASE key
         WHEN 'grade' THEN 'French grade'
         WHEN 'distance_km' THEN 'Distance (km)'
         WHEN 'ascent_m' THEN 'Ascent (m)'
         WHEN 'rental' THEN 'Rental access'
         ELSE upper(substr(key,1,1)) || replace(substr(key,2),'_',' ')
       END || ': ' || value, char(10) ORDER BY key)
     FROM json_each(details, '$.metadata'))
  )), '$.metadata')
WHERE json_type(details, '$.metadata') IS NOT NULL;
