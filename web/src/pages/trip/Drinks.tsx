import { useEffect, useState } from 'react'
import { Icon } from '../../components/icons'
import { Card, Field, Modal, useToast } from '../../components/ui'
import { api, V1 } from '../../lib/api'
import { drinkHistory, logForPeople, standard, summary, type Drink, type Serving, type Tracker } from '../../lib/drinks'
import { fmtDate, todayISO, weekday } from '../../lib/format'
import { useTrip } from './ctx'
import './drinks.css'

const icons: Record<string, string> = {
  'Small beer': '🍺', 'Large beer': '🍺', Wine: '🍷', Cocktail: '🍸', Spirits: '🥃',
}

function DrinkIcon({ label }: { label: string }) {
  return <span className={'drink-icon' + (label === 'Small beer' ? ' small-beer' : '')}
    aria-hidden="true">{Object.hasOwn(icons, label) ? icons[label] : '🍹'}</span>
}

const presets: Serving[] = [
  { label: 'Small beer', ml: 330, abv: 5 },
  { label: 'Large beer', ml: 500, abv: 5 },
  { label: 'Wine', ml: 150, abv: 12 },
  { label: 'Cocktail', ml: 150, abv: 12 },
  { label: 'Spirits', ml: 45, abv: 40 },
]
const units = (s: Serving) => (s.ml * s.abv * 0.00789 / standard).toFixed(1)
type Draft = Serving & { date: string; id?: number }

export function Drinks() {
  const { trip, canEdit } = useTrip()
  const { toast } = useToast()
  const base = V1 + '/trips/' + trip.id
  const url = base + '/drinks'
  const [people, setPeople] = useState<Tracker[]>([])
  const [excluded, setExcluded] = useState<number[]>([])
  const recipients = people.filter(p => !excluded.includes(p.id))
  const [selected, select] = useState(0)
  const [today, setToday] = useState(todayISO)
  const [name, setName] = useState('')
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<Draft>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(0)
  const person = people.find(p => p.id === selected) || people[0]

  useEffect(() => {
    if (busy) return
    let active = true
    let version = 0
    function refresh() {
      setToday(todayISO())
      const current = ++version
      api.get<Tracker[]>(url).then(data => {
        if (active && current === version) { setPeople(data); setError('') }
      }).catch(e => {
        if (active && current === version) setError(e.message)
      }).finally(() => { if (active) setLoading(false) })
    }
    refresh()
    const timer = window.setInterval(() => setToday(todayISO()), 60000)
    window.addEventListener('focus', refresh)
    window.addEventListener('pt:reconnected', refresh)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pt:reconnected', refresh)
    }
  }, [url, busy])

  async function write(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    try { await action() }
    catch (e) { toast((e as Error).message, 'err') }
    finally { setBusy(false) }
  }

  function deleteDrink(id: number) {
    void write(async () => {
      await api.del(url + '/' + id)
      setPeople(prev => prev.map(p => p.id === person.id ? { ...p, drinks: p.drinks.filter(d => d.id !== id) } : p))
    })
  }

  function save(d: Draft) {
    const targets = d.id ? [person] : recipients
    if (!targets.length) return
    void write(async () => {
      const { saved, failed } = await logForPeople(d.id ? [person] : people, d.id ? [] : excluded, id => {
        const body = { ...d, tracker_id: id }
        return d.id ? api.put<Drink>(url + '/' + d.id, body) : api.post<Drink>(url, body)
      })
      const updated = people.map(p => {
        const entry = saved.get(p.id)
        return entry ? { ...p, drinks: [entry, ...p.drinks.filter(x => x.id !== entry.id)] } : p
      })
      setPeople(updated)
      const done = updated.filter(p => saved.has(p.id))
      const over = done.filter(p => summary(p.drinks, d.date).days[6].drinks > 2)
      const names = (list: Tracker[]) => list.map(p => p.name).join(', ')
      const messages = []
      if (done.length) messages.push(d.label + ' saved for ' + names(done))
      if (over.length) messages.push('Over 2 that day for ' + names(over))
      if (failed.length) messages.push('Check history before retrying for ' + names(failed))
      toast(messages.join(' · '), failed.length ? 'err' : undefined)
      if (!d.id) setExcluded(failed.length ? [...excluded, ...saved.keys()] : [])
      if (!failed.length) setDraft(undefined)
    })
  }

  const picker = <div role="group" aria-label="Log for" className="drink-people">
    <b>Log for</b>
    {people.map(p => {
      const included = !excluded.includes(p.id)
      return <button type="button" key={p.id} disabled={busy} aria-pressed={included}
        className={'btn sm' + (included ? ' primary' : '')}
        onClick={() => setExcluded(ids => ids.includes(p.id) ? ids.filter(id => id !== p.id) : [...ids, p.id])}>
        {p.name}
      </button>
    })}
    {!recipients.length && <span className="small muted">Select at least one person</span>}
  </div>

  if (loading) return <p>Loading drinks…</p>
  if (error) return <p role="alert">Couldn’t load drinks. {error} <button className="btn" onClick={() => window.location.reload()}>Retry</button></p>
  const history = drinkHistory(person?.drinks || [], today, page)
  const { week, days, average, blank } = summary(person?.drinks || [], today)
  return <div className="drink-log">
    <div className="toolbar">
      <h2>Drinks</h2>
      {people.map(p => <button key={p.id} disabled={busy} aria-pressed={person.id === p.id}
        className={'btn sm' + (person.id === p.id ? ' primary' : '')}
        onClick={() => { select(p.id); setPage(0) }}>{p.name}</button>)}
      {person && canEdit && <button className="btn sm" onClick={() => setAdding(!adding)}>{adding ? 'Cancel' : '+ Person'}</button>}
      <span className="spacer" /><span className="small muted">Shared with trip members</span>
    </div>
    {(!person || adding) && canEdit && <Card title="Add a tracker">
      <form className="row" onSubmit={e => {
        e.preventDefault()
        void write(async () => {
          const p = await api.post<{ id: number }>(base + '/drink-trackers', { name })
          setPeople(prev => [...prev, { id: p.id, name: name.trim(), drinks: [] }])
          select(p.id); setName(''); setAdding(false); setPage(0)
        })
      }}>
        <input aria-label="Person’s name" placeholder="First name or nickname" required maxLength={60} value={name} onChange={e => setName(e.target.value)} />
        <button className="btn primary" disabled={busy || !name.trim()}>Add person</button>
      </form>
    </Card>}
    {!person && !canEdit && <p>No trackers yet.</p>}
    {person && <>
      <Card title={person.name + ' · Last 7 days'}>
        <div className="drink-stats" aria-live="polite">
          <div><strong className={week > 6 ? 'danger-text' : ''}>{week.toFixed(1)}</strong> standard drinks
            <div>{week > 6 ? 'Above soft limit' : week > 2 ? 'Above low-risk goal' : week ? 'Within low-risk goal' : 'Nothing logged'}</div></div>
          <div><strong>{blank}</strong> / 7 days<div>Nothing logged</div></div>
          <div><strong>{average.toFixed(1)}</strong> / week<div>28-day average</div></div>
        </div>
        <div className="drink-days">{days.map(({ date, drinks }) =>
          <div key={date} title={fmtDate(date)} className={drinks > 2 ? 'danger-text' : ''}>
            <span>{date === today ? 'Today' : weekday(date)}</span>
            <b>{drinks ? drinks.toFixed(1) : '—'}</b>
          </div>)}</div>
        {days.some(d => d.drinks > 2) && <p className="danger-text">Over 2 drinks on {days.filter(d => d.drinks > 2).map(d => fmtDate(d.date)).join(', ')}.</p>}
        <p className="small">Weekly low-risk goal ≤ 2 · Soft limit 6 · Daily reminder above 2</p>
        <div className="small muted">One Canadian standard drink contains 13.45 g of alcohol. The average divides 28 days of logged drinks by four, including unlogged days. <a href="https://www.ccsa.ca/en/guidance-tools-resources/substances/alcohol/canadas-guidance-alcohol-and-health" target="_blank" rel="noreferrer">Canada’s guidance</a></div>
      </Card>
      {canEdit && <Card title="Add drinks" sub="Tap once to log one serving per selected person today. Everyone is selected again after saving.">
        {picker}
        <div className="drink-presets">
          {presets.map(s => <button className="btn" key={s.label} disabled={busy || !recipients.length} onClick={() => save({ ...s, date: todayISO() })}>
            <DrinkIcon label={s.label} /><b>{s.label} · {units(s)}</b><span className="small muted">{s.ml} ml · {s.abv}%</span>
          </button>)}
          <button className="btn" disabled={busy || !recipients.length} onClick={() => setDraft({ date: todayISO(), label: '', ml: 330, abv: 5 })}><DrinkIcon label="Custom" /><b>Custom</b><span className="small muted">Pour or date</span></button>
        </div>
      </Card>}
      <Card title="History" sub={page ? fmtDate(history.start) + ' – ' + fmtDate(history.end) : 'Last 7 days'}>
        {!history.groups.length && <span className="muted">No drinks logged in these seven days.</span>}
        {history.groups.map(group => <section className="drink-day" key={group.date}>
          <h3><time dateTime={group.date} title={fmtDate(group.date)}>{group.label}</time></h3>
          {group.drinks.map(d => <div className="drink-entry" key={d.id}>
            <DrinkIcon label={d.label} />
            <div><b>{d.label}</b><div className="small muted">{d.ml} ml · {d.abv}%</div></div>
            <b>{(d.grams / standard).toFixed(1)}</b>
            {canEdit && <>
              <button className="btn sm" disabled={busy} onClick={() => setDraft(d)}>Edit</button>
              <button className="btn ghost icon-only sm danger-text" disabled={busy} onClick={() => deleteDrink(d.id)}
                title="Delete" aria-label={'Delete ' + d.label + ' · ' + group.label}><Icon name="trash" size={15} /></button>
            </>}
          </div>)}
        </section>)}
        {(history.hasOlder || page > 0) && <nav className="row mt" aria-label="Drink history">
          {history.hasOlder && <button className="btn sm" onClick={() => setPage(page + 1)}>Older 7 days</button>}
          <span className="spacer" />
          {page > 0 && <button className="btn sm" onClick={() => setPage(page - 1)}>Newer 7 days</button>}
        </nav>}
      </Card>
    </>}
    {draft && <Modal title={draft.id ? 'Edit drink · ' + person.name : 'Custom drink'} onClose={() => setDraft(undefined)} size="sm">
      <form onSubmit={e => { e.preventDefault(); save(draft) }}>
        {!draft.id && picker}
        <Field label="Date"><input type="date" required max={today} value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value })} /></Field>
        <Field label="Drink"><input required maxLength={80} value={draft.label} onChange={e => setDraft({ ...draft, label: e.target.value })} /></Field>
        <Field label="Volume (ml)"><input type="number" required min="0.01" max="10000" step="any" value={draft.ml || ''} onChange={e => setDraft({ ...draft, ml: +e.target.value })} /></Field>
        <Field label="Alcohol by volume (%)"><input type="number" required min="0.01" max="100" step="any" value={draft.abv || ''} onChange={e => setDraft({ ...draft, abv: +e.target.value })} /></Field>
        <button className="btn primary" disabled={busy || !draft.label.trim() || (!draft.id && !recipients.length)}>Save · {units(draft)} standard drinks</button>
      </form>
    </Modal>}
  </div>
}
