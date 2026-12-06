// Short day range ("Dec 18–24", "18–24 de dez.") in the language's own word order.
// Within one month the end date is formatted and its day is swapped for "18–24";
// across months both dates are spelled out.
export function formatDayRange(start: Date, end: Date, locale: string): string {
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
  const sameMonth = start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth()
  if (!sameMonth) {
    return `${start.toLocaleDateString(locale, opts)} – ${end.toLocaleDateString(locale, opts)}`
  }
  if (start.getDate() === end.getDate()) return end.toLocaleDateString(locale, opts)
  const parts = new Intl.DateTimeFormat(locale, opts).formatToParts(end)
  return parts
    .map((p) => (p.type === 'day' ? `${start.getDate()}–${end.getDate()}` : p.value))
    .join('')
}
