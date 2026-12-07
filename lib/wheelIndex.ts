// Picks which wheel row a stored value lands on. Stored numbers don't always
// match the option strings ("62" vs "62.0"), and a miss used to land on the
// first row — so saving without scrolling wrote the wheel's minimum.

export function wheelIndex(options: readonly string[], value: string): number {
  const exact = options.indexOf(value)
  if (exact >= 0) return exact
  const target = parseFloat(value)
  if (!Number.isFinite(target)) return 0
  let best = -1
  let bestDiff = Infinity
  options.forEach((opt, i) => {
    const n = parseFloat(opt)
    if (!Number.isFinite(n)) return
    const diff = Math.abs(n - target)
    if (diff < bestDiff) { best = i; bestDiff = diff }
  })
  return best >= 0 ? best : 0
}
