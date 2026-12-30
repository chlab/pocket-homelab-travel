import { activityIcon } from './ActivityIcon'
import type { Plan } from '../../lib/types'
import { livePlans, includesDay, moving, newPlan, sleeping } from './Planning'
import { useState } from 'react'
import { Card, useToast } from '../../components/ui'
import { Icon } from '../../components/icons'
import { api, V1 } from '../../lib/api'
import { fmtClock, fmtDate, todayISO, weekday } from '../../lib/format'
import { useTrip } from './ctx'
import type { Row } from './Itinerary'
import '../../styles/month.css'

interface Props {
  planVisit: (p:Plan)=>void
  days: string[]
  selected: string
  select: (date: string) => void
  rowsFor: (date: string) => Row[]
  dragId: number | null
  setDragId: (id: number | null) => void
  over: string | null
  setOver: (date: string | null) => void
  drop: (date: string) => Promise<void>
}

function overnightBands(week: string[], locations: Record<string,string>) {
  const bands: {location: string; col: number; length: number}[] = []
  week.forEach((day,i) => {
    const location = day && locations[day]
    if (!location) return
    const previous = bands.at(-1)
    if (previous && previous.location === location && previous.col + previous.length === i+1) {
      previous.length++
    } else {
      bands.push({location, col:i+1, length:1})
    }
  })
  return bands
}

function time(row: Row) {
  return row.when.startsWith('99:') || row.kind.startsWith('lodging') ? '' : fmtClock(row.when)
}

export function MonthGrid({ planVisit, days, selected, select, rowsFor, dragId, setDragId, over, setOver, drop }: Props) {
  const { ov, canEdit } = useTrip()
  const plans=livePlans(ov)
  const locations=sleeping(ov)
  const today = todayISO()
  const month = selected.slice(0, 7)
  const dates = days.filter(d => d.startsWith(month))
  const first = dates[0]
  const last = dates[dates.length - 1]
  const offset = (new Date(first + 'T12:00').getDay() + 6) % 7
  const weeks = Math.ceil((dates.length + offset) / 7)
  const heading = new Date(first + 'T12:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

  return <Card flush className="month-card">
    <div className="month-tools row wrap">
      <button className="btn ghost sm" aria-label="Previous month" disabled={first === days[0]} onClick={() => select(days[days.indexOf(first)-1])}><Icon name="chevron-left" /></button>
      <h2 aria-live="polite">{heading}</h2>
      <button className="btn ghost sm" aria-label="Next month" disabled={last === days[days.length-1]} onClick={() => select(days[days.indexOf(last)+1])}><Icon name="chevron-right" /></button>
      <span className="spacer" />
      <input aria-label="Jump to date" type="date" min={days[0]} max={days.at(-1)} value={selected} onChange={e => { if (days.includes(e.target.value)) select(e.target.value) }} />
    </div>
    <div className="month-week weekdays">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => <span key={d}>{d}</span>)}</div>
    {Array.from({ length: weeks }, (_, w) => {
      const week = Array.from({ length: 7 }, (_, i) => dates[w * 7 + i - offset])
      const stays = ov.lodging.flatMap(l => {
        const nights = week.filter(d => d && l.check_in && l.check_in.slice(0,10) <= d && d < l.check_out.slice(0,10))
        return nights.length ? [{ l, col: week.indexOf(nights[0]) + 1, nights }] : []
      })
      const lanes:number[]=[]
      const spans=plans.flatMap(p=>{
        const part=week.filter(d=>d&&includesDay(p,d))
        if(!part.length)return []
        const col=week.indexOf(part[0])+1
        let lane=lanes.findIndex(last=>last<col)
        if(lane<0)lane=lanes.length
        lanes[lane]=col+part.length-1
        return [{p,col,lane,part}]
      })
      const nightsAway = overnightBands(week, locations)
      const itemRow = stays.length + lanes.length + (nightsAway.length ? 3 : 2)
      return <div key={w} className="month-week">
        {week.map((d,i) => {
          if (!d) return <div key={i} className="month-blank" style={{ gridColumn: i+1, gridRow: '1 / span ' + itemRow }} />
          const rows = rowsFor(d).filter(r=>r.kind!=="plan")
          const night = locations[d]
          return <div key={d} className={'month-cell' + (over === d ? ' target' : '') + (selected === d ? ' selected' : '')}
            style={{ gridColumn: i+1, gridRow: '1 / span ' + itemRow }}
            onClick={() => {
              select(d)
              if (window.matchMedia('(max-width: 900px)').matches) {
                requestAnimationFrame(() => document.querySelector('.day-detail')?.scrollIntoView({block:'nearest'}))
              }
            }}
            onDragOver={e => { if (dragId != null || (canEdit && e.dataTransfer.types.some(t=>t.startsWith('application/x-')))) { e.preventDefault(); setOver(d) } }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null) }}
            onDrop={e => { e.preventDefault(); setOver(null)
              const activity=ov.activities.find(a=>a.id===Number(e.dataTransfer.getData('application/x-activity')))
              const move=Number(e.dataTransfer.getData('application/x-move'))
              const resize=Number(e.dataTransfer.getData('application/x-resize'))
              const visit=plans.find(p=>p.id===(move||resize))
              if (canEdit && activity) planVisit(newPlan(activity,d))
              else if (canEdit && visit) planVisit(move?moving(visit,d):{...visit,end_date:d})
              else drop(d) }}>
            <button className="month-number" aria-label={[fmtDate(d),night,...rows.map(r=>r.title)].filter(Boolean).join(', ')}
              aria-pressed={selected === d} aria-current={d === today ? 'date' : undefined}>
              <span>{Number(d.slice(-2))}</span>
            </button>
            <div className="month-items" style={{gridRow: itemRow}}>
              {rows.slice(0,3).map(r => <div key={r.key} className={'month-entry ' + r.kind + (r.place?.category === 'nature' ? ' outdoors' : '')}
                title={[time(r), r.title].filter(Boolean).join(' ')}
                draggable={canEdit && !!r.place}
                onDragStart={e => { if (r.place) { e.dataTransfer.setData('text/plain',r.title); setDragId(r.place.id) } }}
                onDragEnd={() => { setDragId(null); setOver(null) }}>
                <span aria-hidden="true">{r.kind === 'transport' ? '→' : r.icon}</span>
                <span>{time(r) && <b>{time(r)} </b>}{r.kind === 'lodging-in' ? 'Check in' : r.kind === 'lodging-out' ? 'Check out' : r.title}</span>
              </div>)}
              {rows.length>3 && <small>+{rows.length-3}</small>}
            </div>
          </div>
        })}
        {spans.map(({p,col,lane,part})=>{
          const activity=ov.activities.find(a=>a.id===p.activity_id)
          const name=p.title||activity?.name
          const first=part[0]===p.start_date
          const last=part.at(-1)===p.end_date
          return <button key={'visit'+p.id} className={'visit-bar '+p.status}
            style={{gridColumn:col+' / span '+part.length,gridRow:2+stays.length+(nightsAway.length?1:0)+lane}}
            title={name+' · '+p.status} aria-label={name+' '+p.start_date+' – '+p.end_date}
            draggable={canEdit} onDragStart={e=>e.dataTransfer.setData('application/x-move',String(p.id))}
            onDragEnd={()=>setOver(null)} onClick={()=>{select(part.includes(selected)?selected:part[0]);planVisit(p)}}>
              <span className="visit-label">{p.title?<Icon name="clipboard" size={14}/>:activityIcon(activity, 14)}{!first?'← ':p.start_time?p.start_time+' ':''}{p.status==='booked'?'✓ ':p.status==='tentative'?'? ':''}{name}{!last?' →':''}</span>
              {canEdit && last && <span className="resize-grip" title="Drag to change end date" draggable onDragStart={e=>{e.stopPropagation();e.dataTransfer.setData('application/x-resize',String(p.id))}} aria-label="Resize visit"/>}
          </button>
        })}
        {nightsAway.map(({location,col,length}) => <div key={col} className="month-stay override"
          style={{gridColumn: col+' / span '+length, gridRow: stays.length+2}}>
          <Icon name="moon" size={12}/><span>{location}</span>
        </div>)}
        {stays.map(({l,col,nights},i) => <div key={l.id} className="month-stay"
          style={{gridColumn: col+' / span '+nights.length, gridRow: i+2}}>
          <Icon name="bed" size={13}/><span>{l.name}</span>
        </div>)}
      </div>
    })}
    <div className="month-legend row wrap small"><span><Icon name="bed" size={14}/> Stay</span><span><Icon name="moon" size={13}/> Sleeping location</span><span><Icon name="arrow-right" size={14}/> Transport</span></div>
  </Card>
}

export function DayDetails({day,rows,add}: {add:()=>void;day: string;rows: Row[]}) {
  const { ov, branch, trip, canEdit:editable, edit, patch } = useTrip()
  const canEdit=editable&&trip.start_date<=day&&day<=trip.end_date
  const { toast } = useToast()
  const stays = ov.lodging.filter(l => l.check_in && l.check_in.slice(0,10) <= day && day < l.check_out.slice(0,10))
  const current = sleeping(ov)[day] || ''
  const [draft,setDraft] = useState<string | null>(null)
  const [saving,setSaving] = useState(false)
  async function save(location: string) {
    setSaving(true)
    try {
      const overnights = await api.put<Record<string,string>>(V1+'/trips/'+trip.id+'/overnights/'+day, {location})
      patch({overnights})
      setDraft(null)
    } catch (err) { toast((err as Error).message,'err') }
    finally { setSaving(false) }
  }
  return <Card title={weekday(day,true)+', '+fmtDate(day,false)} className="day-detail"
    actions={canEdit && <button className="btn sm" onClick={add}><Icon name="plus" size={14}/> Add</button>}>
    {trip.start_date<=day && day<=trip.end_date && <><h4>Overnight</h4>
    {current && <div className="row"><Icon name="moon" size={14}/>{current}</div>}
    {!current && !stays.length && <span className="muted small">No location set</span>}
    {stays.map(l => <button key={l.id} className="detail-line" onClick={()=>edit('lodging',l)}>
      <Icon name="bed" size={16}/><span>{current && 'Reserved · '}{l.name}</span>
    </button>)}
    {canEdit && branch!==0 && <small>Set the overnight in the alternative’s daily stage.</small>}
    {canEdit && !branch && (draft === null ?
      <button className="btn ghost sm" onClick={()=>setDraft(current)}>{current || stays.length ? 'Change overnight' : 'Set location'}</button> :
      <form onSubmit={e=>{e.preventDefault();save(draft.trim())}}>
        <input autoFocus aria-label="Overnight location" placeholder="Town, hut or campsite" maxLength={160} value={draft} onChange={e=>setDraft(e.target.value)}/>
        <div className="row wrap">
          <button className="btn sm primary" disabled={saving || !draft.trim()}>Save</button>
          <button type="button" className="btn sm" disabled={saving} onClick={()=>setDraft(null)}>Cancel</button>
          {ov.overnights[day] && <button type="button" className="btn sm ghost" disabled={saving} onClick={()=>save('')}>Clear</button>}
        </div>
      </form>)}
    </>}<h4>Day plan</h4>
    {!rows.length && <span className="muted small">Free day</span>}
    {rows.map(r=><button key={r.key} className="detail-line" disabled={!r.onClick} onClick={r.onClick}>
      {r.icon && <span>{r.icon}</span>}<span>{time(r) && time(r)+' · '}{r.title}
      {(r.place?.description || r.sub) && <small>{r.place?.description || r.sub}</small>}</span>
    </button>)}
  </Card>
}
