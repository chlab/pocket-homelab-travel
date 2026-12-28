import { Link } from 'react-router-dom'
import { cap, fmtDate, fmtRange, addDays } from '../../lib/format'
import type { Overview, Place, Plan, TripActivity } from '../../lib/types'
import { livePlans, includesDay } from './Planning'
import type { Marker } from '../../components/Map'

type Match = { activity: TripActivity; plans: Plan[]; points: Place[]; ferry:boolean }
type Pin = { lat:number; lng:number; names:Set<string>; matches:Match[] }
export function coordinateKey(lat:number,lng:number) {
  return lat.toFixed(5)+','+lng.toFixed(5)
}

export function activityLocations(ov:Overview,day:string,category:string,status:string) {
  const locations=new Map([...ov.places,...ov.activity_entries].map(p=>[p.id,p]))
  const pins=new Map<string,Pin>()
  const matches:Match[]=[]
  const live=livePlans(ov)
  for(const activity of ov.activities) {
    if(category && category!==activity.category)continue
    const plans=live.filter(p=>p.activity_id===activity.id)
    if(status==='planned'&&!plans.length || status==='idea'&&plans.length)continue
    if(day!=='all'&&!plans.some(p=>includesDay(p,day)))continue
    const ids=new Set(activity.place_ids)
    for(const [id,owner] of Object.entries(ov.entry_activities)) {
      if(owner===activity.id && (day==='all'||locations.get(+id)?.day_date===day))ids.add(+id)
    }
    for(const p of plans)for(const s of p.stages) {
      if(day==='all'||addDays(p.start_date,s.offset)===day) s.place_ids.forEach(id=>ids.add(id))
    }
    const points=Array.from(ids).flatMap(id=>{
      const row=locations.get(id)
      return row && row.lat!=null && row.lng!=null ? [row] : []
    })
    const ferry=/\bferr(y|ies)\b/i.test([activity.name,activity.description,activity.notes].join(' ')) ||
      ov.transport.some(t=>t.type==='ferry'&&plans.some(p=>includesDay(p,t.depart_at.slice(0,10))))
    const match={activity,plans,points,ferry}
    matches.push(match)
    for(const point of points) {
      const lat=point.lat!, lng=point.lng!
      const key=coordinateKey(lat,lng)
      const pin:Pin=pins.get(key)||{lat,lng,names:new Set<string>(),matches:[]}
      pin.names.add(point.name)
      if(!pin.matches.includes(match))pin.matches.push(match)
      pins.set(key,pin)
    }
  }
  return {matches,pins}
}

export function pinMarkers(pins:Map<string,Pin>,trip:number,escape:(s:string)=>string):Marker[]{
  return [...pins].map(([key,p])=>{
    const label=[...p.names].join(' · ')
    const items=p.matches.map(({activity:a,plans,ferry})=>{
      const links=plans.map(v=>`<a href="/trips/${trip}/itinerary?date=${encodeURIComponent(v.start_date)}">${escape(fmtDate(v.start_date,false))}</a>`)
      return `<a href="/trips/${trip}/activities?activity=${a.id}">${escape(a.name)}</a>${ferry?' · Check ferry':''}<br>${links.join(' · ')}`
    })
    return {id:'activity-'+key,lat:p.lat,lng:p.lng,label,icon:'◆',kind:p.matches.some(m=>m.plans.length)?'planned':'idea',
      popup:'<b>'+escape(label)+'</b><br>Approximate location<br>'+items.join('<br>')}
  })
}

export function LocationIndex({matches,trip}:{matches:Match[],trip:number}) {
  return <details className="activity-index" open>
    <summary>{matches.length} activities · {matches.filter(m=>!m.points.length).length} without pins</summary>
    <div>{matches.map(({activity:a,plans,points,ferry})=><article key={a.id}>
      <Link to={`/trips/${trip}/activities?activity=${a.id}`}><strong>{a.name}</strong></Link>
      <small>{[cap(a.category),a.region,ferry?'Check ferry':''].filter(Boolean).join(' · ')}</small>
      {!points.length?<small>No coordinates · link a place</small>:points.map(p=><small key={p.id}>{p.name} · ≈ {p.lat!.toFixed(4)}, {p.lng!.toFixed(4)}</small>)}
      {plans.map(p=><Link key={p.id} to={`/trips/${trip}/itinerary?date=${p.start_date}`}>{fmtRange(p.start_date,p.end_date)} →</Link>)}
    </article>)}</div>
  </details>
}
