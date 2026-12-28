import { IconPicker } from './ActivityIcon'
import { useSearchParams } from 'react-router-dom'
import { PlanEditor, PlanLinks, livePlans } from './Planning'
import type { Plan } from '../../lib/types'
import { useState } from 'react'
import { api, V1 } from '../../lib/api'
import { cap, fmtDate } from '../../lib/format'
import type { TripActivity as Activity } from '../../lib/types'
import { Confirm, Field, Modal, useToast } from '../../components/ui'
import { Icon } from '../../components/icons'
import { useTrip } from './ctx'
import './activities.css'

const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
const booking = ['none', 'recommended', 'required']
const levels = ['easy', 'moderate', 'hard', 'expert']
const blank: Activity = {
  id: 0, name: '', description: '', category: 'hiking', region: '', min_days: 0, max_days: 0,
  best_months: [], favourite: false, booking: '', difficulty: '', links: [], last_verified: '',
  notes: '', place_ids: [], related_ids: [], cover_version: 0, credit: '',
}

function duration(a: Activity) {
  if (!a.min_days) return ''
  if (a.min_days === 0.5 && a.max_days === 1) return 'Half to full day'
  if (a.min_days === a.max_days) {
    if (a.min_days === 0.5) return 'Half day'
    if (a.min_days < 0.5) return 'Short outing'
    return a.min_days + (a.min_days === 1 ? ' day' : ' days')
  }
  return a.min_days + '–' + a.max_days + ' days'
}

function Choice({ label, options, value, change, required }: {
  label: string, options: string[], value: string, change: (v:string) => void, required?: boolean
}) {
  return <select className="act-select" aria-label={label} value={value} onChange={e => change(e.target.value)}>
    {!required && <option value="">{label}</option>}
    {options.map(v => <option key={v} value={v}>{cap(v)}</option>)}
  </select>
}

function Cover({ a }: { a: Activity }) {
  const { trip } = useTrip()
  const [failed, setFailed] = useState('')
  const src = `${V1}/trips/${trip.id}/activities/${a.id}/cover?v=${a.cover_version}`
  return <div className={'act-cover ' + a.category}>
    {a.cover_version && failed !== src ? <img alt="" src={src} onError={() => setFailed(src)} /> :
      <Icon name={['hiking','climbing','camping'].includes(a.category) ? 'mountain' : 'compass'} size={60} />}
    <span>{cap(a.category)}</span>
  </div>
}

export function Activities() {
  const { ov, trip, patch, canEdit, edit, reload } = useTrip()
  const { toast } = useToast()
  const [filters, setFilters] = useState<Record<string,string>>({})
  const [params] = useSearchParams()
  const [active, setActive] = useState<number | undefined>(Number(params.get('activity'))||0)
  const [planning, plan] = useState<Plan>()
  const [draft, setDraft] = useState<Activity>()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const base = `${V1}/trips/${trip.id}/activities`
  const all = ov.activities || []
  const selected = all.find(a => a.id === active)
  const entries = [...ov.activity_entries,...ov.places].filter(e=>ov.entry_activities[e.id])
    .sort((x,y)=>x.day_date.localeCompare(y.day_date) || x.sort_order-y.sort_order)
  const stages = (a: Activity) => entries.filter(e=>ov.entry_activities[e.id]===a.id)
  const planned = (a: Activity) => {
    const dates = livePlans(ov).filter(p=>p.activity_id===a.id).map(p=>p.start_date)
    if (!dates.length) return ''
    return 'Planned · '+fmtDate(dates[0])+(dates.length>1?' · '+dates.length+' visits':'')
  }
  const categories = ov.activity_categories
  const regions = [...new Set(all.map(a => a.region).filter(Boolean))].sort()
  const places = (a: Activity) => ov.places.filter(p => a.place_ids.includes(p.id))
  const f = filters
  const set = (k:string, v:string) => setFilters({ ...filters, [k]: v })
  const filter = (k:string, label:string, options:string[]) =>
    <Choice label={label} options={options} value={f[k] || ''} change={v => set(k,v)} />
  const visible = all.filter(a =>
    (!f.q || [a.name,a.region,a.description,a.notes,...stages(a).map(e=>[e.name,e.description,e.notes].join(" ")),...places(a).map(p=>p.name)].join(' ').toLowerCase().includes(f.q.trim().toLowerCase())) &&
    (!f.category || a.category === f.category) && (!f.region || a.region === f.region) &&
    (!f.month || a.best_months.includes(months.indexOf(f.month)+1)) &&
    (!f.duration || (f.duration === 'Day trip' ? a.min_days > 0 && a.min_days <= 1 :
      f.duration === '2–3 days' ? a.min_days <= 3 && a.max_days >= 2 : a.max_days >= 4)) &&
    (!f.level || a.difficulty === f.level) && (!f.booking || a.booking === f.booking) &&
    (!f.star || a.favourite))

  async function save(a: Activity, cover?: string) {
    setBusy(true)
    try {
      const body = { ...a, cover }
      const saved = a.id ? await api.put<Activity>(base+'/'+a.id,body) : await api.post<Activity>(base,body)
      patch({ activities: a.id ? all.map(row => row.id === a.id ? saved : row) : [...all,saved] })
      if (draft) { setDraft(undefined); setActive(saved.id) }
    } catch (e) { toast((e as Error).message,'err') }
    finally { setBusy(false) }
  }

  async function remove() {
    setBusy(true)
    try {
      await api.del(base+'/'+active)
      await reload()
      setActive(undefined)
    } catch (e) { toast((e as Error).message,'err') }
    finally { setBusy(false); setConfirm(false) }
  }

  return <>
    <div className="toolbar">
      <div className="search"><Icon name="search" size={15} /><input aria-label="Search activities" placeholder="Search activities or places…" value={f.q || ''} onChange={e=>set('q',e.target.value)} /></div>
      {filter('category','All categories',categories)}
      {filter('region','All regions',regions)}
      <button className="btn" aria-pressed={!!f.star} onClick={()=>set('star',f.star?'':'yes')}><Icon name="star" size={15} />Favourites</button>
      {canEdit && <button className="btn primary" onClick={()=>setDraft(blank)}><Icon name="plus" size={15}/>Activity</button>}
    </div>
    <div className="toolbar">
      {filter('month','Best month',months)}
      {filter('duration','Any duration',['Day trip','2–3 days','4+ days'])}
      {filter('level','Any difficulty',levels)}
      {filter('booking','Reservations',booking)}
      {Object.values(f).some(Boolean) && <button className="btn" onClick={()=>setFilters({})}>Clear filters</button>}
      <span className="act-count" role="status">{visible.length} of {all.length} activities</span>
    </div>
    {!visible.length && <p>{all.length ? 'No matches. Try removing a filter.' : 'Add an activity to start your library.'}</p>}
    <div className="act-grid">
      {visible.map(a => <article key={a.id} className={planned(a)?"act-card is-planned":"act-card"}>
        <button className="act-open" onClick={()=>setActive(a.id)}>
          <Cover a={a}/>
          <span className="act-body">
            <small>{a.region || 'Region open'}</small>
            <strong>{a.name}</strong>
            {planned(a) && <small className="badge">{planned(a)}</small>}
            <span>{[duration(a),cap(a.difficulty)].filter(Boolean).join(' · ')}</span>
            {a.window_start && a.window_end && <small>Flexible · {fmtDate(a.window_start,false)} – {fmtDate(a.window_end,false)}</small>}
            <small>{[a.best_months.map(m=>months[m-1]).join(' '),a.booking==='required' && 'Booking required'].filter(Boolean).join(' · ')}</small>
          </span>
        </button>
        <PlanLinks activity={a} open={plan}/>
        {(canEdit || a.favourite) && <button className="act-star" aria-label={'Favourite '+a.name} aria-pressed={a.favourite} disabled={busy || !canEdit} onClick={()=>save({...a,favourite:!a.favourite})}><Icon name="star" size={18}/></button>}
      </article>)}
    </div>
    {planning ? <PlanEditor initial={planning} close={()=>plan(undefined)}/> : draft ? <Editor initial={draft} busy={busy} cancel={()=>setDraft(undefined)} save={save}/> :
      selected && <Modal title={selected.name} onClose={()=>setActive(undefined)} footer={canEdit && <>
        <button className="btn danger" disabled={busy} onClick={()=>setConfirm(true)}>Delete</button>
        <button className="btn primary" disabled={busy} onClick={()=>setDraft(selected)}>Edit activity</button></>}>
        <div className="act-detail">
          <Cover a={selected}/><PlanLinks activity={selected} open={plan}/>
          {!!selected.cover_version && <small>{selected.credit}</small>}
          <b>{[selected.region,duration(selected),cap(selected.difficulty)].filter(Boolean).join(' · ')}</b>
          {selected.description && <p>{selected.description}</p>}
          <dl>
            <dt>Best months</dt><dd>{selected.best_months.map(m=>months[m-1]).join(' · ') || 'Unspecified'}</dd>
            <dt>Reservations</dt><dd>{cap(selected.booking) || 'Check before going'}</dd>
          </dl>
          {selected.notes && <div><b>Notes</b><p>{selected.notes}</p></div>}
          {stages(selected).length > 0 && <div><b>Original entries</b>
            {stages(selected).map(e=><div key={e.id}>
              <button className="btn" onClick={()=>{setActive(undefined); edit('place',e,{activityEntry:ov.activity_entries.some(p=>p.id===e.id)})}}>
                {e.day_date ? fmtDate(e.day_date) : 'Unscheduled'} · {e.name}
              </button>
              {e.description && e.description!==selected.description && <p>{e.description}</p>}
            </div>)}
          </div>}
          {!!selected.related_ids.length && <div><b>Related activities</b>
            {all.filter(a=>selected.related_ids.includes(a.id)).map(a=><button className="btn" key={a.id} onClick={()=>setActive(a.id)}>{a.name}</button>)}
          </div>}
          {!!selected.place_ids.length && <div><b>Linked places</b>{places(selected).map(p=><button key={p.id} className="btn" onClick={()=>{setActive(undefined);edit('place',p)}}>{p.name}</button>)}</div>}
          {selected.links.map((link,i)=><a key={i} href={link} target="_blank" rel="noreferrer">{link} ↗</a>)}
          {selected.last_verified && <small>Last verified {selected.last_verified}</small>}
        </div>
      </Modal>}
    {confirm && <Confirm title="Delete activity?" message="This removes all its visits. Original imported entries will remain as independent places." onConfirm={remove} onCancel={()=>setConfirm(false)}/>}
  </>
}
function Editor({initial,busy,cancel,save}: {
  initial: Activity, busy:boolean, cancel:()=>void, save:(a:Activity,cover?:string)=>void
}) {
  const { ov } = useTrip()
  const [a, change] = useState(initial)
  const [links, setLinks] = useState(a.links.join('\n'))
  const [cover, setCover] = useState<string>()
  const [reading, setReading] = useState(false)
  const { toast } = useToast()
  const update = (values:Partial<Activity>)=>change(old=>({...old,...values}))
  const toggle = (items:number[], n:number)=>items.includes(n)?items.filter(x=>x!==n):[...items,n].sort((x,y)=>x-y)
  const choosePhoto = (file?:File)=>{
    if (!file) return
    if (file.size > 5*1024*1024) return toast('Choose an image under 5 MiB','err')
    const reader = new FileReader()
    setReading(true)
    reader.onload = ()=>setCover(String(reader.result).split(',')[1])
    reader.onerror = ()=>toast('Could not read image','err')
    reader.onloadend = ()=>setReading(false)
    reader.readAsDataURL(file)
  }
  return <Modal title={a.id?'Edit activity':'Add activity'} size="lg" onClose={cancel} footer={<>
    <button className="btn" onClick={cancel} disabled={busy}>Cancel</button>
    <button className="btn primary" form="activity-form" disabled={busy || reading}>Save activity</button>
  </>}>
    <form id="activity-form" className="act-form" onSubmit={e=>{
      e.preventDefault()
      save({...a, max_days:a.max_days || a.min_days, links:links.split('\n').map(x=>x.trim()).filter(Boolean)},cover)
    }}>
      <Field label="Activity name"><input autoComplete="off" required maxLength={160} value={a.name} onChange={e=>update({name:e.target.value})}/></Field>
      <Field label="Category"><Choice required label="Category" options={ov.activity_categories} value={a.category} change={category=>update({category})}/></Field>
      <IconPicker activity={a} change={icon => update({icon})}/>
      <Field label="Region"><input list="activity-regions" value={a.region} onChange={e=>update({region:e.target.value})}/></Field>
      <datalist id="activity-regions">{[...new Set(ov.activities.map(x=>x.region))].map(r=><option key={r}>{r}</option>)}</datalist>
      <Field label="Difficulty"><Choice options={levels} label="Unspecified" value={a.difficulty} change={difficulty=>update({difficulty})}/></Field>
      <Field label="Minimum days"><input type="number" min="0" step="any" placeholder="e.g. 0.5" value={a.min_days || ''} onChange={e=>update({min_days:Number(e.target.value)})}/></Field>
      <Field label="Maximum days"><input type="number" min={a.min_days} step="any" placeholder="Same as minimum" value={a.max_days || ''} onChange={e=>update({max_days:Number(e.target.value)})}/></Field>
      <div className="act-wide">Best months<div className="act-months">{months.map((m,i)=><button type="button" className="btn" key={m} aria-pressed={a.best_months.includes(i+1)} onClick={()=>update({best_months:toggle(a.best_months,i+1)})}>{m}</button>)}</div></div>
      <details className="act-wide plan-day" open={!!initial.window_start}>
        <summary>Preferred dates · optional</summary>
        <div className="plan-fields">
          <Field label="Earliest start"><input type="date" min={ov.trip.start_date} max={ov.trip.end_date} value={a.window_start||''} onChange={e=>update({window_start:e.target.value,window_days:a.window_days||Math.max(1,Math.ceil(a.min_days))})}/></Field>
          <Field label="Latest finish"><input type="date" min={a.window_start||ov.trip.start_date} max={ov.trip.end_date} value={a.window_end||''} onChange={e=>update({window_end:e.target.value})}/></Field>
          <Field label="Preferred duration in days"><input type="number" min={1} value={a.window_days||''} onChange={e=>update({window_days:Number(e.target.value)})}/></Field>
          <button type="button" className="btn" onClick={()=>update({window_start:'',window_end:'',window_days:0})}>Clear window</button>
          <small className="act-wide">A window suggests dates without adding a visit to your calendar.</small>
        </div>
      </details>
      <Field label="Reservations"><Choice options={booking} label="Unknown" value={a.booking} change={booking=>update({booking})}/></Field>
      <Field label="Last verified"><input type="date" value={a.last_verified} onChange={e=>update({last_verified:e.target.value})}/></Field>
      <Field className="act-wide" label="Description"><textarea value={a.description} onChange={e=>update({description:e.target.value})}/></Field>
      <Field className="act-wide" label="Notes"><textarea rows={5} value={a.notes} onChange={e=>update({notes:e.target.value})}/></Field>
      <div className="act-wide">
        <select className="act-select" aria-label="Link a place" value="" onChange={e=>update({place_ids:toggle(a.place_ids,Number(e.target.value))})}>
          <option value="" disabled>Link a place…</option>
          {ov.places.filter(p=>!a.place_ids.includes(p.id)).sort((x,y)=>x.name.localeCompare(y.name)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {ov.places.filter(p=>a.place_ids.includes(p.id)).map(p=><button className="btn" key={p.id} type="button" onClick={()=>update({place_ids:toggle(a.place_ids,p.id)})}>{p.name} ×</button>)}
      </div>
      <Field className="act-wide" label="Source links, one per line"><textarea value={links} onChange={e=>setLinks(e.target.value)}/></Field>
      <Field label="Cover photo (up to 5 MiB)"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>choosePhoto(e.target.files?.[0])}/></Field>
      <Field label="Photo credit and licence"><input value={a.credit} onChange={e=>update({credit:e.target.value})}/></Field>
      {(cover || (cover===undefined && !!a.cover_version)) && <button type="button" className="btn" onClick={()=>{setCover('');update({credit:''})}}>Remove cover</button>}
      <label><input type="checkbox" checked={a.favourite} onChange={e=>update({favourite:e.target.checked})}/> Favourite</label>
    </form>
  </Modal>
}
