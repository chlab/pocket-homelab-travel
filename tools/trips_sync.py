"""One-way Canada restore. Never send a mutation to the production server."""
import concurrent.futures
import contextlib
import fcntl
import json
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess as sp
import sys
import tarfile
import tempfile
import uuid

CONTAINER = 'canada-calendar'
VOLUME = 'canada-calendar-data'
DB = 'pocket-travel.db'
BACKUP = Path.home() / 'dev/canada-trip-trials/backup-dev.sh'


def require(ok, why):
    if not ok:
        raise ValueError(why)


def docker(*args, **kw):
    return sp.check_output(['docker', *args], **kw).decode().strip()


def target():
    meta = json.loads(docker('inspect', CONTAINER))[0]
    bindings = meta['HostConfig']['PortBindings']
    require(meta['State']['Running'] and 'AUTH_MODE=none' in meta['Config']['Env']
            and 'DATA_DIR=/data' in meta['Config']['Env']
            and bindings == {'8080/tcp': [{'HostIp': '127.0.0.1', 'HostPort': '18028'}]}
            and [(m.get('Name'), m['Destination']) for m in meta['Mounts']] == [(VOLUME, '/data')],
            'Unexpected dev container, port or data volume')
    return meta['Id'], meta['Image']


def download(api, endpoint, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with api.raw(endpoint) as response, path.open('xb') as out:
        shutil.copyfileobj(response, out)
        size = response.headers.get('Content-Length')
        require(out.tell() > 0 and (not size or out.tell() == int(size)), f'Incomplete {endpoint}')


def check(db):
    require(db.execute('pragma integrity_check').fetchall() == [('ok',)], 'SQLite integrity check failed')
    require(not db.execute('pragma foreign_key_check').fetchone(), 'Broken foreign keys')
    require(db.execute('select id,owner_id from trips').fetchall() == [(1, 1)]
            and db.execute('select id from users').fetchall() == [(1,)], 'Expected single-user Canada setup')


def uploads(db):
    # The current place cover is also present in place_photos.
    paths = {}
    for table, col, endpoint in [
        ('trips', 'cover_path', 'cover'), ('lodging', 'image_path', 'lodging/{}/image'),
        ('places', 'image_path', 'places/{}/image'), ('documents', 'filename', 'documents/{}/file'),
        ('place_photos', 'path', 'places/photos/{}')]:
        for ident, rel in db.execute(f"select id,{col} from {table} where {col} != ''"):
            require(re.fullmatch(r'1/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)?', rel),
                    'Unexpected upload path in snapshot')
            paths[rel] = '/trips/1/' + endpoint.format(ident)
    return paths


def prepare(prod, dev, work):
    root = work / 'restore'
    download(prod, '/backup', root / DB)
    download(dev, '/backup', work / 'local.db')
    with contextlib.closing(sqlite3.connect(root / DB)) as db, \
            contextlib.closing(sqlite3.connect(work / 'local.db')) as local:
        for conn in (db, local):
            check(conn)
        schema = 'select name,sql from sqlite_master where name not like "sqlite_%" order by name'
        require(db.execute(schema).fetchall() == local.execute(schema).fetchall(),
                'Database schemas differ. Review migrations before refreshing dev.')
        require(db.execute('select name from trips').fetchall() == local.execute('select name from trips').fetchall(),
                'Trip names differ')
        db.execute('pragma journal_mode=delete')
        db.execute('pragma secure_delete=on')
        db.execute('attach database ? as dev', (str(work / 'local.db'),))
        with db:
            for table in ('users', 'sessions', 'api_tokens', 'settings', 'user_settings', 'cache', 'fx_cache'):
                db.execute(f'delete from main.{table}')
                db.execute(f'insert into main.{table} select * from dev.{table}')
            db.execute('update cache_scope set id=lower(hex(randomblob(16)))')
        db.execute('vacuum')
        check(db)
        files = uploads(db)
        stats = {}
        for table in ('activities', 'plans', 'places', 'documents', 'place_photos', 'checklists', 'trip_notes'):
            if not db.execute("select 1 from sqlite_master where type='table' and name=?", (table,)).fetchone():
                continue
            query = f'select count(*) from {table}'
            stats[table] = dict(dev=local.execute(query).fetchone()[0], prod=db.execute(query).fetchone()[0])
        stats['reservations'] = {}
        for label, conn in [('dev', local), ('prod', db)]:
            row = conn.execute('select items from reservation_lists where trip_id=1').fetchone()
            stats['reservations'][label] = len(json.loads(row[0])) if row else 0
        expected = db.execute('select id,version from plans order by id').fetchall()
        sizes = dict(db.execute('select filename,bytes from documents'))
    (root / 'files').mkdir()
    print(f'Checking {len(files)} referenced uploads…', file=sys.stderr)
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        jobs = [pool.submit(download, prod, url, root / 'files' / name) for name, url in files.items()]
        for job in jobs:
            job.result()
    for name, size in sizes.items():
        require((root / 'files' / name).stat().st_size == size, 'Document size mismatch')
    archive = work / 'restore.tar'
    def owner(info):
        info.uid = info.gid = 1000
        info.uname = info.gname = ''
        return info
    with tarfile.open(archive, 'w') as out:
        for name in (DB, 'files'):
            out.add(root / name, arcname=name, filter=owner)
    return archive, stats, expected


def verify(data, expected):
    require(data['trip']['role'] == 'owner' and
            sorted((p['id'], p['version']) for p in data['plans']) == expected,
            'Restored itinerary does not match the snapshot')


@contextlib.contextmanager
def isolated(image, archive):
    # An anonymous Docker volume, no network and no published ports.
    cid = docker('create', '--network', 'none', '-e', 'AUTH_MODE=none', image)
    try:
        with archive.open('rb') as stream:
            docker('cp', '-a', '-', cid + ':/data', stdin=stream)
        docker('start', cid)
        yield cid
    finally:
        docker('rm', '-fv', cid)


def overview(cid):
    return json.loads(docker('exec', cid, 'curl', '-fsS', '--retry', '10', '--retry-connrefused',
                             '--retry-delay', '1', 'http://127.0.0.1:8080/api/v1/trips/1/overview'))


# Keep the old database, WAL sidecars and uploads together until the new app passes.
SWAP = """
set -eu
cd /data
mkdir "$1/old"
for f in pocket-travel.db pocket-travel.db-wal pocket-travel.db-shm files; do
    if test -e "$f"; then mv "$f" "$1/old/"; fi
done
touch "$1/swapping"
mv "$1/new/pocket-travel.db" .
mv "$1/new/files" .
"""
ROLLBACK = """
set -eu
cd /data
if test -f "$1/swapping"; then
    mkdir "$1/failed"
    for f in pocket-travel.db pocket-travel.db-wal pocket-travel.db-shm files; do
        if test -e "$f"; then mv "$f" "$1/failed/"; fi
    done
fi
for f in "$1"/old/*; do
    if test -e "$f"; then mv "$f" .; fi
done
"""


def replace(cid, image, archive, validate):
    name = '.trips-' + uuid.uuid4().hex
    def helper(script, stream=None):
        docker('run', '--rm', '-i', '--network', 'none', '--volumes-from', cid,
               '--entrypoint', 'sh', image, '-c', script, 'sync', name, stdin=stream)
    with archive.open('rb') as stream:
        helper('set -eu; cd /data; mkdir "$1"; mkdir "$1/new"; tar xf - -C "$1/new"', stream)
    print(f'Staging restore at /data/{name}', file=sys.stderr)
    docker('stop', cid)
    try:
        helper(SWAP)
        docker('start', cid)
        validate()
    except BaseException:
        print(f'Restoring original data from /data/{name}/old', file=sys.stderr)
        docker('stop', cid)
        helper(ROLLBACK)
        docker('start', cid)
        overview(cid)
        raise
    helper('cd /data && rm -rf -- "$1"')


def run(prod, dev, apply, work):
    cid, image = target()
    archive, counts, expected = prepare(prod, dev, work)
    with isolated(image, archive) as clone:
        verify(overview(clone), expected)
    result = dict(direction='prod → dev', counts=counts, isolated_restore='passed', applied=False)
    if apply:
        require(target() == (cid, image), 'Dev changed during preparation')
        backup = sp.check_output(['sh', str(BACKUP)], text=True)
        print(backup, file=sys.stderr)
        require('Verified backup in ' in backup, 'Dev backup was not verified')
        result['backup'] = backup.split('Verified backup in ')[1].splitlines()[0]
        require(target() == (cid, image), 'Dev changed during backup')
        def validate():
            verify(overview(cid), expected)
            verify(dev.call('/overview'), expected)
        replace(cid, image, archive, validate)
        result['applied'] = True
    return result


def sync(prod, dev, apply):
    require(prod.base.startswith('https://') and dev.base == 'http://127.0.0.1:18028',
            'Expected HTTPS production and local dev')
    print('PROD → DEV: ' + ('replace dev trip data' if apply else 'dry run, isolated restore only'), file=sys.stderr)
    lock = Path.home() / '.cache' / 'trips-sync.lock'
    lock.parent.mkdir(exist_ok=True)
    try:
        with lock.open('a') as guard, tempfile.TemporaryDirectory() as folder:
            fcntl.flock(guard, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return run(prod, dev, apply, Path(folder))
    except (sqlite3.Error, sp.CalledProcessError) as exc:
        raise RuntimeError(f'Sync failed: {exc}') from exc
