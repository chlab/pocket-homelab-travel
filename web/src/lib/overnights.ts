// Consecutive nights in the same location share one row below bookings.
export function overnightBands(week: string[], locations: Record<string, string>) {
  const bands: { location: string; column: number; length: number }[] = []
  week.forEach((day, index) => {
    const location = day && locations[day]
    if (!location) return
    const previous = bands.at(-1)
    const column = index + 1
    if (previous && previous.location === location && previous.column + previous.length === column) {
      previous.length++
    } else {
      bands.push({ location, column, length: 1 })
    }
  })
  return bands
}
