import { useState } from 'react'
import { api, V1 } from '../../lib/api'
import { dateRange, fmtDate, fmtRange } from '../../lib/format'
import type { Branch, Overview } from '../../lib/types'
import { Field, Modal } from '../../components/ui'
import { useTrip } from './ctx'

// Treat an outing as indivisible. A visit touching the replacement period
// stays intact in the main plan and only appears there.
export function forBranch(all:Overview,id:number):Overview {
  const b=all.branches.find(x=>x.id===id)
  const outside=(day:string)=>!b||!day||day<b.start_date||day>b.end_date
  const plans=all.plans.filter(p=>p.branch_id ? p.branch_id===b?.id : !b||p.end_date<b.start_date||p.start_date>b.end_date)
  const hidden=new Set(all.plans.filter(p=>!plans.includes(p)).flatMap(p=>Object.keys(p.sources).map(Number)))
  return {...all,plans,
    activity_entries:all.activity_entries.filter(e=>!hidden.has(e.id)),
    places:all.places.map(p=>hidden.has(p.id)||!outside(p.day_date)?{...p,day_date:''}:p),
    overnights:Object.fromEntries(Object.entries(all.overnights).filter(([d])=>outside(d)))}
}

export function Alternatives({day,jump}:{day:string;jump:(day:string)=>void}) {
  const {all,branch,chooseBranch,canEdit,patch,trip}=useTrip()
  const [compare,show]=useState(false)
  const [draft,set]=useState<Branch>()
  const [busy,working]=useState(false)
  const [error,fail]=useState('')
  const [removing,remove]=useState(false)
  const current=all.branches.find(b=>b.id===branch)
  function pick(id:number) {
    chooseBranch(id)
    const b=all.branches.find(x=>x.id===id)
    if(b)jump(b.start_date)
    show(false)
  }
  function edit(b?:Branch){
    remove(false);fail('')
    set(b||{id:0,revision:0,name:'',start_date:day>=trip.start_date&&day<=trip.end_date?day:trip.start_date,end_date:trip.end_date,notes:''})
  }
  async function save(){
    if(!draft||!canEdit||busy)return
    working(true)
    try{
      const base=V1+'/trips/'+trip.id+'/branches'
      const rows=removing?await api.del<Branch[]>(base+'/'+draft.id+'?revision='+draft.revision):draft.id?
        await api.put<Branch[]>(base+'/'+draft.id,draft):await api.post<Branch[]>(base,draft)
      patch({branches:rows})
      const b=removing?undefined:draft.id?draft:rows.at(-1)
      chooseBranch(b?.id||0)
      if(b)jump(b.start_date)
      set(undefined);show(false)
    }catch(e){fail((e as Error).message)}finally{working(false)}
  }
  return <>
    {!!all.branches.length&&<select className="act-select" aria-label="Itinerary option" value={branch} onChange={e=>pick(Number(e.target.value))}>
      <option value={0}>Main itinerary</option>
      {all.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}
    </select>}
    {(all.branches.length>0||canEdit)&&<button className="btn sm" onClick={()=>all.branches.length?show(true):edit()}>{all.branches.length?'Compare options':'＋ Alternative'}</button>}
    {draft?<Modal title={draft.id?'Edit alternative':'New alternative'} onClose={()=>set(undefined)} footer={<>
      {!!draft.id&&<button className="btn ghost danger-text" onClick={()=>remove(!removing)}>{removing?'Keep':'Delete'}</button>}
      <span className="spacer"/><button className="btn" onClick={()=>set(undefined)}>Cancel</button>
      <button className="btn primary" disabled={busy} form="alternative">{removing?'Confirm deletion':'Save alternative'}</button>
    </>}>
      <p>Choose the dates to replace. Main visits touching this period stay in the main itinerary. Actual reservations, transport and held accommodation remain visible in both.</p>
      <form id="alternative" className="plan-fields" onSubmit={e=>{e.preventDefault();save()}}>
        <Field label="Name" className="act-wide"><input required value={draft.name} onChange={e=>set({...draft,name:e.target.value})}/></Field>
        <Field label="From"><input required type="date" min={trip.start_date} max={trip.end_date} value={draft.start_date} onChange={e=>set({...draft,start_date:e.target.value})}/></Field>
        <Field label="Through"><input required type="date" min={draft.start_date} max={trip.end_date} value={draft.end_date} onChange={e=>set({...draft,end_date:e.target.value})}/></Field>
        <Field label="Notes" className="act-wide"><textarea value={draft.notes} onChange={e=>set({...draft,notes:e.target.value})}/></Field>
      </form>
      {error&&<p className="callout danger">{error}</p>}
    </Modal>:compare&&<Modal size="xl" title="Compare options" onClose={()=>show(false)}>
      <p>Each option keeps the shared itinerary outside its dates. Switch back to Main itinerary at any time.</p>
      {canEdit&&<button className="btn primary" onClick={()=>edit()}>＋ Alternative</button>}
      <div className="branch-compare">
        {all.branches.map(b=>{
          const within=(d:string)=>d>=b.start_date&&d<=b.end_date
          const overlapping=all.plans.filter(p=>p.status!=='cancelled'&&p.end_date>=b.start_date&&p.start_date<=b.end_date)
          const held=all.lodging.filter(l=>l.check_in.slice(0,10)<=b.end_date&&l.check_out.slice(0,10)>b.start_date)
          return <article key={b.id}>
            <h3>{b.name}</h3><small>{fmtRange(b.start_date,b.end_date)}</small>
            <p>{b.notes}</p>
            {[0,b.id].map(id=>{
              const plans=overlapping.filter(p=>p.branch_id===id)
              const days=new Set(plans.flatMap(p=>dateRange(p.start_date,p.end_date).filter(within)))
              return <div key={id}>
                <b>{id?b.name:'Main itinerary'} · {days.size} planned days</b>
                {plans.map(p=><div key={p.id}>{fmtDate(p.start_date,false)} · {all.activities.find(a=>a.id===p.activity_id)?.name} {p.status==='booked'?'· booked':''}</div>)}
                <button className="btn sm" onClick={()=>pick(id)}>{id===current?.id||(!current&&!id)?'Viewing':'View'} {id?'alternative':'main'}</button>
              </div>
            })}
            {held.map(l=><p key={l.id}>Held in both · {l.name}</p>)}
            {all.reservations.items.filter(r=>r.status==='booked'&&within(r.target)).map(r=><p key={r.id}>Booked · {r.title}</p>)}
            {canEdit&&<button className="btn sm" onClick={()=>edit(b)}>Edit alternative</button>}
          </article>
        })}
      </div>
    </Modal>}
  </>
}
