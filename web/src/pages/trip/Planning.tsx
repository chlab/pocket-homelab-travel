import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, V1 } from '../../lib/api'
import { addDays, cap, dateRange, daysBetween, fmtDate, fmtRange } from '../../lib/format'
import { Card, Field, Modal, Segmented, useToast } from '../../components/ui'
import type { Plan, PlanStage, Overview, TripActivity } from '../../lib/types'
import { useTrip } from './ctx'
import { PlaceForm } from './Places'
import './planning.css'

export function newPlan(a: TripActivity, date: string): Plan {
  if(a.window_start&&a.window_end&&(date<a.window_start||addDays(date,(a.window_days||1)-1)>a.window_end))date=a.window_start
  return { id:0, version:0, title:'', activity_id:a.id, start_date:date, end_date:addDays(date,Math.max(0,Math.ceil(a.window_days||a.min_days)-1)),
    start_time:'',end_time:'',status:'scheduled',notes:'',stages:[],sources:{} }
}
export function moving(p: Plan, start: string) {
  return {...p, start_date:start, end_date:start && p.start_date && p.end_date ? addDays(start, Math.max(0,daysBetween(p.start_date,p.end_date))) : p.end_date}
}
export const livePlans = (ov: Overview) => ov.plans.filter(p=>p.status!=='cancelled')
export const includesDay = (p:Plan,d:string) => p.start_date<=d && p.end_date>=d
export function sleeping(ov: Overview) {
  const nights: Record<string,string> = {}
  for (const p of livePlans(ov)) for (const s of p.stages) {
    if (s.overnight) nights[addDays(p.start_date,s.offset)] = s.overnight
  }
  return {...nights,...ov.overnights}
}
export function PlanLinks({activity,open}: {activity:TripActivity;open:(p:Plan)=>void}) {
  const {ov,trip,canEdit,branch}=useTrip()
  const plans=ov.plans.filter(p=>p.activity_id===activity.id)
  return <div className="plan-links">
    {plans.map(p=><div key={p.id} className="row wrap">
      <Link to={`/trips/${trip.id}/itinerary?date=${p.start_date}`}>{fmtRange(p.start_date,p.end_date)}</Link>
      <button className="btn sm" onClick={()=>open(p)}>{cap(p.status)} ›</button>
    </div>)}
    {canEdit && <button className="btn sm primary" onClick={()=>open(newPlan(activity,ov.branches.find(b=>b.id===branch)?.start_date||trip.start_date))}>{plans.length?'Plan again':'Plan'}</button>}
  </div>
}

export function Planner({day,open,unschedule}:{day:string;open:(p:Plan)=>void;unschedule:(p:Plan)=>void}) {
  const {ov,canEdit}=useTrip()
  const [q,search]=useState('')
  const [all,show]=useState(false)
  const available=ov.activities.filter(a=>(all||!livePlans(ov).some(p=>p.activity_id===a.id))&&
    [a.name,a.category,a.region,a.notes].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
  const month=day.slice(0,7)
  const matches=available.filter(a=>a.window_start&&a.window_end&&a.window_start.slice(0,7)<=month&&a.window_end.slice(0,7)>=month)
  if(!canEdit) return null
  return <Card title="Plan an activity" className="plan-drawer">
    <input value={q} onChange={e=>search(e.target.value)} placeholder="Find an activity…" aria-label="Find an activity"/>
    <label className="small"><input type="checkbox" checked={all} onChange={e=>show(e.target.checked)}/> Include planned activities</label>
    {!!matches.length&&<div className="window-picks"><b>Flexible this month</b>
      {matches.map(a=><button className="detail-line" key={a.id} onClick={()=>open(newPlan(a,day))}><span>{a.name}<small>{fmtRange(a.window_start!,a.window_end!)} · {a.window_days} days</small></span>＋</button>)}
    </div>}
    <div className="plan-options">
      {!available.length && <p className="muted">No matching activities</p>}
      {available.map(a=><button key={a.id} className="detail-line" draggable onDragStart={e=>e.dataTransfer.setData('application/x-activity',String(a.id))} onClick={()=>open(newPlan(a,day))}>
        <span>{a.name}<small>{[cap(a.category),a.region].filter(Boolean).join(' · ')}</small></span><span>＋</span>
      </button>)}
    </div>
    <div className="plan-drop" onDragOver={e=>{if(e.dataTransfer.types.includes('application/x-move'))e.preventDefault()}}
      onDrop={e=>{e.preventDefault();const p=ov.plans.find(x=>x.id===Number(e.dataTransfer.getData('application/x-move')));if(p && p.activity_id)unschedule(p)}}>
      Drag a visit here to unschedule
    </div>
  </Card>
}

type EditorProps = { initial:Plan; unschedule?:boolean; close:()=>void; saved?:(d:string)=>void }
export function PlanEditor(props:EditorProps) {
  const {ov}=useTrip()
  const {initial,close}=props
  const name=initial.title || ov.activities.find(a=>a.id===initial.activity_id)?.name
  return <Modal title={name} onClose={close} size="lg">
    <PlanForm {...props}/>
  </Modal>
}

type Mode = 'Quick entry' | 'Activity' | 'Place'
export function AddEntry({day,close,saved}:{day:string;close:()=>void;saved:(date:string)=>void}) {
  const {ov,trip,reload,branch}=useTrip()
  const [mode,switchTo]=useState<Mode>('Quick entry')
  const [date,setDate]=useState(day)
  const [quick,setQuick]=useState<Plan>({id:0,version:0,activity_id:0,title:'',start_date:day,end_date:day,
    start_time:'',end_time:'',notes:'',status:'scheduled',sources:{},stages:[]})
  const [activity,setActivity]=useState<TripActivity>()
  const [placeId,setPlaceId]=useState(0)
  const ideas=ov.places.filter(p=>!p.day_date && !ov.entry_activities[p.id])
  const place=ideas.find(p=>p.id===placeId)
  const option=ov.branches.find(b=>b.id===branch && b.start_date<=date && date<=b.end_date)
  const modes:Mode[]=['Quick entry','Activity','Place']
  return <Modal title="Add to itinerary" onClose={close} size="lg">
    <Segmented label="Entry type" className="entry-modes" options={modes.map(value=>({value,label:value}))}
      value={mode} onChange={switchTo}/>
    {mode==='Quick entry' && <PlanForm initial={moving(quick,date)} close={close} saved={saved}
      changed={p=>{setQuick(p);if(p.start_date)setDate(p.start_date)}}/>}
    {mode==='Activity' && <>
      <Field label="Activity"><select className="activity-choice" autoFocus value={activity?.id||''}
        onChange={e=>setActivity(ov.activities.find(a=>a.id===Number(e.target.value)))}>
        <option value="">Choose an activity…</option>
        {[...ov.activities].sort((a,b)=>a.name.localeCompare(b.name)).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
      </select></Field>
      {activity && <PlanForm key={activity.id} initial={moving(newPlan(activity,date),date)} close={close}
        saved={saved} changed={p=>{if(p.start_date)setDate(p.start_date)}}/>}
    </>}
    {mode==='Place' && <>
      {option && <p className="plan-warning">Places are shared. Save an idea here or switch to the main itinerary to schedule it during this alternative.</p>}
      {!!ideas.length && <Field label="Place"><select className="activity-choice" value={placeId} onChange={e=>setPlaceId(Number(e.target.value))}>
        <option value={0}>New place</option>
        {ideas.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select></Field>}
      <PlaceForm key={placeId} trip={trip} item={place||null} defaults={{day_date:option?'':date}} onDay={setDate}
        onClose={close} onSaved={()=>{reload();saved(date);close()}}/>
    </>}
  </Modal>
}

function PlanForm({initial,close,saved,unschedule=false,changed}:EditorProps & {changed?:(p:Plan)=>void}) {
  const {ov,trip,canEdit,patch,reload,branch,chooseBranch,all}=useTrip()
  const {toast}=useToast()
  const [p,set]=useState<Plan>(()=>({...initial,branch_id:initial.branch_id??(ov.branches.some(b=>b.id===branch&&b.start_date<=initial.start_date&&b.end_date>=initial.start_date)?branch:0)}))
  const [busy,working]=useState(false)
  const [error,fail]=useState('')
  const [confirmed,confirm]=useState(false)
  const [removing,remove]=useState(unschedule)
  const update=(values:Partial<Plan>)=>{
    const next={...p,...values}
    set(next)
    changed?.(next)
  }
  const activity=ov.activities.find(a=>a.id===p.activity_id)
  const quick=!p.activity_id
  const dates=p.start_date&&p.end_date?dateRange(p.start_date,p.end_date):[]
  const overlaps=livePlans(all).filter(o=>o.branch_id===p.branch_id && o.id!==p.id && o.start_date<=p.end_date && p.start_date<=o.end_date)
  const excludedStage=p.stages.some(s=>s.offset>=dates.length)||Object.values(p.sources).some(n=>n>=dates.length)
  const invalid=excludedStage || (quick&&!p.title.trim())
  const locked=initial.id>0&&initial.status==='booked'&&!confirmed
  function stage(offset:number,v:Partial<PlanStage>) {
    const existing=p.stages.find(s=>s.offset===offset)
    const day={...(existing || {offset,title:'',description:'',overnight:'',routes:[],place_ids:[]}),...v}
    update({stages:[...p.stages.filter(s=>s.offset!==offset),day].sort((a,b)=>a.offset-b.offset)})
  }
  async function save() {
    if(!canEdit||busy||locked||(!removing&&invalid))return
    if(!removing && p.start_date===p.end_date && p.end_time && p.end_time<p.start_time){
      fail('End time must be after the start time.');return
    }
    working(true);fail('')
    const base=V1+'/trips/'+trip.id+'/plans'
    const url=base+'/'+p.id+'?version='+initial.version+'&confirm='+confirmed
    try{
      const plans = removing ? await api.del<Plan[]>(url) : p.id ? await api.put<Plan[]>(url,p) : await api.post<Plan[]>(base,p)
      patch({plans})
      if(Object.keys(initial.sources).length)await reload()
      toast(removing?(quick?'Entry deleted':'Plan removed. Activity kept.'):(quick?'Entry saved':'Plan saved'))
      if(!removing)chooseBranch(p.branch_id||0)
      saved?.(removing?initial.start_date:p.start_date)
      close()
    }catch(e){fail((e as Error).message);document.getElementById('plan-form')?.scrollIntoView({block:'start'})}
    finally{working(false)}
  }
  return (
    <form id="plan-form" className="plan-form" onSubmit={e=>{e.preventDefault();save()}}>
      {error && <p className="callout danger" role="alert">{error}</p>}
      {activity && <div className="row wrap"><Link to={`/trips/${trip.id}/activities?activity=${activity.id}`} onClick={close}>Activity details ↗</Link>
        <span className="muted">{dates.length} {dates.length===1?'day':'days'}</span></div>}
      {removing && <div className="callout">{quick?'Delete this entry and its notes from the itinerary?':'Remove this visit and its stages from the calendar? The library activity stays.'}</div>}
      {!!initial.id && initial.status==='booked' && canEdit && <label><input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/> I intend to change this booked entry</label>}
      <fieldset disabled={!canEdit||busy||removing} className="plan-fields">
        {quick && <Field label="Title" className="act-wide"><input required autoFocus={!p.id} value={p.title} placeholder="e.g. Test drives" onChange={e=>{
          const title=e.target.value
          const stages=p.stages.map(s=>s.offset===0 && s.title===p.title?{...s,title}:s)
          update({title,stages})
        }}/></Field>}
        {!!ov.branches.length&&<Field className="act-wide" label="Itinerary option"><select value={p.branch_id} onChange={e=>update({branch_id:Number(e.target.value)})}>
          <option value={0}>Main itinerary</option>{ov.branches.map(b=><option key={b.id} value={b.id}>{b.name} · {fmtRange(b.start_date,b.end_date)}</option>)}
        </select></Field>}
        {activity?.window_start&&activity.window_end&&<small className="act-wide">Preferred · {fmtRange(activity.window_start,activity.window_end)} · {activity.window_days} days</small>}
        <Field label="Start date"><input type="date" required min={trip.start_date} max={trip.end_date} value={p.start_date} onChange={e=>update(moving(p,e.target.value))}/></Field>
        <Field label="End date"><input type="date" required min={p.start_date||trip.start_date} max={trip.end_date} value={p.end_date} onChange={e=>update({end_date:e.target.value})}/></Field>
        <Field label="Start time"><input type="time" value={p.start_time} onChange={e=>update({start_time:e.target.value})}/></Field>
        <Field label="End time"><input type="time" value={p.end_time} onChange={e=>update({end_time:e.target.value})}/></Field>
        <Field label="Status"><select className="act-select" value={p.status} onChange={e=>update({status:e.target.value as Plan['status']})}>
          {['tentative','scheduled','booked','completed','cancelled'].map(v=><option key={v} value={v}>{cap(v)}</option>)}
        </select></Field>
        <Field label={quick?"Notes":"Visit notes"} className="act-wide"><textarea value={p.notes} onChange={e=>update({notes:e.target.value})}/></Field>
        {overlaps.length>0 && <div className="act-wide plan-warning">Also planned · {overlaps.map(o=>o.title||ov.activities.find(a=>a.id===o.activity_id)?.name).join(', ')}</div>}
        {excludedStage && <div className="act-wide callout danger">The new dates exclude a stage. Keep all imported days or clear later manual stages first.</div>}
        {(!quick||initial.stages.length>0) && <div className="act-wide">
          <b>Daily stages</b>
          {dates.map((d,n)=>{
            const s=p.stages.find(s=>s.offset===n)
            return <details key={n} className="plan-day">
              <summary>{fmtDate(d,false)} · {s?.title || 'Day '+(n+1)}{s?.overnight && ' · ☾ '+s.overnight}</summary>
              <div className="plan-fields">
                <Field label="Stage"><input value={s?.title||''} onChange={e=>stage(n,{title:e.target.value})}/></Field>
                <Field label="Overnight"><input value={s?.overnight||''} onChange={e=>stage(n,{overnight:e.target.value})}/></Field>
                <Field label="Description" className="act-wide"><textarea value={s?.description||''} onChange={e=>stage(n,{description:e.target.value})}/></Field>
                {activity && (['place_ids','routes'] as const).map(key=><Field key={key} label={key==='routes'?'Related activities':'Places'}>
                  <select multiple value={(s?.[key]||[]).map(String)} onChange={e=>stage(n,{[key]:Array.from(e.target.selectedOptions,o=>Number(o.value))})}>
                    {(key==='routes'?ov.activities.filter(a=>a.id!==activity.id):ov.places).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                </Field>)}
                {s && <button className="btn sm" type="button" onClick={()=>update({stages:p.stages.filter(x=>x!==s)})}>Clear stage</button>}
              </div>
            </details>
          })}
        </div>}
      </fieldset>
      <div className="form-actions plan-actions">
        {canEdit && !!p.id && <button type="button" disabled={busy} className="btn ghost danger-text" onClick={()=>remove(!removing)}>{removing?'Keep':quick?'Delete':'Unschedule'}</button>}
        <span className="spacer"/><button type="button" className="btn" onClick={close} disabled={busy}>{canEdit?'Cancel':'Close'}</button>
        {canEdit && <button className="btn primary" type="submit" disabled={busy||locked||(!removing&&invalid)}>{removing?(quick?'Confirm deletion':'Confirm removal'):quick?'Save entry':'Save plan'}</button>}
      </div>
    </form>
  )
}
