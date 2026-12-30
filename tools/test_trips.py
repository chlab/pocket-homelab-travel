import contextlib
import io
import unittest
from unittest.mock import patch

import trips
from trips_sync import verify


class CliTests(unittest.TestCase):
    def setUp(self):
        self.d = dict(trip=dict(start_date='2027-04-01', end_date='2027-08-01'),
                      activities=[dict(id=1, name='Hike')], plans=[], transport=[], lodging=[],
                      reservations=dict(version=1, items=[]))
        self.visit = dict(activity_id=1, start_date='2027-05-31', end_date='2027-06-04')
        self.args = trips.parse(['--dev', 'plan', '--file', 'example.json'])

    def test_target(self):
        for words in ['plan --file a', '--dev --prod overview', '--prod sync --apply', 'sync --dry-run --apply']:
            with self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()):
                trips.parse(words.split())
        self.assertFalse(trips.parse(['sync']).apply)

    def test_stages(self):
        self.visit['stages'] = [dict(offset=4)]
        self.assertEqual(trips.changes(self.args, self.d, [self.visit])[0]['status'], 'scheduled')
        for offsets in [[5], [-1], [1,1], [2,1]]:
            self.visit['stages'] = [dict(offset=i) for i in offsets]
            with self.assertRaises(ValueError):
                trips.changes(self.args, self.d, [self.visit])

    def test_duplicate_and_version(self):
        with self.assertRaises(ValueError):
            trips.changes(self.args, self.d, [self.visit, self.visit])
        self.d['plans'] = [dict(self.visit, id=1, version=4, status='scheduled')]
        args = trips.parse(['--prod','plans','update','1','--file','plan.json'])
        with self.assertRaises(ValueError):
            trips.changes(args, self.d, [dict(version=3)])
        updated = trips.changes(args, self.d, [dict(version=4, notes='New')])[0]
        self.assertEqual(updated['end_date'], self.visit['end_date'])

    def test_calendar(self):
        self.d['plans'] = [dict(self.visit, branch_id=i) for i in range(2)]
        self.assertEqual(len(trips.calendar(self.d, '2027-06')), 1)
        self.assertFalse(trips.calendar(self.d, '2027-07'))

    def test_dry_run(self):
        self.args.dry_run = True
        with patch.object(trips.Path, 'read_text', return_value=trips.json.dumps(self.visit)):
            self.assertEqual(trips.write(self.args, None, self.d)[0]['activity_id'], 1)

    def test_restore_mismatch(self):
        with self.assertRaises(ValueError):
            verify(dict(trip=dict(role='owner'), plans=[]), [(1, 1)])


if __name__ == '__main__':
    unittest.main()
