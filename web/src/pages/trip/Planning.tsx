import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, V1 } from '../../lib/api'
import { addDays, cap, dateRange, daysBetween, fmtDate, fmtRange } from '../../lib/format'
import { Card, Field, Modal, useToast } from '../../components/ui'
import type { Plan, PlanStage, Overview, TripActivity } from '../../lib/types'
import { useTrip } from './ctx'
import './planning.css'

export function newPlan(a: TripActivity, date: string): Plan {
  return { id:0, version:0, activity_id:a.id, start_date:date, end_date:addDays(date,Math.max(0,Math.ceil(a.min_days)-1)),
    start_time:'',end_time:'',status:'scheduled',notes:'',stages:[],sources:{} }
}
export function moving(p: Plan, start: string) {
  return {...p, start_date:start, end_date:start ? addDays(start, Math.max(0,daysBetween(p.start_date,p.end_date))) : p.end_date}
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
  const {ov,trip,canEdit}=useTrip()
  const plans=ov.plans.filter(p=>p.activity_id===activity.id)
  return <div className="plan-links">
    {plans.map(p=><div key={p.id} className="row wrap">
      <Link to={`/trips/${trip.id}/itinerary?date=${p.start_date}`}>{fmtRange(p.start_date,p.end_date)}</Link>
      <button className="btn sm" onClick={()=>open(p)}>{cap(p.status)} ›</button>
    </div>)}
    {canEdit && <button className="btn sm primary" onClick={()=>open(newPlan(activity,trip.start_date))}>{plans.length?'Plan again':'Plan'}</button>}
  </div>
}

export function Planner({day,open}:{day:string;open:(p:Plan)=>void}) {
  const {ov,canEdit}=useTrip()
  const [q,search]=useState('')
  const [all,show]=useState(false)
  const available=ov.activities.filter(a=>(all||!livePlans(ov).some(p=>p.activity_id===a.id))&&
    [a.name,a.category,a.region,a.notes].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
  if(!canEdit) return null
  return <Card title="Plan an activity" className="plan-drawer">
    <input value={q} onChange={e=>search(e.target.value)} placeholder="Find an activity…" aria-label="Find an activity"/>
    <label className="small"><input type="checkbox" checked={all} onChange={e=>show(e.target.checked)}/> Include planned activities</label>
    <div className="plan-options">
      {!available.length && <p className="muted">No matching activities</p>}
      {available.map(a=><button key={a.id} className="detail-line" draggable onDragStart={e=>e.dataTransfer.setData('application/x-activity',String(a.id))} onClick={()=>open(newPlan(a,day))}>
        <span>{a.name}<small>{[cap(a.category),a.region].filter(Boolean).join(' · ')}</small></span><span>＋</span>
      </button>)}
    </div>
    <small>Choose a day or drag an idea onto the calendar.</small>
  </Card>
}

type EditorProps = { initial:Plan; close:()=>void; saved?:(d:string)=>void }
export function PlanEditor({initial,close,saved}:EditorProps) {
  const {ov,trip,canEdit,patch,reload}=useTrip()
  const {toast}=useToast()
  const [p,set]=useState(initial)
  const [busy,working]=useState(false)
  const [error,fail]=useState('')
  const [confirmed,confirm]=useState(false)
  const [removing,remove]=useState(false)
  const update=(values:Partial<Plan>)=>set(x=>({...x,...values}))
  const activity=ov.activities.find(a=>a.id===p.activity_id)!
  const dates=p.start_date&&p.end_date?dateRange(p.start_date,p.end_date):[]
  const overlaps=livePlans(ov).filter(o=>o.id!==p.id && o.start_date<=p.end_date && p.start_date<=o.end_date)
  const invalid=p.stages.some(s=>s.offset>=dates.length)||Object.values(p.sources).some(n=>n>=dates.length)
  const locked=initial.id>0&&initial.status==='booked'&&!confirmed
  function stage(offset:number,v:Partial<PlanStage>) {
    const existing=p.stages.find(s=>s.offset===offset)
    const day={...(existing || {offset,title:'',description:'',overnight:'',routes:[],place_ids:[]}),...v}
    update({stages:[...p.stages.filter(s=>s.offset!==offset),day].sort((a,b)=>a.offset-b.offset)})
  }
  async function save() {
    if(!canEdit||busy||locked)return
    working(true);fail('')
    const base=V1+'/trips/'+trip.id+'/plans'
    const url=base+'/'+p.id+'?version='+initial.version+'&confirm='+confirmed
    try{
      const plans = removing ? await api.del<Plan[]>(url) : p.id ? await api.put<Plan[]>(url,p) : await api.post<Plan[]>(base,p)
      patch({plans})
      if(Object.keys(initial.sources).length)await reload()
      toast(removing?'Plan removed. Activity kept.':'Plan saved')
      saved?.(removing?initial.start_date:p.start_date)
      close()
    }catch(e){fail((e as Error).message)}
    finally{working(false)}
  }
  return <Modal title={activity.name} onClose={close} size="lg" footer={<>
    {canEdit && !!p.id && <button disabled={busy} className="btn ghost danger-text" onClick={()=>remove(!removing)}>{removing?'Keep plan':'Unschedule'}</button>}
    <span className="spacer"/><button className="btn" onClick={close} disabled={busy}>{canEdit?'Cancel':'Close'}</button>
    {canEdit && <button className="btn primary" type="submit" form="plan-form" disabled={busy||locked||(!removing&&invalid)}>{removing?'Confirm removal':'Save plan'}</button>}
  </>}>
    <form id="plan-form" className="plan-form" onSubmit={e=>{e.preventDefault();save()}}>
      <div className="row wrap"><Link to={`/trips/${trip.id}/activities?activity=${activity.id}`} onClick={close}>Activity details ↗</Link>
        <span className="muted">{dates.length} {dates.length===1?'day':'days'}</span></div>
      {removing && <div className="callout">Remove this visit and its stages from the calendar? The library activity stays.</div>}
      {initial.status==='booked' && canEdit && <label><input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/> I intend to change this booked visit</label>}
      <fieldset disabled={!canEdit||busy||removing} className="plan-fields">
        <Field label="Start date"><input type="date" required min={trip.start_date} max={trip.end_date} value={p.start_date} onChange={e=>set(moving(p,e.target.value))}/></Field>
        <Field label="End date"><input type="date" required min={p.start_date||trip.start_date} max={trip.end_date} value={p.end_date} onChange={e=>update({end_date:e.target.value})}/></Field>
        <Field label="Start time"><input type="time" value={p.start_time} onChange={e=>update({start_time:e.target.value})}/></Field>
        <Field label="End time"><input type="time" value={p.end_time} onChange={e=>update({end_time:e.target.value})}/></Field>
        <Field label="Status"><select className="act-select" value={p.status} onChange={e=>update({status:e.target.value as Plan['status']})}>
          {['tentative','scheduled','booked','completed','cancelled'].map(v=><option key={v} value={v}>{cap(v)}</option>)}
        </select></Field>
        <Field label="Visit notes" className="act-wide"><textarea value={p.notes} onChange={e=>update({notes:e.target.value})}/></Field>
        {overlaps.length>0 && <div className="act-wide plan-warning">Also planned · {overlaps.map(o=>ov.activities.find(a=>a.id===o.activity_id)?.name).join(', ')}</div>}
        {invalid && <div className="act-wide callout danger">The new dates exclude a stage. Keep all imported days or clear later manual stages first.</div>}
        <div className="act-wide">
          <b>Daily stages</b>
          {dates.map((d,n)=>{
            const s=p.stages.find(s=>s.offset===n)
            return <details key={n} className="plan-day">
              <summary>{fmtDate(d,false)} · {s?.title || 'Day '+(n+1)}{s?.overnight && ' · ☾ '+s.overnight}</summary>
              <div className="plan-fields">
                <Field label="Stage"><input value={s?.title||''} onChange={e=>stage(n,{title:e.target.value})}/></Field>
                <Field label="Overnight"><input value={s?.overnight||''} onChange={e=>stage(n,{overnight:e.target.value})}/></Field>
                <Field label="Description" className="act-wide"><textarea value={s?.description||''} onChange={e=>stage(n,{description:e.target.value})}/></Field>
                {(['place_ids','routes'] as const).map(key=><Field key={key} label={key==='routes'?'Related activities':'Places'}>
                  <select multiple value={(s?.[key]||[]).map(String)} onChange={e=>stage(n,{[key]:Array.from(e.target.selectedOptions,o=>Number(o.value))})}>
                    {(key==='routes'?ov.activities.filter(a=>a.id!==activity.id):ov.places).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                </Field>)}
                {s && <button className="btn sm" type="button" onClick={()=>update({stages:p.stages.filter(x=>x!==s)})}>Clear stage</button>}
              </div>
            </details>
          })}
        </div>
      </fieldset>
      {error && <p className="callout danger" role="alert">{error}</p>}
    </form>
  </Modal>
}
