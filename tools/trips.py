#!/usr/bin/env python3
"""Pocket Travel API client. See docs/cli.md for the JSON formats."""
import argparse
import base64
import datetime as dt
import json
import os
import re
from pathlib import Path
import sys
import urllib.error
import urllib.request

DEV = 'http://127.0.0.1:18028'
PROD = os.getenv('TRIPS_PROD_URL', '').rstrip('/')


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError('Unexpected redirect. Check the planner URL and login.')


class Client:
    def __init__(self, base, trip=1, token=None):
        if not base:
            raise ValueError('Set TRIPS_PROD_URL or use the installed trips launcher')
        self.base = base
        self.prefix = f'/trips/{trip}'
        self.token = token

    def raw(self, path, method='GET', data=None, mime='application/json'):
        headers = {'Content-Type': mime}
        if self.token:
            headers['Authorization'] = 'Bearer ' + self.token
        req = urllib.request.Request(self.base + '/api/v1' + path, data, headers, method=method)
        try:
            return urllib.request.build_opener(NoRedirect).open(req, timeout=90)
        except urllib.error.HTTPError as exc:
            detail = exc.read(400).decode(errors='replace')
            raise ValueError(f'{method} {path} returned {exc.code}: {detail}') from exc

    def call(self, path, method='GET', obj=None):
        data = None if obj is None else json.dumps(obj).encode()
        with self.raw(self.prefix + path, method, data) as response:
            return json.load(response)


def one(rows, ident):
    for row in rows:
        if row['id'] == ident:
            return row
    raise ValueError(f'No such ID: {ident}')


def calendar(d, month):
    first = dt.date.fromisoformat(month + '-01')
    last = (first.replace(day=28) + dt.timedelta(days=4)).replace(day=1).isoformat()
    start = first.isoformat()
    rows = []
    for group, a, b in [('plans', 'start_date', 'end_date'), ('lodging', 'check_in', 'check_out'),
                        ('transport', 'depart_at', 'arrive_at')]:
        for item in d[group] or []:
            begin, end = item[a][:10], (item[b] or item[a])[:10]
            if begin >= last or end < start or item.get('branch_id') or item.get('status') == 'cancelled':
                continue
            if group == 'lodging' and end == start:
                continue
            rows.append(dict(item, kind=group, date=begin, through=end))
    for date, name in (d.get('overnights') or {}).items():
        if start <= date < last:
            rows.append(dict(kind='overnight', date=date, name=name))
    for r in d['reservations']['items'] or []:
        for key in ('opens', 'cancel_by'):
            if r['markers'] and r[key].startswith(month) and r['status'] != 'cancelled':
                rows.append(dict(r, kind=key, date=r[key]))
    return sorted(rows, key=lambda r: r['date'])


def read(args, d):
    plans = d['plans'] or []
    items = d['reservations']['items'] or []
    if args.command == 'overview':
        if args.json:
            return d
        t = d['trip']
        return f"{t['name']}  {t['start_date']} – {t['end_date']}\n" + '  '.join(
            f'{len(d[k] or [])} {k}' for k in ('activities', 'plans', 'places', 'lodging', 'transport')
        ) + f'  {len(items)} reservations'
    if args.command == 'calendar':
        return calendar(d, args.query)
    if args.command == 'search':
        groups = {k: d[k] for k in ('activities', 'plans', 'places', 'lodging', 'transport')}
        groups['reservations'] = items
        return [dict(row, kind=k) for k, rows in groups.items() for row in rows or []
                if args.query.casefold() in json.dumps(row, ensure_ascii=False).casefold()]
    rows = items if args.command == 'reservations' else d[args.command] or []
    if args.action == 'show':
        return one(rows, args.id)
    if args.action == 'upcoming':
        now = dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')
        return sorted([dict(r, date=r[k], kind=k) for r in items for k in ('opens', 'cancel_by')
                       if r.get(k + '_utc' if k == 'opens' else 'cancel_utc', '') >= now
                       and r['status'] != 'cancelled' and (k != 'opens' or r['status'] != 'booked')],
                      key=lambda r: r['opens_utc'] if r['kind'] == 'opens' else r['cancel_utc'])
    if args.unplanned:
        scheduled = {p['activity_id'] for p in plans if p['status'] != 'cancelled'}
        rows = [r for r in rows if r['id'] not in scheduled]
    return rows


def picture(path):
    data = Path(path).read_bytes()
    if not data or len(data) > 5 * 1024 * 1024:
        raise ValueError('Expected a nonempty image up to 5 MiB')
    if not (data.startswith((b'\xff\xd8\xff', b'\x89PNG\r\n\x1a\n')) or
            data.startswith(b'RIFF') and data[8:12] == b'WEBP'):
        raise ValueError('Use JPEG, PNG or WebP')
    return base64.b64encode(data).decode()


def check_plan(row, d):
    trip = d['trip']
    start, end = [dt.date.fromisoformat(row[k]) for k in ('start_date', 'end_date')]
    if not trip['start_date'] <= start.isoformat() <= end.isoformat() <= trip['end_date']:
        raise ValueError('Dates must be ordered and inside this trip')
    for stage in row.get('stages') or []:
        if set(stage).difference(('offset', 'title', 'description', 'overnight', 'place_ids', 'routes')):
            raise ValueError('Unknown stage field')
    offsets = [s['offset'] for s in row.get('stages') or []]
    if offsets != sorted(set(offsets)) or any(type(n) != int or not 0 <= n <= (end-start).days for n in offsets):
        raise ValueError('Stage offsets must be unique and inside the visit')
    if bool(row.get('activity_id')) == bool(row.get('title')):
        raise ValueError('Specify either an activity_id or a standalone title')
    if row.get('activity_id'):
        one(d['activities'], row['activity_id'])


FIELDS = {
    'plans': 'id version title activity_id branch_id start_date end_date start_time end_time status notes stages sources',
    'activities': ('id name icon category description region min_days max_days best_months favourite booking links '
                   'last_verified notes difficulty credit place_ids window_start window_end window_days cover_file '
                   'cover cover_version related_ids'),
    'reservations': ('id title activity_id url timezone opens cancel_by target alternatives dependencies status '
                     'confirmation notes markers opens_utc cancel_utc'),
}


def changes(args, d, entries):
    """Prepare the entire batch before issuing any writes."""
    group = args.command
    creating = args.action == 'create'
    rows = (d['reservations']['items'] if group == 'reservations' else d[group]) or []
    results, seen = [], set()
    for i, patch in enumerate(entries):
        if not isinstance(patch, dict) or not patch:
            raise ValueError('Expected a nonempty object')
        unknown = set(patch).difference(FIELDS[group].split())
        if unknown:
            raise ValueError(f'Unsupported {group} fields: {sorted(unknown)}. Check API support.')
        if creating and 'id' in patch:
            raise ValueError('Create takes no ID')
        old = {} if creating else one(rows, args.id)
        new = {**old, **patch}
        if old and new['id'] != old['id']:
            raise ValueError('ID mismatch')
        if group == 'activities':
            if not new.get('name') or not new.get('category'):
                raise ValueError('Activity needs name and category')
            if 'cover_file' in new:
                new['cover'] = picture(args.file.parent / new.pop('cover_file'))
            if new.get('cover') and not new.get('credit'):
                raise ValueError('Supply credit for the cover')
            key = new['name'].casefold()
            duplicate = any(r['name'].casefold() == key for r in rows)
        elif group == 'plans':
            new.setdefault('status', 'scheduled')
            new.setdefault('end_date', new['start_date'])
            if old and patch.get('version') != old['version']:
                raise ValueError('Supply the current plan version')
            if old.get('status') == 'booked' and not args.confirm_booked:
                raise ValueError('Editing a booked plan requires --confirm-booked')
            check_plan(new, d)
            def identity(r):
                return tuple(r.get(k) or '' for k in ('branch_id','activity_id','start_date','end_date','start_time','title'))
            key = identity(new)
            duplicate = any(identity(r) == key and r['status'] != 'cancelled' for r in rows)
        else:
            if creating:
                new['id'] = max((r['id'] for r in rows), default=0) + i + 1
                new.setdefault('status', 'watching')
                new.setdefault('markers', True)
            if not new.get('title') or not new.get('timezone'):
                raise ValueError('Reservation needs title and timezone')
            if new.get('activity_id'):
                one(d['activities'], new['activity_id'])
            key = (new['title'].casefold(), new.get('target', ''))
            duplicate = any((r['title'].casefold(), r['target']) == key for r in rows)
        if creating and (duplicate or key in seen):
            raise ValueError(f'Possible duplicate {group} entry: {key}')
        seen.add(key)
        results.append(new)
    return results


def write(args, api, d):
    data = json.loads(args.file.read_text())
    entries = data if isinstance(data, list) else [data]
    if not entries or (args.action == 'update' and len(entries) != 1):
        raise ValueError('Supply one update or one or more creates')
    rows = changes(args, d, entries)
    group = args.command
    creating = args.action == 'create'
    if args.dry_run:
        preview = [{**r, 'cover': '<image>'} if r.get('cover') else r for r in rows]
        if creating:
            return preview
        before = d['reservations']['items'] if group == 'reservations' else d[group]
        return dict(before=one(before, args.id), after=preview[0])
    if group == 'reservations':
        current = d['reservations']
        items = list(current['items'] or [])
        if creating:
            items.extend(rows)
        else:
            items = [rows[0] if r['id'] == args.id else r for r in items]
        saved = api.call('/reservations', 'PUT', dict(version=current['version'], items=items))
        return [one(saved['items'], r['id']) for r in rows]
    path = '/' + group
    if not creating:
        path += f'/{args.id}'
        if args.confirm_booked:
            path += '?confirm=true'
    saved = []
    known = {r['id'] for r in d[group] or []}
    for row in rows:
        result = api.call(path, 'POST' if creating else 'PUT', row)
        if group == 'plans':
            if creating:
                fresh = [r for r in result if r['id'] not in known]
                if len(fresh) != 1:
                    raise ValueError('Concurrent creation detected. Reload before retrying.')
                result = fresh[0]
            else:
                result = one(result, args.id)
        known.add(result['id'])
        print(f"Saved {group} #{result['id']}", file=sys.stderr)
        saved.append(result)
    return saved


def parse(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    env = p.add_mutually_exclusive_group()
    env.add_argument('--dev', action='store_true', help='Shared local planner (default for reads)')
    env.add_argument('--prod', action='store_true', help='Live planner')
    p.add_argument('--trip', type=int, default=1)
    p.add_argument('--json', action='store_true', help='Machine-readable stdout')
    p.set_defaults(action='list', unplanned=False, confirm_booked=False, dry_run=False)
    subs = p.add_subparsers(dest='command', required=True)
    subs.add_parser('overview')
    subs.add_parser('calendar').add_argument('query', metavar='YYYY-MM')
    subs.add_parser('search').add_argument('query')
    for group in ('activities', 'places', 'plans', 'reservations'):
        actions = subs.add_parser(group).add_subparsers(dest='action', required=True)
        ls = actions.add_parser('list')
        if group == 'activities':
            ls.add_argument('--unplanned', action='store_true')
        actions.add_parser('show').add_argument('id', type=int)
        if group == 'reservations':
            actions.add_parser('upcoming')
        if group == 'places':
            cover = actions.add_parser('cover', help='Select an existing photo as cover')
            cover.add_argument('id', type=int)
            cover.add_argument('photo_id', type=int)
            cover.add_argument('--dry-run', action='store_true')
            continue
        for verb in ('create', 'update'):
            sub = actions.add_parser(verb)
            if verb == 'update':
                sub.add_argument('id', type=int)
                if group == 'plans':
                    sub.add_argument('--confirm-booked', action='store_true')
            sub.add_argument('--file', type=Path, required=True)
            sub.add_argument('--dry-run', action='store_true')
    plan = subs.add_parser('plan', help='Alias for plans create')
    plan.set_defaults(command='plans', action='create')
    plan.add_argument('--file', type=Path, required=True)
    plan.add_argument('--dry-run', action='store_true')
    sync = subs.add_parser('sync', help='Refresh shared dev from production only')
    mode = sync.add_mutually_exclusive_group()
    mode.add_argument('--apply', action='store_true', help='Back up and replace dev trip data')
    mode.add_argument('--dry-run', action='store_true', help='Validate in isolation (default)')
    args = p.parse_args(argv)
    if args.command == 'sync' and (args.dev or args.prod or args.trip != 1):
        p.error('sync is fixed to prod → dev for the Canada instance')
    if args.action in ('create','update','cover') and not (args.dev or args.prod):
        p.error('Choose --dev or --prod before the command for writes')
    return args


def display(result, d, machine):
    if machine or isinstance(result, dict):
        print(json.dumps(result, indent=2, ensure_ascii=False))
    elif isinstance(result, str):
        print(result)
    else:
        names = {a['id']: a['name'] for a in d['activities'] or []}
        for r in result:
            title = r.get('name') or r.get('title') or names.get(r.get('activity_id'), '')
            dates = r.get('date') or r.get('start_date') or r.get('target')
            end = r.get('through') or r.get('end_date')
            print('  '.join(str(x) for x in (dates, end if end != dates else '', r.get('kind'),
                  r.get('timezone'), r.get('id'), title, r.get('status')) if x))
            for stage in r.get('stages') or []:
                date = dt.date.fromisoformat(r['start_date']) + dt.timedelta(days=stage['offset'])
                print('   ', date, stage['title'], stage.get('overnight', ''))


def main(argv=None):
    args = parse(argv)
    if (args.prod or args.command == 'sync') and not re.fullmatch(r'https://[A-Za-z0-9.-]+(?::[0-9]+)?', PROD):
        raise ValueError('Set TRIPS_PROD_URL to the HTTPS origin of the deployed planner')
    if args.command == 'sync':
        from trips_sync import sync
        result = sync(Client(PROD, token=os.getenv('TRIPS_PROD_TOKEN')), Client(DEV), args.apply)
        display(result, {}, True)
        return
    env = 'prod' if args.prod else 'dev'
    api = Client(PROD if args.prod else DEV, args.trip, os.getenv('TRIPS_' + env.upper() + '_TOKEN'))
    print(f'{env} {api.base} trip {args.trip} {args.command} {args.action}' +
          (' (dry run)' if args.dry_run else ''), file=sys.stderr)
    d = api.call('/overview')
    if args.action == 'cover':
        path = f'/places/{args.id}/photos'
        photo = one(api.call(path), args.photo_id)
        if not photo.get('credit'):
            raise ValueError('Photo lacks credit. API cannot attach attribution to uploads.')
        result = photo if args.dry_run else api.call(path + f'/{args.photo_id}/cover', 'POST')
    elif args.action in ('create', 'update'):
        result = write(args, api, d)
    else:
        result = read(args, d)
    display(result, d, args.json or args.dry_run)


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, RuntimeError) as exc:
        sys.exit(f'trips: {exc}')
