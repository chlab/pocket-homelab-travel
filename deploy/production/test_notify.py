import hashlib
import hmac
import json
import unittest
from unittest.mock import patch

import notify


class Hook(unittest.TestCase):
    def setUp(self):
        self.env = dict(GITHUB_REF='refs/heads/main', GITHUB_EVENT_NAME='push',
                        GITHUB_SHA='1'*40, HOOK_URL='https://example.invalid/hook', HOOK_KEY='x'*64)

    @patch('notify.urllib.request.build_opener')
    def test_signed_main(self, opener):
        client = opener.return_value
        client.open.return_value.__enter__.return_value.status = 200
        notify.notify(self.env)
        request = client.open.call_args.args[0]
        self.assertEqual(request.get_header('User-agent'), 'Pocket-Travel-Deploy/1.0 (GitHub Actions)')
        self.assertEqual(json.loads(request.data), {'ref': 'refs/heads/main', 'after': '1'*40})
        self.assertEqual(request.get_header('X-hub-signature-256'),
                         'sha256='+hmac.new(b'x'*64, request.data, hashlib.sha256).hexdigest())

    @patch('notify.urllib.request.build_opener')
    def test_bad_configuration(self, opener):
        for k, v in [('GITHUB_REF', 'refs/heads/dev'), ('GITHUB_EVENT_NAME', 'pull_request'),
                     ('HOOK_KEY', ''), ('HOOK_URL', 'http://example.invalid')]:
            with self.assertRaises(ValueError):
                notify.notify({**self.env, k: v})
        opener.assert_not_called()

    @patch('notify.urllib.request.build_opener')
    def test_rejected(self, opener):
        opener.return_value.open.side_effect = notify.urllib.error.HTTPError('url', 401, '', {}, None)
        with self.assertRaises(SystemExit):
            notify.notify(self.env)
        opener.return_value.open.assert_called_once()
