# Converting scheduled activity entries

The upgrade reads explicit activity_entries IDs and never matches names. Unscheduled ideas and independent visits stay intact. Consecutive outdoor stages of a multi-day activity become a visit. Repeat climbing dates stay independent. Unambiguous interior overnights move to the stage. Only the original entries retain their files and visit notes. The source mapping lets schedule edits keep their dates aligned.

1. Take a fresh snapshot with the built-in pocket-travel backup command. Copy the uploads folder and record the running image ID. Keep these outside the repository.
2. For a dry run copy the database as pocket-travel.db and the matching files directory into an empty, isolated data directory. Run the new image on a separate loopback port using that directory. Opening the copy applies the migrations to the copy only.
3. Compare overview payloads. Check all activity IDs, dates, stage order, linked photos and notes, including unscheduled ideas. Combine stage overnights with the remaining overrides and compare by date. Check bookings and transport separately. Restart the copy and verify identical plan IDs and counts.
4. Before deploying, check for intervening edits and take a new backup. Keep the previous image. Start the tested image with the original volume.
5. To roll back, snapshot current changes first. Restore the original backup and files in a fresh directory with the previous image. Verify it separately and reconcile later edits before switching volumes. Never copy an old database over a running instance or mix in its WAL files.
