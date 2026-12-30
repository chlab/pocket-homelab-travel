import { Icon } from '../../components/icons'
import type { TripActivity } from '../../lib/types'

const labels = {
  boot: 'Hiking boot', climber: 'Climber', canoe: 'Canoe', kayak: 'Kayak',
  bike: 'Bicycle', tent: 'Tent', swimmer: 'Swimmer', utensils: 'Fork and knife',
  ticket: 'Ticket', landmark: 'Landmark', compass: 'Compass', clipboard: 'Clipboard',
  car: 'Car', wrench: 'Wrench', file: 'Document', backpack: 'Backpack',
  coffee: 'Coffee', ferry: 'Ferry', plane: 'Plane', train: 'Train',
  mountain: 'Mountain', route: 'Route', pin: 'Pin',
}
type SymbolName = keyof typeof labels
const defaults: Partial<Record<string, SymbolName>> = {
  hiking: 'boot', climbing: 'climber', canoeing: 'canoe', kayaking: 'kayak',
  cycling: 'bike', camping: 'tent', swimming: 'swimmer', food: 'utensils',
  events: 'ticket', culture: 'landmark', excursions: 'compass', task: 'clipboard',
}

function resolve(activity?: TripActivity) {
  if (!activity || activity.icon === 'none') return
  if (activity.icon && Object.hasOwn(labels, activity.icon)) return activity.icon as SymbolName
  return defaults[activity.category]
}

export function activityIcon(activity?: TripActivity, size = 16) {
  const name = resolve(activity)
  return name ? <Icon name={name} size={size} /> : null
}

export function IconPicker({ activity, change }: { activity: TripActivity; change: (icon: string) => void }) {
  const selected = activity.icon || ''
  const name = resolve(activity)
  return <details className="act-wide plan-day icon-picker">
    <summary>Itinerary icon <span aria-live="polite">
      {activityIcon(activity, 18)}
      {!selected && 'Automatic · '}{name ? labels[name] : 'None'}
    </span></summary>
    <div className="icon-options" role="group" aria-label="Itinerary icon">
      <button className="btn" type="button" aria-pressed={!selected} onClick={() => change('')}>Automatic</button>
      <button className="btn" type="button" aria-pressed={selected === 'none'} onClick={() => change('none')}>None</button>
      {(Object.keys(labels) as SymbolName[]).map(key =>
        <button className="btn icon-only" type="button" key={key} title={labels[key]} aria-label={labels[key]}
          aria-pressed={selected === key} onClick={() => change(key)}>
          <Icon name={key} size={19} />
        </button>)}
    </div>
    <p className="small muted">Applies to every visit. Automatic follows the activity category.</p>
  </details>
}
