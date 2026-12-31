"""Signal the release controller only after main has published its attestation."""
import hashlib
import hmac
import json
import os
import re
import time
import urllib.error
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def notify(env):
    if env['GITHUB_REF'] != 'refs/heads/main' or env['GITHUB_EVENT_NAME'] != 'push':
        raise ValueError('Expected a push to main')
    url = env['HOOK_URL']
    key = env['HOOK_KEY'].encode()
    if not url.startswith('https://') or len(key) < 32 or not re.fullmatch('[0-9a-f]{40}', env['GITHUB_SHA']):
        raise ValueError('Missing deployment configuration or invalid revision')
    body = json.dumps({'ref': env['GITHUB_REF'], 'after': env['GITHUB_SHA']}).encode()
    sig = hmac.new(key, body, hashlib.sha256).hexdigest()
    opener = urllib.request.build_opener(NoRedirect())
    req = urllib.request.Request(url, data=body, headers={
        'User-Agent': 'Pocket-Travel-Deploy/1.0 (GitHub Actions)',
        'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256='+sig})
    for delay in (0, 8, 24):
        time.sleep(delay)
        try:
            with opener.open(req, timeout=20) as response:
                if response.status == 200:
                    print('Deployment request accepted. Verify rollout status separately.')
                    return
        except urllib.error.HTTPError as exc:
            if exc.code < 500 and exc.code != 429:
                raise SystemExit(f'Deployment request rejected (HTTP {exc.code})') from None
        except (urllib.error.URLError, TimeoutError):
            pass
    raise SystemExit('Deployment controller did not acknowledge the release')


if __name__ == '__main__':
    notify(os.environ)
