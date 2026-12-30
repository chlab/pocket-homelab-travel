import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { cap, fmtDate } from '../../lib/format'
import { api, V1 } from '../../lib/api'
import { Card, Field, Modal } from '../../components/ui'
import type { Reservation, ReservationList } from '../../lib/types'
import { useTrip } from './ctx'

const zones=['America/Vancouver','America/Edmonton','America/Whitehorse','America/Toronto','Europe/Zurich','UTC']
const statuses=['watching','ready','waitlist','booked','cancelled']
const instant=(utc:string,timeZone:string)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone,timeZoneName:'short'}).format(new Date(utc))
export function bookingDates(rows:Reservation[]) {
  return rows.filter(r=>r.markers && r.status!=='cancelled').flatMap(r=>
    [{value:r.opens,label:'Opens',r},{value:r.cancel_by,label:'Cancel by',r}].filter(x=>x.value))
}
function next(r:Reservation) {
  const dates=[r.status==='booked'?'':r.opens_utc,r.cancel_utc].filter(Boolean).sort()
  return dates.find(x=>Date.parse(x)>=Date.now())||dates.at(-1)||''
}

export function Reservations() {
  const {ov,trip,patch,canEdit}=useTrip()
  const {items,version}=ov.reservations
  const [params]=useSearchParams()
  const [r,set]=useState<Reservation|undefined>(()=>items.find(i=>i.id===Number(params.get('id'))))
  const [busy,working]=useState(false)
  const [error,fail]=useState('')
  const [deleting,remove]=useState(false)
  const [filter,show]=useState('all')
  const update=(v:Partial<Reservation>)=>r&&set({...r,...v})
  const close=()=>{set(undefined);fail('');remove(false)}
  // Preserve existing links even if the activity's booking needs have changed.
  const linkedId = items.find(item => item.id === r?.id)?.activity_id
  const bookable = ov.activities.filter(a =>
    a.id === linkedId ||
    (a.category !== 'task' && (a.booking === 'required' || a.booking === 'recommended'))
  )
  const sorted=items.filter(x=>filter==='all'||(filter==='upcoming'?x.status!=='cancelled'&&Date.parse(next(x))>=Date.now():x.status===filter))
    .sort((a,b)=>(next(a)||'z').localeCompare(next(b)||'z'))
  async function save() {
    if(!canEdit||!r||busy)return
    working(true);fail('')
    const rows=items.filter(i=>i.id!==r.id)
    if(!deleting)rows.push(r)
    try {
      const reservations=await api.put<ReservationList>(V1+'/trips/'+trip.id+'/reservations',{version,items:rows})
      patch({reservations});close()
    }catch(e){fail((e as Error).message)}finally{working(false)}
  }
  return <>
    <div className="toolbar">
      <select className="act-select" aria-label="Show reservations" value={filter} onChange={e=>show(e.target.value)}>
        <option value="all">All reservations</option><option value="upcoming">Upcoming deadlines</option>
        {statuses.map(s=><option key={s} value={s}>{cap(s)}</option>)}
      </select>
      <span className="spacer"/>
      {canEdit && <button className="btn primary" onClick={()=>set({id:Math.max(0,...items.map(x=>x.id))+1,title:'',activity_id:0,url:'',opens:'',opens_utc:'',timezone:trip.timezone||zones[0],target:'',alternatives:[],dependencies:[],confirmation:'',cancel_by:'',cancel_utc:'',status:'watching',notes:'',markers:true})}>＋ Reservation</button>}
    </div>
    {!sorted.length&&<Card title={items.length?'No matching reservations':'Track a permit or campsite'}>Keep booking launches, alternate dates and cancellation deadlines here. Opening times appear in the source time zone and Swiss time.</Card>}
    <div className="booking-list">
      {sorted.map(x=>{
        const waiting=items.filter(i=>x.dependencies.includes(i.id)&&i.status!=='booked')
        const act=ov.activities.find(a=>a.id===x.activity_id)
        return <Card key={x.id} title={x.title} actions={<button className="btn sm" onClick={()=>set(x)}>{canEdit?'Edit':'View'}</button>}>
          <div className="row wrap"><b className="badge">{cap(x.status)}</b>{x.target&&fmtDate(x.target)}
          {act && <Link to={`/trips/${trip.id}/activities?activity=${act.id}`}>{act.name}</Link>}</div>
          {waiting.length>0&&<p className="plan-warning">Waiting for {waiting.map(d=>d.title).join(' · ')}</p>}
          {[[x.opens_utc,'Opens',x.opens],[x.cancel_utc,'Cancel by',x.cancel_by]].map(([utc,label,date])=>utc&&<div key={label} className="booking-time">
            <b>{label}</b><span>{instant(utc,x.timezone)} · {x.timezone}</span>
            <span>{instant(utc,'Europe/Zurich')} · Switzerland</span>
            {x.markers&&x.status!=='cancelled'&&<Link to={`/trips/${trip.id}/itinerary?date=${date.slice(0,10)}`}>View on calendar</Link>}
          </div>)}
          {!!x.alternatives.length&&<p>Alternatives · {x.alternatives.map(d=>fmtDate(d)).join(' · ')}</p>}
          {x.url&&<a href={x.url} target="_blank" rel="noreferrer">Booking site ↗</a>}
        </Card>
      })}
    </div>
    {r&&<Modal title={r.title||'New reservation'} size="lg" onClose={close} footer={<>
      {canEdit&&items.some(i=>i.id===r.id)&&<button className="btn ghost danger-text" onClick={()=>remove(!deleting)}>{deleting?'Keep':'Delete'}</button>}
      <span className="spacer"/><button className="btn" disabled={busy} onClick={close}>Close</button>
      {canEdit&&<button className="btn primary" form="booking-form" disabled={busy}>{deleting?'Confirm deletion':'Save reservation'}</button>}
    </>}>
      <form id="booking-form" onSubmit={e=>{e.preventDefault();save()}}>
        <fieldset disabled={!canEdit||deleting||busy} className="plan-fields">
          <Field label="Reservation name"><input autoComplete="off" required value={r.title} onChange={e=>update({title:e.target.value})}/></Field>
          <Field label="Status"><select value={r.status} onChange={e=>update({status:e.target.value})}>{statuses.map(s=><option key={s} value={s}>{cap(s)}</option>)}</select></Field>
          <Field label="Activity" help="To list an outing here, set Reservations to Recommended or Required in Activities."><select value={r.activity_id} onChange={e=>update({activity_id:Number(e.target.value)})}><option value={0}>Independent</option>{bookable.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
          <Field label="Target date"><input type="date" value={r.target} onChange={e=>update({target:e.target.value})}/></Field>
          <div className="act-wide">Alternative dates
            {r.alternatives.map((d,i)=><div key={i} className="row"><input required type="date" aria-label={'Alternative '+(i+1)} value={d} onChange={e=>update({alternatives:r.alternatives.map((v,j)=>i===j?e.target.value:v)})}/><button type="button" className="btn" onClick={()=>update({alternatives:r.alternatives.filter((_,j)=>i!==j)})}>Remove</button></div>)}
            <button className="btn sm" type="button" onClick={()=>update({alternatives:[...r.alternatives,'']})}>＋ Date</button>
          </div>
          <Field label="Booking link"><input type="url" value={r.url} onChange={e=>update({url:e.target.value})}/></Field>
          <Field label="Source time zone"><input required list="zones" value={r.timezone} onChange={e=>update({timezone:e.target.value})}/><datalist id="zones">{zones.map(z=><option key={z}>{z}</option>)}</datalist></Field>
          <Field label="Opens"><input type="datetime-local" value={r.opens} onChange={e=>update({opens:e.target.value})}/></Field>
          <Field label="Cancel by"><input type="datetime-local" value={r.cancel_by} onChange={e=>update({cancel_by:e.target.value})}/></Field>
          <label className="act-wide"><input type="checkbox" checked={r.markers} onChange={e=>update({markers:e.target.checked})}/> Show on calendar using source dates</label>
          <Field label="Depends on" help="Select any required bookings."><select multiple value={r.dependencies.map(String)} onChange={e=>update({dependencies:Array.from(e.target.selectedOptions,o=>Number(o.value))})}>{items.filter(i=>i.id!==r.id).map(i=><option key={i.id} value={i.id}>{i.title}</option>)}</select></Field>
          <Field label="Confirmation reference"><input value={r.confirmation} onChange={e=>update({confirmation:e.target.value})}/></Field>
          <Field label="Notes" className="act-wide"><textarea value={r.notes} onChange={e=>update({notes:e.target.value})}/></Field>
        </fieldset>
        {error&&<p role="alert" className="callout danger">{error}</p>}
      </form>
    </Modal>}
  </>
}
