import { activityIcon } from './ActivityIcon'
import { Alternatives } from './Alternatives'
import { bookingDates } from './Reservations'
import { useSearchParams } from 'react-router-dom'
import { AddEntry, PlanEditor, Planner, livePlans, includesDay, sleeping } from './Planning'
import type { Plan } from '../../lib/types'
import { useState } from 'react'
import { api, V1 } from '../../lib/api'
import { useApp } from '../../lib/app-context'
import type { Place } from '../../lib/types'
import { LODGING_ICONS, PLACE_ICONS, TRANSPORT_ICONS, WX_ICON } from '../../lib/types'
import { addDays, daysBetween, dateRange, fmtClock, fmtDate, fmtDateTime, fmtDuration, fmtKm, todayISO, weekday } from '../../lib/format'
import { Card, Empty, Field, Modal, useToast } from '../../components/ui'
import { Icon } from '../../components/icons'
import { useTrip } from './ctx'
import { lodgingSub, placeSub, transportSub } from './Overview'
import { PlanModal } from './ai'

import { MonthGrid, DayDetails } from './MonthGrid'

export type Row = { key: string; when: string; kind: 'deadline' | 'plan' | 'place' | 'lodging-in' | 'lodging-out' | 'transport' | 'journey' | 'visit'; icon: React.ReactNode; title: string; sub: string; place?: Place; onClick?: () => void; cls?: string }

export function Itinerary() {
  const { ov, all, branch, trip, weather, timeline, route, canEdit, edit, reload, go } = useTrip()
  const { settings } = useApp()
  const { toast } = useToast()
  const [dragId, setDragId] = useState<number | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [showRecorded, setShowRecorded] = useState(true)
  const [night, setNight] = useState('')
  const [plan, setPlan] = useState(false)
  const today = todayISO()
  const unit = settings?.distance_unit || 'km'
  const [month, setMonth] = useState(true)
  const [params]=useSearchParams()
  const [selection, select] = useState(params.get('date')||today)
  const [adding,add]=useState<string>()
  const [planning,planVisit]=useState<Plan>()
  const [unscheduling,setUnscheduling]=useState(false)
  const unplanned=ov.activities.filter(a=>!livePlans(ov).some(p=>p.activity_id===a.id)).length
  const locations = sleeping(ov)
  const markers=bookingDates(ov.reservations.items)
  const tripDays=dateRange(trip.start_date,trip.end_date)
  const extras=markers.map(m=>m.value.slice(0,10)).filter(d=>d<trip.start_date||d>trip.end_date)
  const additional=new Set(extras.map(d=>d.slice(0,7)))
  const days=[...new Set([...tripDays,...Array.from(additional).flatMap(m=>dateRange(m+'-01',addDays(m+'-01',30)).filter(d=>d.startsWith(m)))])].sort()
  if (days.length === 0) return <Empty title="Set the trip dates first">The itinerary is one column per day; places, stays and transport fall into place by date.</Empty>
  const selected = days.includes(selection) && (selection!==today||tripDays.includes(today)||params.has('date')) ? selection : trip.start_date
  const inTrip=tripDays.includes(selected)
  const used = new Set(all.plans.flatMap(p=>Object.keys(p.sources).map(Number)))
  const option=ov.branches.find(b=>b.id===branch)
  const entries = [...ov.places, ...ov.activity_entries].filter(p=>!used.has(p.id)&&(!option||p.day_date<option.start_date||p.day_date>option.end_date))
  const ideas = entries.filter(p => !p.day_date && !ov.entry_activities[p.id] && !all.places.find(x=>x.id===p.id)?.day_date)
  const rowsFor = (d: string): Row[] => {
    const rows: Row[] = []
    for(const {r,value,label} of markers) if(value.startsWith(d))rows.push({
      key:'deadline'+r.id+label,kind:'deadline',icon:'◷',when:value.slice(11,16),title:label+' · '+r.title,sub:r.timezone,
      onClick:()=>go('reservations?id='+r.id)})
    for (const visit of livePlans(ov).filter(p=>includesDay(p,d))) {
      const a=ov.activities.find(x=>x.id===visit.activity_id)
      const offset=daysBetween(visit.start_date,d)
      const s=visit.stages.find(x=>x.offset===offset)
      const routes=s?.routes.map(id=>ov.activities.find(x=>x.id===id)?.name)
      rows.push({key:'plan'+visit.id,when:offset===0 && visit.start_time || '99:000',kind:'plan',icon:visit.title?<Icon name="clipboard" size={16}/>:activityIcon(a),
        title:[visit.title||a?.name,s?.title!==(visit.title||a?.name) && s?.title].filter(Boolean).join(' · '),
        sub:[s?.description||a?.description,visit.notes,routes?.join(', '),s?.overnight].filter(Boolean).join(' · '),
        onClick:()=>planVisit(visit)})
    }
    for (const p of entries) if (p.day_date === d) rows.push({ key: `p${p.id}`, when: p.start_time || '99:' + String(p.sort_order).padStart(3, '0'), kind: 'place', icon: PLACE_ICONS[p.category] || '📍', title: p.name, sub: [p.duration_min ? fmtDuration(p.duration_min) : '', placeSub(p)].filter(Boolean).join(' · '), place: p, onClick: () => edit('place', p, { activityEntry: ov.activity_entries.some(e => e.id === p.id) }) })
    for (const t of ov.transport) if (t.depart_at.slice(0, 10) === d) rows.push({ key: `t${t.id}`, when: t.depart_at.slice(11, 16) || '00:00', kind: 'transport', icon: TRANSPORT_ICONS[t.type] || '➡️', title: t.name || `${t.from_name} → ${t.to_name}`, sub: [t.arrive_at && `arrives ${fmtDateTime(t.arrive_at, false)}`, transportSub(t)].filter(Boolean).join(' · '), onClick: () => edit('transport', t), cls: 'transport' })
    for (const l of ov.lodging) {
      if (l.check_in.slice(0, 10) === d) rows.push({ key: `li${l.id}`, when: '15:00', kind: 'lodging-in', icon: LODGING_ICONS[l.type] || '🛏', title: `Check in · ${l.name}`, sub: lodgingSub(l), onClick: () => edit('lodging', l), cls: 'lodging' })
      if (l.check_out.slice(0, 10) === d) rows.push({ key: `lo${l.id}`, when: '10:00', kind: 'lodging-out', icon: '🧳', title: `Check out · ${l.name}`, sub: l.address, onClick: () => edit('lodging', l), cls: 'lodging' })
    }
    if (showRecorded) {
      const tl = timeline.find(x => x.date === d)
      for (const e of tl?.entries || []) {
        // Dawarich stamps carry the trip's own offset; show that wall time rather than the browser's.
        const at = fmtClock(e.started_at.slice(11, 16)), end = fmtClock(e.ended_at.slice(11, 16))
        if (e.type === 'journey') rows.push({ key: `j${e.track_id}`, when: e.started_at.slice(11, 16), kind: 'journey', icon: e.dominant_mode === 'walking' ? '🚶' : e.dominant_mode === 'cycling' ? '🚲' : e.dominant_mode === 'driving' ? '🚗' : '🛰', title: `${e.dominant_mode ? e.dominant_mode[0].toUpperCase() + e.dominant_mode.slice(1) : 'Moved'} ${fmtKm(e.distance, unit)}`, sub: `${at}–${end} · ${fmtDuration(Math.round(e.duration / 60))}${e.elevation_gain ? ` · ↑${Math.round(e.elevation_gain)} m` : ''}`, cls: 'journey' })
        else rows.push({ key: `v${e.visit_id}`, when: e.started_at.slice(11, 16), kind: 'visit', icon: '📌', title: e.name && e.name !== 'Unknown Location' ? e.name : 'Stopped somewhere', sub: `${at}–${end} · ${fmtDuration(Math.round(e.duration / 60))}${e.status === 'suggested' ? ' · suggested' : ''}`, cls: 'visit' })
      }
    }
    return rows.sort((a, b) => a.when.localeCompare(b.when))
  }
  const drop = async (day: string, beforeKey?: string) => {
    if (dragId == null || (day && !tripDays.includes(day))) return
    const current = entries.filter(p => p.day_date === day && p.id !== dragId).sort((a, b) => a.sort_order - b.sort_order).map(p => p.id)
    const idx = beforeKey ? current.indexOf(Number(beforeKey.slice(1))) : -1
    if (idx >= 0) current.splice(idx, 0, dragId); else current.push(dragId)
    setDragId(null); setOver(null)
    try { await api.put<Place[]>(`${V1}/trips/${trip.id}/places/reorder`, { day, ids: current }); await reload() } catch (e) { toast((e as Error).message, 'err') }
  }
  const toggleVisited = async (p: Place) => {
    const status = p.status === 'visited' ? 'planned' : 'visited'
    try { await api.put<Place>(`${V1}/trips/${trip.id}/places/${p.id}`, { status }); await reload() } catch (e) { toast((e as Error).message, 'err') }
  }
  const hasRecorded = timeline.length > 0
  return (
    <>
    <div className="row wrap itinerary-controls">
      <div className="segmented" role="group" aria-label="Itinerary view">
        {['Month', 'List'].map((label, i) => <button key={label} aria-pressed={month === (i === 0)} className={month === (i === 0) ? 'active' : ''} onClick={() => setMonth(i === 0)}>{label}</button>)}
      </div>
      <span className="muted small">{tripDays.length} days · {entries.filter(e=>e.day_date).length + livePlans(ov).length} scheduled · {unplanned} unplanned activities</span>
      <Alternatives day={selected} jump={select}/>
      <span className="spacer" />
      {canEdit && ov.integrations.ai.configured && <button type="button" className="btn sm" onClick={() => setPlan(true)}><Icon name="sparkles" size={14} />Plan my days</button>}
      {hasRecorded && <label className="row small muted" style={{ gap: 4 }}><input type="checkbox" checked={showRecorded} onChange={e => setShowRecorded(e.target.checked)} style={{ width: 'auto' }} /> show Dawarich</label>}
    </div>
    {adding && <AddEntry day={adding} close={()=>add(undefined)} saved={select}/>}
    {planning && <PlanEditor initial={planning} unschedule={unscheduling} close={()=>{setUnscheduling(false);planVisit(undefined)}} saved={select}/>}
    <div className="itin-grid">
      {night && canEdit && !branch && <OvernightModal day={night} onClose={() => setNight('')} />}
      {plan && <PlanModal onClose={() => setPlan(false)} />}
      {month ? <MonthGrid planVisit={planVisit} {...{days, selected, select, rowsFor, dragId, setDragId, over, setOver, drop}} /> :
      <Card flush>
        <div className="pad">
          {canEdit && <div className="row wrap">
            <input aria-label="Selected day" type="date" min={trip.start_date} max={trip.end_date} value={inTrip?selected:trip.start_date} onChange={e=>select(e.target.value)}/>
            <button className="btn sm" onClick={()=>add(inTrip?selected:trip.start_date)}><Icon name="plus" size={14}/> Add</button>
          </div>}
          <span className="muted small">Drag entries between days to reschedule · tick when visited</span>
          {days.filter(d=>tripDays.includes(d)||extras.includes(d)).map((d) => {
            const i=tripDays.indexOf(d)
            const rows = rowsFor(d)
            const location = locations[d]
            const wx = weather.find(w => w.date === d)
            const km = route?.days_km?.[d]
            return (
              <div key={d} className={`day ${d === today ? 'today' : ''}`}>
                <div className="day-head">
                  <h3>{i<0?'Deadline':'Day '+(i+1)}{d === today && ' · today'}</h3>
                  <div className="muted">{weekday(d, true)}, {fmtDate(d, false)}</div>
                  {location && <div className="night-location"><Icon name="moon" size={14} />{location}</div>}
                  {i >= 0 && canEdit && !branch && <button type="button" className="btn ghost sm" onClick={() => setNight(d)}>
                    {!location && <Icon name="moon" size={14} />}{location ? 'Edit overnight' : 'Set overnight'}
                  </button>}
                  {(wx || km) && <div className="wx">{wx && <span><span className="big">{WX_ICON(wx.code)}</span> {Math.round(wx.tmax)}° <span className="muted">/ {Math.round(wx.tmin)}°</span></span>}{km != null && km > 0 && <span className="muted" title="Recorded by Dawarich"><Icon name="route" size={13} />{fmtKm(km, unit)}</span>}</div>}
                </div>
                <div className={`day-items ${over === d ? 'over' : ''}`} onDragOver={e => { if (dragId != null) { e.preventDefault(); setOver(d) } }} onDragLeave={() => setOver(o => o === d ? null : o)} onDrop={e => { e.preventDefault(); drop(d) }}>
                  {rows.length === 0 && <div className="item ghost" onClick={() => canEdit && tripDays.includes(d) && add(d)}>Free day{canEdit && ' — click to add something or drop a place here'}</div>}
                  {rows.map(r => (
                    <div key={r.key} className={`item ${r.kind === 'journey' || r.kind === 'visit' ? 'recorded' : ''} ${dragId != null && r.place?.id === dragId ? 'dragging' : ''}`} draggable={canEdit && !!r.place} onDragStart={() => r.place && setDragId(r.place.id)} onDragEnd={() => { setDragId(null); setOver(null) }}
                      onDragOver={e => { if (dragId != null && r.place) { e.preventDefault(); e.stopPropagation(); setOver(d) } }} onDrop={e => { if (r.place) { e.preventDefault(); e.stopPropagation(); drop(d, r.key) } }} onClick={r.onClick}>
                      <span className="time">{r.when.startsWith('99:') ? '' : fmtClock(r.when)}</span>
                      {r.icon && <span className={`ico ${r.cls || ''} ${r.place?.status === 'visited' ? 'visited' : ''}`}>{r.icon}</span>}
                      <span className="txt"><span className="title">{r.title}{r.place?.status === 'booked' && <span className="badge warn">booked</span>}{r.place?.status === 'skipped' && <span className="badge">skipped</span>}</span>{r.sub && <span className="sub">{r.sub}</span>}</span>
                      {r.place && canEdit && <span className={`check ${r.place.status === 'visited' ? 'on' : ''}`} title={r.place.status === 'visited' ? 'Visited' : 'Mark visited'} onClick={e => { e.stopPropagation(); toggleVisited(r.place!) }}>{r.place.status === 'visited' ? <Icon name="check" size={14} strokeWidth={2.6} /> : null}</span>}
                    </div>
                  ))}
                  {rows.length > 0 && canEdit && <div className="drop" />}
                </div>
              </div>
            )
          })}
        </div>
      </Card>}
      <div>
        {month && <DayDetails editNight={() => setNight(selected)} add={()=>add(selected)} key={selected} day={selected} rows={rowsFor(selected)} />}

        {ov.plans.some(p=>p.title && p.status==='cancelled') && <details className="cancelled-entries">
          <summary>Cancelled quick entries</summary>
          {ov.plans.filter(p=>p.title && p.status==='cancelled').map(p=><button key={p.id} className="detail-line" onClick={()=>planVisit(p)}>{fmtDate(p.start_date,false)} · {p.title}</button>)}
        </details>}
        {inTrip && <Planner day={selected} open={planVisit} unschedule={p=>{setUnscheduling(true);planVisit(p)}}/>}
        <Card title={`Place ideas · ${ideas.length}`}>
          {ideas.length === 0 ? <p className="muted small">No unscheduled places.</p> : (
            <div className="day-items" onDragOver={e => { if (dragId != null) { e.preventDefault(); setOver('') } }} onDrop={e => { e.preventDefault(); drop('') }}>
              {ideas.map(p => <div key={p.id} className={`item ${dragId === p.id ? 'dragging' : ''}`} draggable={canEdit} onDragStart={e => { e.dataTransfer.setData('text/plain', p.name); setDragId(p.id) }} onDragEnd={() => { setDragId(null); setOver(null) }} onClick={() => edit('place', p, { activityEntry: ov.activity_entries.some(e => e.id === p.id) })}><span className="ico">{PLACE_ICONS[p.category] || '📍'}</span><span className="txt"><span className="title">{p.name}</span><span className="sub">{placeSub(p) || p.category}</span></span>{canEdit && <span className="drag-handle"><Icon name="grip" size={16} strokeWidth={2.8} /></span>}</div>)}
            </div>
          )}
          <p className="muted small mt-sm">Drag an idea onto a day to schedule it; drop a scheduled place here to unschedule.</p>
        </Card>
      </div>
    </div>
    </>
  )
}

function OvernightModal({ day, onClose }: { day: string; onClose: () => void }) {
  const { ov, trip, patch } = useTrip()
  const { toast } = useToast()
  const current = sleeping(ov)[day] || ''
  const [draft, setDraft] = useState(current)
  const [saving, setSaving] = useState(false)
  const stays = ov.lodging.filter(l => l.check_in && l.check_in.slice(0, 10) <= day && day < l.check_out.slice(0, 10))
  async function save(location: string) {
    setSaving(true)
    try {
      const overnights = await api.put<Record<string, string>>(`${V1}/trips/${trip.id}/overnights/${day}`, { location })
      patch({ overnights })
      onClose()
    } catch (err) {
      toast((err as Error).message, 'err')
    } finally {
      setSaving(false)
    }
  }
  return <Modal title={'Overnight · ' + fmtDate(day)} onClose={onClose}>
    <form className="grid" style={{ gap: 14 }} onSubmit={e => { e.preventDefault(); save(draft.trim()) }}>
      {stays.map(l => <div key={l.id} className="row small"><Icon name="bed" size={16} />Reserved · {l.name}</div>)}
      <Field label="Sleeping location" help="Changing this night leaves your lodging reservations untouched.">
        <input autoFocus placeholder="Town, hut or campsite" maxLength={160} value={draft} onChange={e => setDraft(e.target.value)} />
      </Field>
      <div className="form-actions">
        {ov.overnights[day] && <button type="button" className="btn ghost" disabled={saving} onClick={() => save('')}>Clear</button>}
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={saving || !draft.trim()}>Save</button>
      </div>
    </form>
  </Modal>
}
