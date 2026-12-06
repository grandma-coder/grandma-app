/**
 * Analytics Data — fetches real child_logs from Supabase
 * and transforms them into chart-ready structures for KidsAnalytics.
 */

import { childAgeMonths } from './childAge'
import { shortDayMonth } from './timeFormat'
import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'
import { useChildStore } from '../store/useChildStore'
import { toDateStr } from './cycleLogic'
import { getNutritionModeForAge, buildScores } from './kidsScoring'
import { resolveSex, type Sex } from './growthStandards'
import { parseDurationMinutes } from './kidsHandoff'
import { normalizeSleepQuality } from './sleepQuality'
import { dateLoc } from './kpLocale'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ChildLog {
  id: string
  child_id: string
  date: string
  type: string
  value: string | null
  notes: string | null
  photos: string[]
  created_at: string
}

/**
 * Nutrition analytics adapt to the child's age:
 *  - "milk"   (<6 months)      → breast + bottle feed frequency, amount, no solids
 *  - "mixed"  (6–12 months)    → milk feeds + introducing solids (variety matters)
 *  - "solids" (12+ months)     → meal quality, variety, and frequency
 */
export type NutritionMode = 'milk' | 'mixed' | 'solids'

export interface NutritionData {
  mode: NutritionMode
  /** Meal frequency per day — for milk phase this is breast+bottle sessions. */
  mealFrequency: number[]
  /** Quality counts per day (eaten well / a little / refused). Solids only. */
  eatQuality: { good: number[]; little: number[]; none: number[] }
  topFoods: { label: string; count: number }[]
  /** Milk-phase extras — breast sessions + bottle volume per day. */
  breastSessions: number[]
  bottleSessions: number[]
  bottleMlPerDay: number[]
  /** Target feeds/day for the child's age (used to score frequency). */
  feedTarget: number
  weekLabels: string[]
  hasData: boolean
}

export interface SleepData {
  dailyHours: number[]
  qualityCounts: { great: number; good: number; restless: number; poor: number }
  weekLabels: string[]
  avgHours: number
  hasData: boolean
}

export interface MoodData {
  dailyCounts: Record<string, number[]>
  dominantMoods: { mood: string; count: number }[]
  weekLabels: string[]
  hasData: boolean
}

export interface HealthData {
  recentEvents: { date: string; type: string; label: string }[]
  weeklyFrequency: number[]
  /** Genuine concern signals only (fever-range temperature, injury/doctor/sick
   * notes) — routine logging (a normal temp reading, a routine medicine dose)
   * does NOT count here. `scoreHealth` penalizes this, never `weeklyFrequency`. */
  concernEvents: number
  /** Dated fever/injury/doctor events backing `concernEvents` — enough to
   * compute frequency, recency, clustering, and recovery from, without
   * re-deriving concern classification from raw logs downstream (see
   * `lib/kidsPillarInsights.ts` → `buildHealthInsight`). `date` is the raw
   * log date (YYYY-MM-DD), NOT the display-formatted date in `recentEvents`. */
  concernTimeline: { date: string; kind: 'fever' | 'injury' | 'doctor'; label: string }[]
  vaccines: { name: string; done: boolean }[]
  weekLabels: string[]
  hasData: boolean
}

export interface DiaperData {
  dailyCounts: number[]
  typeCounts: { pee: number; poop: number; mixed: number }
  colorCounts: Record<string, number>
  weekLabels: string[]
  totalCount: number
  hasData: boolean
}

export interface GrowthData {
  weights: { value: number; date: string }[]
  heights: { value: number; date: string }[]
  heads: { value: number; date: string }[]
  hasData: boolean
}

export interface RoutineComplianceData {
  weeklySkips: number[]    // skip count per day, last 7 days
  totalSkips: number
  skipRate: number         // percentage 0-100 of skips vs total scheduled
  mostSkipped: { name: string; count: number }[]
  weekLabels: string[]
  hasData: boolean
}

export interface PillarScore {
  value: number       // 0-10 scale
  label: string       // internal ordering band ('band-1'..'band-5' | 'no data') — never render; see scoreLabel
  trend: number       // percentage change from prior week (-100 to +100)
  hasData: boolean
  confidence: number  // 0..1 — how much data backs this score
}

export interface ActivityData {
  activeDays: number              // days in last 7 with at least 1 session
  totalSessions: number           // total activity logs this week
  totalMinutes: number            // total logged minutes (from duration field)
  uniqueTypes: string[]           // unique activityType values
  dailySessions: number[]         // sessions per day (7 values)
  weekLabels: string[]
  hasData: boolean
}

export interface WellnessScores {
  overall: number     // weighted average 0-10
  overallConfidence: number  // 0..1 aggregate
  nutrition: PillarScore
  sleep: PillarScore
  mood: PillarScore
  health: PillarScore
  growth: PillarScore
  activity: PillarScore
}

export interface AnalyticsData {
  nutrition: NutritionData
  sleep: SleepData
  mood: MoodData
  health: HealthData
  diaper: DiaperData
  routineCompliance: RoutineComplianceData
  growth: GrowthData
  activity: ActivityData
  scores: WellnessScores
  totalLogs: number
  dateRange: { from: string; to: string }
  /** Raw fetched logs for this window — feeds `computeCrossInsights` (Task 8). */
  logs: ChildLog[]
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Format a Date to local YYYY-MM-DD (matches how calendar stores log dates). */
function localDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function getLast7Days(): { dates: string[]; labels: string[] } {
  return getLastNDays(7)
}

/**
 * Build a list of the last N days with appropriate labels.
 * - N <= 14: day-of-week labels (Sun..Sat)
 * - N <= 35: short date labels (Apr 5)
 * - N > 35: date labels every ~N/7 days, others blank
 */
function getLastNDays(n: number, until?: Date): { dates: string[]; labels: string[] } {
  const dates: string[] = []
  const labels: string[] = []
  const stride = n > 35 ? Math.ceil(n / 7) : 1
  const end = until ?? new Date()
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(end)
    d.setDate(d.getDate() - i)
    dates.push(localDateStr(d))
    if (n <= 14) {
      labels.push(d.toLocaleDateString(dateLoc(), { weekday: 'short' }))
    } else if (n <= 35) {
      const mo = d.toLocaleDateString(dateLoc(), { month: 'short' })
      labels.push(`${mo} ${d.getDate()}`)
    } else {
      labels.push(i % stride === 0 ? shortDayMonth(d) : '')
    }
  }
  return { dates, labels }
}

/** Build a date range between two inclusive dates (YYYY-MM-DD output). */
function getRangeDays(fromISO: string, toISO: string): { dates: string[]; labels: string[] } {
  const from = new Date(fromISO)
  const to = new Date(toISO)
  const diffDays = Math.max(1, Math.round((to.getTime() - from.getTime()) / 86400000) + 1)
  return getLastNDays(diffDays, to)
}

// A log's `value` column is heterogeneous JSON across log types (food/sleep/
// diaper/activity/skip each carry different keys), or a bare string (mood), or
// null. Return `unknown` so callers must narrow — no unchecked `any` coercions.
type ParsedLogValue = Record<string, unknown> | unknown[] | string | number | boolean | null

function parseValue(value: string | null): ParsedLogValue {
  if (!value) return null
  try {
    return JSON.parse(value) as ParsedLogValue
  } catch {
    return value
  }
}

// Narrow a parsed value to a plain object (rejects arrays/primitives/null),
// replicating the `val && typeof val === 'object'` guard the call sites use.
function asRecord(value: ParsedLogValue): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

// ─── Transform Functions ──────────────────────────────────────────────────────

function buildNutritionData(
  logs: ChildLog[],
  dates: string[],
  labels: string[],
  ageMonths: number,
): NutritionData {
  const foodLogs = logs.filter((l) => l.type === 'food' || l.type === 'feeding')
  const { mode, feedTarget } = getNutritionModeForAge(ageMonths)

  const emptyBase = {
    mode,
    feedTarget,
    mealFrequency: Array.from({ length: dates.length }, () => 0),
    eatQuality: {
      good: Array.from({ length: dates.length }, () => 0),
      little: Array.from({ length: dates.length }, () => 0),
      none: Array.from({ length: dates.length }, () => 0),
    },
    topFoods: [] as { label: string; count: number }[],
    breastSessions: Array.from({ length: dates.length }, () => 0),
    bottleSessions: Array.from({ length: dates.length }, () => 0),
    bottleMlPerDay: Array.from({ length: dates.length }, () => 0),
    weekLabels: labels,
  }

  if (foodLogs.length === 0) {
    return { ...emptyBase, hasData: false }
  }

  const good = new Array(dates.length).fill(0)
  const little = new Array(dates.length).fill(0)
  const none = new Array(dates.length).fill(0)
  const mealFreq = new Array(dates.length).fill(0)
  const breastSessions = new Array(dates.length).fill(0)
  const bottleSessions = new Array(dates.length).fill(0)
  const bottleMl = new Array(dates.length).fill(0)
  const foodCounts: Record<string, number> = {}

  for (const log of foodLogs) {
    const dayIdx = dates.indexOf(log.date)
    if (dayIdx === -1) continue

    mealFreq[dayIdx]++
    const val = asRecord(parseValue(log.value))

    const feedType = val ? val.feedType : undefined

    if (feedType === 'breast') {
      breastSessions[dayIdx]++
    } else if (feedType === 'bottle') {
      bottleSessions[dayIdx]++
      const amount = parseFloat(String(val?.amount ?? ''))
      if (!isNaN(amount)) bottleMl[dayIdx] += amount
    }

    // Solids quality — only meaningful for mixed/solids phases.
    if (val && val.quality) {
      if (val.quality === 'ate_well') good[dayIdx]++
      else if (val.quality === 'ate_little') little[dayIdx]++
      else if (val.quality === 'did_not_eat') none[dayIdx]++

      if (typeof val.newFoodName === 'string') {
        foodCounts[val.newFoodName] = (foodCounts[val.newFoodName] || 0) + 1
      }
    }

    // Track foods from notes field (legacy 'food' logs)
    if (log.notes && log.type === 'food') {
      const name = log.notes.split(',')[0].trim()
      if (name.length > 0 && name.length < 30) {
        foodCounts[name] = (foodCounts[name] || 0) + 1
      }
    }
  }

  const topFoods = Object.entries(foodCounts)
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)

  return {
    mode,
    feedTarget,
    mealFrequency: mealFreq,
    eatQuality: { good, little, none },
    topFoods,
    breastSessions,
    bottleSessions,
    bottleMlPerDay: bottleMl,
    weekLabels: labels,
    hasData: true,
  }
}

export function buildSleepData(logs: ChildLog[], dates: string[], labels: string[]): SleepData {
  // Selected window only — the fetch reaches back ≥30 days for growth context.
  const sleepLogs = logs.filter((l) => l.type === 'sleep' && dates.includes(l.date))
  if (sleepLogs.length === 0) {
    return { dailyHours: Array.from({ length: dates.length }, () => 0), qualityCounts: { great: 0, good: 0, restless: 0, poor: 0 }, weekLabels: labels, avgHours: 0, hasData: false }
  }

  const dailyHours = new Array(dates.length).fill(0)
  const qualityCounts = { great: 0, good: 0, restless: 0, poor: 0 }

  for (const log of sleepLogs) {
    const val = asRecord(parseValue(log.value))
    const dayIdx = dates.indexOf(log.date)

    if (val) {
      const hours = (parseDurationMinutes(val.duration) ?? 0) / 60
      if (dayIdx !== -1) {
        dailyHours[dayIdx] += hours
      }

      const q = normalizeSleepQuality(val.quality)
      if (q === 'great') qualityCounts.great++
      else if (q === 'good') qualityCounts.good++
      else if (q === 'restless') qualityCounts.restless++
      else if (q === 'poor') qualityCounts.poor++
    }
  }

  // Hours per logged day in the window ("h/day"): a night plus naps is one day, not several
  // sessions — dividing by the number of logs read a 14.5h day as ~3.6h.
  const loggedDays = dailyHours.filter((h) => h > 0)
  const avgHours = loggedDays.length > 0 ? loggedDays.reduce((a, b) => a + b, 0) / loggedDays.length : 0

  return {
    dailyHours,
    qualityCounts,
    weekLabels: labels,
    avgHours,
    hasData: true,
  }
}

export function buildMoodData(logs: ChildLog[], dates: string[], labels: string[]): MoodData {
  // Selected window only — the fetch reaches back ≥30 days for growth context.
  const moodLogs = logs.filter((l) => l.type === 'mood' && dates.includes(l.date))
  if (moodLogs.length === 0) {
    return { dailyCounts: {}, dominantMoods: [], weekLabels: labels, hasData: false }
  }

  const allMoods = ['happy', 'calm', 'energetic', 'fussy', 'cranky']
  const dailyCounts: Record<string, number[]> = {}
  for (const m of allMoods) dailyCounts[m] = new Array(dates.length).fill(0)
  const moodTotals: Record<string, number> = {}

  for (const log of moodLogs) {
    // Routine-tagged moods are stored as {"mood","routineId","routineName"} — read .mood, never the JSON string.
    const parsed = parseValue(log.value)
    const mood = typeof parsed === 'string' ? parsed : asRecord(parsed)?.mood
    if (!mood || typeof mood !== 'string') continue

    const moodKey = mood.toLowerCase().trim().replace(/['"]/g, '')
    moodTotals[moodKey] = (moodTotals[moodKey] || 0) + 1

    const dayIdx = dates.indexOf(log.date)
    if (dayIdx !== -1 && dailyCounts[moodKey]) {
      dailyCounts[moodKey][dayIdx]++
    }
  }

  const dominantMoods = Object.entries(moodTotals)
    .map(([mood, count]) => ({ mood, count }))
    .sort((a, b) => b.count - a.count)

  return { dailyCounts, dominantMoods, weekLabels: labels, hasData: true }
}

// Human-readable label for a health event row. Free-form "note" events store
// their value as JSON (`{ eventType, description, routineId? }` — see
// KidsLogForms), so a naive `log.value` render leaks raw JSON into the UI
// (e.g. `{"eventType":"Injury","text":"Routine visit..."}`). Parse it and use
// the description / eventType; fall back to the plain value or the type label.
function healthEventLabel(log: ChildLog, typeLabel: string): string {
  const parsed = parseValue(log.value)
  const rec = asRecord(parsed)
  if (rec) {
    const desc = typeof rec.description === 'string' ? rec.description.trim() : ''
    const evt = typeof rec.eventType === 'string' ? rec.eventType.trim() : ''
    const text = typeof rec.text === 'string' ? rec.text.trim() : ''
    return desc || text || evt || typeLabel
  }
  if (typeof parsed === 'string' && parsed.trim()) return parsed.trim()
  const notes = typeof log.notes === 'string' ? log.notes.trim() : ''
  return notes || typeLabel
}

// Kids temperature logs are entered in Celsius — HealthEventForm's placeholder
// reads "Temperature (e.g. 37.5°C)" (see components/calendar/KidsLogForms.tsx),
// so the fever threshold below is Celsius too (~100.4°F). A plain reading (no
// fever) is routine and must NOT count as a concern event.
const FEVER_THRESHOLD_C = 38.0

export function isFeverTemperature(value: string | null): boolean {
  if (!value) return false
  const raw = parseFloat(String(value).replace(',', '.'))
  if (isNaN(raw)) return false
  // Temperatures can be typed in °F (health history's placeholder invites it); anything above any
  // plausible °C reading is read as °F — so 99.1°F is not counted as a fever.
  const celsius = raw > 45 ? ((raw - 32) * 5) / 9 : raw
  return celsius >= FEVER_THRESHOLD_C
}

// Free-form health notes (Doctor visit / Injury / Other) pack their subtype
// into a JSON `eventType` — see HealthEventForm's `save()`. Only genuine
// concern subtypes count; a routine "Other" note does not.
function isConcernNote(value: string | null): boolean {
  const rec = asRecord(parseValue(value))
  const kind = String(rec?.eventType ?? '').toLowerCase()
  return kind.includes('injur') || kind.includes('doctor') || kind.includes('sick')
}

// Which `concernTimeline` bucket a concern note falls in. 'sick' notes are
// filed under 'doctor' (both read as "an illness worth a professional eye"
// in the timeline, distinct from an 'injury') — there's no separate 'sick'
// bucket in the union. Only called after `isConcernNote` has already
// confirmed the note is a genuine concern, so the fallback is unreachable
// in practice but kept honest rather than asserting non-null.
function concernNoteKind(value: string | null): 'injury' | 'doctor' {
  const rec = asRecord(parseValue(value))
  const kind = String(rec?.eventType ?? '').toLowerCase()
  return kind.includes('injur') ? 'injury' : 'doctor'
}

export function buildHealthData(logs: ChildLog[], dates: string[], labels: string[]): HealthData {
  const healthTypes = ['temperature', 'vaccine', 'medicine', 'note']
  const healthLogs = logs.filter((l) => healthTypes.includes(l.type))

  const weeklyFreq = new Array(dates.length).fill(0)
  const recentEvents: HealthData['recentEvents'] = []
  const concernTimeline: HealthData['concernTimeline'] = []
  const vaccineNames = new Set<string>()
  let concernEvents = 0

  // The fetch spans ≥30 days (concernTimeline reaches back on purpose), but the "recent care log"
  // and the concern count describe the selected window — newest first. Logs arrive oldest first,
  // so slicing took the 5 OLDEST events and counted concerns from weeks outside the window.
  const windowFrom = dates[0] ?? ''
  const windowTo = dates[dates.length - 1] ?? ''
  const inWindow = (d: string) => (!windowFrom || d >= windowFrom) && (!windowTo || d <= windowTo)
  const newestFirst = [...healthLogs].sort((a, b) => b.date.localeCompare(a.date))

  for (const log of newestFirst) {
    const dayIdx = dates.indexOf(log.date)
    if (dayIdx !== -1) weeklyFreq[dayIdx]++

    const typeLabel = log.type.charAt(0).toUpperCase() + log.type.slice(1)
    const label = healthEventLabel(log, typeLabel)
    if (inWindow(log.date)) {
      // Parse as a local day — bare 'YYYY-MM-DD' is UTC midnight and showed a day early in the Americas.
      const displayDate = new Date(log.date + 'T00:00:00').toLocaleDateString(dateLoc(), { month: 'short', day: 'numeric' })
      recentEvents.push({ date: displayDate, type: typeLabel, label })
    }

    if (log.type === 'vaccine' && log.value) {
      vaccineNames.add(typeof log.value === 'string' ? log.value : '')
    } else if (log.type === 'temperature' && isFeverTemperature(log.value)) {
      if (inWindow(log.date)) concernEvents++
      concernTimeline.push({ date: log.date, kind: 'fever', label })
    } else if (log.type === 'note' && isConcernNote(log.value)) {
      if (inWindow(log.date)) concernEvents++
      concernTimeline.push({ date: log.date, kind: concernNoteKind(log.value), label })
    }
  }

  // Chronological (oldest first) so downstream frequency/recency/recovery
  // math (`buildHealthInsight`) can rely on ordering without re-sorting.
  concernTimeline.sort((a, b) => a.date.localeCompare(b.date))

  // Standard vaccine list with logged ones marked as done
  const standardVaccines = ['HepB', 'DTaP', 'IPV', 'Hib', 'PCV13', 'RV', 'MMR', 'Varicella']
  const vaccines = standardVaccines.map((name) => ({
    name,
    done: vaccineNames.has(name) || [...vaccineNames].some((v) => v.toLowerCase().includes(name.toLowerCase())),
  }))

  return {
    recentEvents: recentEvents.slice(0, 5),
    weeklyFrequency: weeklyFreq,
    concernEvents,
    concernTimeline,
    vaccines,
    weekLabels: labels,
    hasData: healthLogs.length > 0,
  }
}

function buildGrowthData(logs: ChildLog[]): GrowthData {
  const growthLogs = logs.filter((l) => l.type === 'growth')
  if (growthLogs.length === 0) {
    return { weights: [], heights: [], heads: [], hasData: false }
  }

  const weights: GrowthData['weights'] = []
  const heights: GrowthData['heights'] = []
  const heads: GrowthData['heads'] = []

  // The growth-event writer in app/profile/health-history.tsx produces
  // bare strings like "Weight: 7.5 kg" / "Height: 78 cm" (NOT JSON), so
  // the old parseValue → typeof === 'object' gate excluded every real
  // log. Parse the same family of formats parseGrowthValue handles:
  //   "Weight: 7.5 kg"  · "weight 7,5kg"  · "16 lbs"  · "33 inches"
  // and normalize imperial → kg/cm so downstream charts always see the
  // metric unit.
  const numPattern = '([0-9]+(?:[.,][0-9]+)?)'
  const wRe = new RegExp(`weight[:\\s]+${numPattern}\\s*(kg|lbs?|lb)`, 'i')
  const hRe = new RegExp(`height[:\\s]+${numPattern}\\s*(cm|in|inches?|inch)`, 'i')
  // Head circumference — "Head: 44 cm" / "head circumference 44cm" / "44 in".
  const headRe = new RegExp(`head(?:\\s*circumference)?[:\\s]+${numPattern}\\s*(cm|in|inches?|inch)`, 'i')
  const toNum = (raw: string) => parseFloat(raw.replace(',', '.'))
  const toCm = (n: number, unit: string) => (unit === 'cm' ? n : n * 2.54)

  for (const log of growthLogs) {
    const raw = (log.value ?? '').toString()
    // Try the JSON shape first (in case a future writer adopts it)
    try {
      const val = JSON.parse(raw)
      if (val && typeof val === 'object') {
        if (val.weight) weights.push({ value: parseFloat(val.weight), date: log.date })
        if (val.height) heights.push({ value: parseFloat(val.height), date: log.date })
        if (val.head) heads.push({ value: parseFloat(val.head), date: log.date })
        continue
      }
    } catch {}
    // Bare-string fallback (current writer shape). Check head BEFORE height so
    // "head circumference" doesn't get mis-parsed — height requires the literal
    // "height" token so there's no real collision, but order is defensive.
    const headM = raw.match(headRe)
    if (headM) {
      const cm = toCm(toNum(headM[1]), headM[2].toLowerCase())
      if (Number.isFinite(cm) && cm > 0) heads.push({ value: Number(cm.toFixed(1)), date: log.date })
    }
    const wm = raw.match(wRe)
    if (wm) {
      const n = toNum(wm[1])
      const unit = wm[2].toLowerCase()
      const kg = unit === 'kg' ? n : n * 0.45359237
      if (Number.isFinite(kg) && kg > 0) weights.push({ value: Number(kg.toFixed(2)), date: log.date })
    }
    const hm = raw.match(hRe)
    if (hm) {
      const cm = toCm(toNum(hm[1]), hm[2].toLowerCase())
      if (Number.isFinite(cm) && cm > 0) heights.push({ value: Number(cm.toFixed(1)), date: log.date })
    }
  }

  weights.sort((a, b) => a.date.localeCompare(b.date))
  heights.sort((a, b) => a.date.localeCompare(b.date))
  heads.sort((a, b) => a.date.localeCompare(b.date))

  return { weights, heights, heads, hasData: weights.length > 0 || heights.length > 0 || heads.length > 0 }
}

export function buildDiaperData(logs: ChildLog[], dates: string[], labels: string[]): DiaperData {
  // Selected window only — the fetch reaches back ≥30 days, so a 7-day view counted a month of
  // diapers (and its green stools) as "this week".
  const diaperLogs = logs.filter((l) => l.type === 'diaper' && dates.includes(l.date))
  if (diaperLogs.length === 0) {
    return { dailyCounts: Array.from({ length: dates.length }, () => 0), typeCounts: { pee: 0, poop: 0, mixed: 0 }, colorCounts: {}, weekLabels: labels, totalCount: 0, hasData: false }
  }

  const dailyCounts = new Array(dates.length).fill(0)
  const typeCounts = { pee: 0, poop: 0, mixed: 0 }
  const colorCounts: Record<string, number> = {}

  for (const log of diaperLogs) {
    const dayIdx = dates.indexOf(log.date)
    if (dayIdx !== -1) dailyCounts[dayIdx]++

    const val = asRecord(parseValue(log.value))
    if (val) {
      const dt = String(val.diaperType || '') as keyof typeof typeCounts
      if (dt in typeCounts) typeCounts[dt]++

      if (val.color) {
        const c = String(val.color)
        colorCounts[c] = (colorCounts[c] || 0) + 1
      }
    }
  }

  return { dailyCounts, typeCounts, colorCounts, weekLabels: labels, totalCount: diaperLogs.length, hasData: true }
}

function buildRoutineComplianceData(logs: ChildLog[], dates: string[], labels: string[]): RoutineComplianceData {
  const skippedLogs = logs.filter((l) => l.type === 'skipped' && dates.includes(l.date))
  if (skippedLogs.length === 0) {
    return { weeklySkips: Array.from({ length: dates.length }, () => 0), totalSkips: 0, skipRate: 0, mostSkipped: [], weekLabels: labels, hasData: false }
  }

  const weeklySkips = new Array(dates.length).fill(0)
  const routineSkipCounts: Record<string, number> = {}

  for (const log of skippedLogs) {
    const dayIdx = dates.indexOf(log.date)
    if (dayIdx !== -1) weeklySkips[dayIdx]++
    try {
      const val = asRecord(parseValue(log.value))
      if (val && typeof val.routineName === 'string') {
        routineSkipCounts[val.routineName] = (routineSkipCounts[val.routineName] || 0) + 1
      }
    } catch {}
  }

  const totalSkips = skippedLogs.length
  // Skip rate: skips ÷ total routine OUTCOMES (skips + done routines) in
  // the window. Previous denominator counted ALL non-skipped logs (food,
  // sleep, mood, etc.) which made the rate trivially small for active
  // families — adherence looked great regardless of how many routines
  // were actually skipped. Now we only count logs that carry a routineId
  // tag (i.e. logs created from a routine prefill), matching skipRate's
  // unit.
  const doneRoutineLogs = logs.filter((l) => {
    if (l.type === 'skipped' || !dates.includes(l.date)) return false
    try {
      const v = asRecord(parseValue(l.value))
      return !!v?.routineId
    } catch {
      return false
    }
  }).length
  const skipRate = doneRoutineLogs + totalSkips > 0
    ? Math.round((totalSkips / (doneRoutineLogs + totalSkips)) * 100)
    : 0

  const mostSkipped = Object.entries(routineSkipCounts)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)

  return { weeklySkips, totalSkips, skipRate, mostSkipped, weekLabels: labels, hasData: true }
}

function buildActivityData(logs: ChildLog[], dates: string[], labels: string[]): ActivityData {
  const activityLogs = logs.filter((l) => l.type === 'activity' && dates.includes(l.date))
  const empty: ActivityData = { activeDays: 0, totalSessions: 0, totalMinutes: 0, uniqueTypes: [], dailySessions: new Array(dates.length).fill(0), weekLabels: labels, hasData: false }
  if (activityLogs.length === 0) return empty

  const dailySessions = new Array(dates.length).fill(0)
  let totalMinutes = 0
  const typeSet = new Set<string>()

  for (const log of activityLogs) {
    const dayIdx = dates.indexOf(log.date)
    if (dayIdx !== -1) dailySessions[dayIdx]++
    try {
      const parsed = asRecord(parseValue(log.value))
      if (typeof parsed?.activityType === 'string') typeSet.add(parsed.activityType)
      if (parsed?.duration) {
        const mins = parseDurationMinutes(parsed.duration, 'm')
        if (mins != null) totalMinutes += mins
      }
    } catch {}
  }

  return {
    activeDays: dailySessions.filter((s) => s > 0).length,
    totalSessions: dailySessions.reduce((a, b) => a + b, 0),
    totalMinutes,
    uniqueTypes: [...typeSet],
    dailySessions,
    weekLabels: labels,
    hasData: true,
  }
}

// ─── Scoring (moved to lib/kidsScoring.ts — re-exported for existing importers) ─

export {
  getAgeSleepTarget, getNutritionModeForAge, scoreLabel,
  scoreNutrition, scoreSleep, scoreMood, scoreHealth, scoreGrowth,
  scoreActivity, buildScores,
} from './kidsScoring'

// ─── Main Query Hook ──────────────────────────────────────────────────────────

export type AnalyticsRange =
  | { kind: 'last'; days: number }
  | { kind: 'custom'; from: string; to: string }

/** Compute the date window (dates[], labels[], sinceDate) for a given range. */
function computeWindow(range: AnalyticsRange): { dates: string[]; labels: string[]; sinceDate: string; toDate: string } {
  if (range.kind === 'custom') {
    const { dates, labels } = getRangeDays(range.from, range.to)
    return { dates, labels, sinceDate: range.from, toDate: range.to }
  }
  const days = Math.max(1, range.days)
  const { dates, labels } = getLastNDays(days)
  const since = new Date()
  since.setDate(since.getDate() - (days - 1))
  return { dates, labels, sinceDate: localDateStr(since), toDate: localDateStr(new Date()) }
}

export function useKidsAnalytics(
  childId: string | 'all',
  range: AnalyticsRange = { kind: 'last', days: 7 },
) {
  const children = useChildStore((s) => s.children)

  // Window for the selected range. Fetch at least 30 days for longer-term context
  // (growth trend), but scoring & charts use the explicit window.
  const window = computeWindow(range)
  const minFetchSince = (() => {
    const d = new Date()
    d.setDate(d.getDate() - 30)
    const fallback = localDateStr(d)
    return window.sinceDate < fallback ? window.sinceDate : fallback
  })()

  return useQuery<AnalyticsData>({
    queryKey: [
      'kids-analytics',
      childId,
      range.kind,
      range.kind === 'custom' ? `${range.from}_${range.to}` : String(range.days),
    ],
    queryFn: async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) throw new Error('Not authenticated')

      const childIds = childId === 'all'
        ? children.map((c) => c.id)
        : [childId]

      if (childIds.length === 0) {
        throw new Error('No children found')
      }

      // Fetch most-recent first so a 2000-row truncation (active families on
      // long ranges) drops the OLDEST rows, not the newest. The previous ASC
      // ordering silently hid the last few weeks/months on year views.
      const FETCH_LIMIT = 2000
      const { data: logs, error } = await supabase
        .from('child_logs')
        .select('id, child_id, date, type, value, notes, photos, created_at')
        .in('child_id', childIds)
        .gte('date', minFetchSince)
        .lte('date', window.toDate)
        .order('created_at', { ascending: false })
        .limit(FETCH_LIMIT)

      if (error) throw error

      // Re-sort ascending in memory so downstream builders that assume
      // chronological order behave the same as before.
      const allLogs: ChildLog[] = ((logs ?? []) as ChildLog[])
        .slice()
        .sort((a, b) => a.created_at.localeCompare(b.created_at))

      if (allLogs.length >= FETCH_LIMIT) {
        // eslint-disable-next-line no-console
        console.warn(
          `[analyticsData] fetch hit ${FETCH_LIMIT}-row cap for window ${minFetchSince}…${window.toDate}; oldest entries may be missing.`,
        )
      }
      const { dates, labels } = window

      // Derive the age of the child we're analyzing (single-child only).
      // Used to pick the right nutrition scoring mode (milk / mixed / solids).
      const selectedChild = childId === 'all' ? null : children.find((c) => c.id === childId)
      const ageMonths = selectedChild?.birthDate
        ? childAgeMonths(selectedChild.birthDate) ?? 24
        : 24

      const nutrition = buildNutritionData(allLogs, dates, labels, ageMonths)
      const sleep = buildSleepData(allLogs, dates, labels)
      const mood = buildMoodData(allLogs, dates, labels)
      const health = buildHealthData(allLogs, dates, labels)
      const diaper = buildDiaperData(allLogs, dates, labels)
      const growth = buildGrowthData(allLogs)
      const activity = buildActivityData(allLogs, dates, labels)
      const routineCompliance = buildRoutineComplianceData(allLogs, dates, labels)
      // Resolve sex from the child profile for WHO-percentile growth scoring.
      // An unresolved/unknown sex (`isFallback`) can't be placed on a
      // sex-specific curve with confidence, so pass `null` — scoreGrowth
      // treats that as lower confidence, never a silent fallback value.
      const resolvedSex = resolveSex(selectedChild?.sex)
      const sex: Sex | null = resolvedSex.isFallback ? null : resolvedSex.sex
      const scores = buildScores(nutrition, sleep, mood, health, growth, activity, ageMonths, sex)

      return {
        nutrition,
        sleep,
        mood,
        health,
        diaper,
        growth,
        activity,
        routineCompliance,
        scores,
        // Count only the selected window — the fetch reaches back ≥30 days for growth context,
        // so the raw list overstates a week (e.g. "430 logs this week").
        totalLogs: allLogs.filter((l) => l.type !== 'skipped' && l.date.slice(0, 10) >= window.sinceDate && l.date.slice(0, 10) <= window.toDate).length,
        dateRange: { from: window.sinceDate, to: window.toDate },
        logs: allLogs,
      }
    },
    staleTime: 60 * 1000,        // 1 min — charts feel live
    refetchOnWindowFocus: true,
    retry: 1,
  })
}

// ─── Pregnancy Analytics Types ────────────────────────────────────────────────

export interface PregnancyWeightEntry {
  date: string
  weight: number
}

export interface PregnancyMoodEntry {
  week: number
  mood: string
  count: number
}

export interface PregnancyKickSession {
  date: string
  kicks: number
}

export interface PregnancySymptomFreq {
  symptom: string
  count: number
}

export interface PregnancyWellbeingScore {
  sleep: number      // avg hours / 9 * 10
  mood: number       // positive moods / total * 10
  nutrition: number  // days with nutrition log / 7 * 10
  exercise: number   // days with exercise / 7 * 10
  hydration: number  // avg glasses / 8 * 10 (capped at 10)
  overall: number    // average of above
  delta: number      // change from previous week (percentage points)
}

export interface PregnancyNutritionMatrix {
  dates: string[]
  iron: boolean[]
  folic: boolean[]
  protein: boolean[]
  calcium: boolean[]
}

// ─── Pregnancy Query Hooks ────────────────────────────────────────────────────

export function usePregnancyWeightHistory(userId: string, limit = 10) {
  return useQuery({
    queryKey: ['pregnancy_weight', userId, limit],
    queryFn: async (): Promise<PregnancyWeightEntry[]> => {
      const { data, error } = await supabase
        .from('pregnancy_logs')
        .select('log_date, value')
        .eq('user_id', userId)
        .eq('log_type', 'weight')
        // Newest first so the limit keeps the latest weights, then back to oldest → newest.
        .order('log_date', { ascending: false })
        .limit(limit)
      if (error) throw error
      return (data ?? []).map(r => ({
        date: r.log_date,
        weight: parseFloat(r.value ?? '0'),
      })).filter(r => !isNaN(r.weight)).reverse()
    },
    enabled: !!userId,
  })
}

export function usePregnancyMoodTrend(userId: string, weeks = 12) {
  return useQuery({
    queryKey: ['pregnancy_mood_trend', userId, weeks],
    queryFn: async () => {
      const since = new Date()
      since.setDate(since.getDate() - weeks * 7)
      const { data, error } = await supabase
        .from('pregnancy_logs')
        .select('log_date, value')
        .eq('user_id', userId)
        .eq('log_type', 'mood')
        .gte('log_date', toDateStr(since))
        .order('log_date', { ascending: true })
      if (error) throw error
      return data ?? []
    },
    enabled: !!userId,
  })
}

export function usePregnancyKickSessions(userId: string, limit = 14) {
  return useQuery({
    queryKey: ['pregnancy_kicks', userId, limit],
    queryFn: async (): Promise<PregnancyKickSession[]> => {
      const { data, error } = await supabase
        .from('pregnancy_logs')
        .select('log_date, value')
        .eq('user_id', userId)
        .eq('log_type', 'kick_count')
        .order('log_date', { ascending: false })
        .limit(limit)
      if (error) throw error
      return (data ?? []).map(r => ({
        date: r.log_date,
        kicks: parseInt(r.value ?? '0', 10),
      })).reverse()
    },
    enabled: !!userId,
  })
}

export function usePregnancySymptomFrequency(userId: string) {
  return useQuery({
    queryKey: ['pregnancy_symptoms', userId],
    queryFn: async (): Promise<PregnancySymptomFreq[]> => {
      const { data, error } = await supabase
        .from('pregnancy_logs')
        .select('value')
        .eq('user_id', userId)
        .eq('log_type', 'symptom')
      if (error) throw error
      const counts: Record<string, number> = {}
      for (const row of data ?? []) {
        if (row.value) counts[row.value] = (counts[row.value] ?? 0) + 1
      }
      return Object.entries(counts)
        .map(([symptom, count]) => ({ symptom, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5)
    },
    enabled: !!userId,
  })
}

export function usePregnancyWellbeingScore(userId: string) {
  return useQuery({
    queryKey: ['pregnancy_wellbeing', userId],
    queryFn: async (): Promise<PregnancyWellbeingScore> => {
      const since = new Date()
      since.setDate(since.getDate() - 7)
      const sinceStr = toDateStr(since)

      const { data, error } = await supabase
        .from('pregnancy_logs')
        .select('log_date, log_type, value')
        .eq('user_id', userId)
        .gte('log_date', sinceStr)
      if (error) throw error

      const logs = data ?? []
      const sleepLogs = logs.filter(l => l.log_type === 'sleep')
      const moodLogs = logs.filter(l => l.log_type === 'mood')
      const nutritionLogs = logs.filter(l => l.log_type === 'nutrition')
      const exerciseLogs = logs.filter(l => l.log_type === 'exercise')
      const waterLogs = logs.filter(l => l.log_type === 'water')

      const positiveMoods = ['happy', 'radiant', 'energetic', 'okay']
      const avgSleepHours = sleepLogs.length > 0
        ? sleepLogs.reduce((s, l) => s + parseFloat(l.value ?? '0'), 0) / sleepLogs.length
        : 0
      const moodScore = moodLogs.length > 0
        ? (moodLogs.filter(l => positiveMoods.includes(l.value ?? '')).length / moodLogs.length) * 10
        : 0
      const nutritionScore = Math.min(10, (nutritionLogs.length / 7) * 10)
      const exerciseScore = Math.min(10, (exerciseLogs.length / 7) * 10 * 2)
      const avgWater = waterLogs.length > 0
        ? waterLogs.reduce((s, l) => s + parseInt(l.value ?? '0', 10), 0) / waterLogs.length
        : 0
      const hydrationScore = Math.min(10, (avgWater / 8) * 10)
      const sleepScore = Math.min(10, (avgSleepHours / 9) * 10)
      const overall = (sleepScore + moodScore + nutritionScore + exerciseScore + hydrationScore) / 5

      return {
        sleep: Math.round(sleepScore * 10) / 10,
        mood: Math.round(moodScore * 10) / 10,
        nutrition: Math.round(nutritionScore * 10) / 10,
        exercise: Math.round(exerciseScore * 10) / 10,
        hydration: Math.round(hydrationScore * 10) / 10,
        overall: Math.round(overall * 10),
        delta: 0,
      }
    },
    enabled: !!userId,
  })
}

export function usePregnancySleepHistory(userId: string, weeks = 4) {
  return useQuery({
    queryKey: ['pregnancy_sleep', userId, weeks],
    queryFn: async () => {
      const since = new Date()
      since.setDate(since.getDate() - weeks * 7)
      const { data, error } = await supabase
        .from('pregnancy_logs')
        .select('log_date, value')
        .eq('user_id', userId)
        .eq('log_type', 'sleep')
        .gte('log_date', toDateStr(since))
        .order('log_date', { ascending: true })
      if (error) throw error
      return (data ?? []).map(r => ({
        date: r.log_date,
        hours: parseFloat(r.value ?? '0'),
      }))
    },
    enabled: !!userId,
  })
}

export function usePregnancyHydrationHistory(userId: string, days = 7) {
  return useQuery({
    queryKey: ['pregnancy_hydration', userId, days],
    queryFn: async () => {
      const since = new Date()
      since.setDate(since.getDate() - days)
      const { data, error } = await supabase
        .from('pregnancy_logs')
        .select('log_date, value')
        .eq('user_id', userId)
        .eq('log_type', 'water')
        .gte('log_date', toDateStr(since))
        .order('log_date', { ascending: true })
      if (error) throw error
      return (data ?? []).map(r => ({
        date: r.log_date,
        glasses: parseInt(r.value ?? '0', 10),
      }))
    },
    enabled: !!userId,
  })
}

export function usePregnancyNutritionMatrix(userId: string, days = 7) {
  return useQuery({
    queryKey: ['pregnancy_nutrition', userId, days],
    queryFn: async (): Promise<PregnancyNutritionMatrix> => {
      const dates: string[] = []
      for (let i = days - 1; i >= 0; i--) {
        const d = new Date()
        d.setDate(d.getDate() - i)
        dates.push(toDateStr(d))
      }

      const since = dates[0]
      const { data, error } = await supabase
        .from('pregnancy_logs')
        .select('log_date, notes')
        .eq('user_id', userId)
        .eq('log_type', 'nutrition')
        .gte('log_date', since)
      if (error) throw error

      const logsByDate = new Map<string, string[]>()
      for (const row of data ?? []) {
        const tags: string[] = JSON.parse(row.notes ?? '[]')
        logsByDate.set(row.log_date, tags)
      }

      return {
        dates,
        iron: dates.map(d => logsByDate.get(d)?.includes('iron') ?? false),
        folic: dates.map(d => logsByDate.get(d)?.includes('folic') ?? false),
        protein: dates.map(d => logsByDate.get(d)?.includes('protein') ?? false),
        calcium: dates.map(d => logsByDate.get(d)?.includes('calcium') ?? false),
      }
    },
    enabled: !!userId,
  })
}

// ─── Pregnancy — today's log snapshot ─────────────────────────────────────

export interface TodayLogEntry {
  value: string | null
  notes: string | null
  created_at: string
}

/**
 * Today's pregnancy_logs by log_type (shared by the home and the widget). Latest row wins (water is
 * a running total); nutrition aggregates meals; kick_count sums every session — the number is
 * "kicks today" (widget label), not the last session.
 */
export function groupPregnancyTodayLogs(
  rows: Array<{ log_type: string; value: string | null; notes?: string | null; created_at: string }>,
): Record<string, TodayLogEntry> {
  const grouped: Record<string, TodayLogEntry> = {}
  // For nutrition: aggregate all rows of the day → count = meals, sum of value = total kcal
  let nutritionCount = 0
  let nutritionTotalCals = 0
  const nutritionEntries: Array<{ value: string | null; notes: string | null; created_at: string }> = []
  let kicks = 0
  let lastKick: { notes: string | null; created_at: string } | null = null
  for (const row of rows) {
    if (row.log_type === 'nutrition') {
      nutritionCount += 1
      const kcal = row.value ? parseInt(row.value, 10) : 0
      if (!isNaN(kcal)) nutritionTotalCals += kcal
      nutritionEntries.push({ value: row.value, notes: row.notes ?? null, created_at: row.created_at })
      continue
    }
    if (row.log_type === 'kick_count') {
      kicks += Number(row.value) || 0
      lastKick = { notes: row.notes ?? null, created_at: row.created_at }
      continue
    }
    grouped[row.log_type] = {
      value: row.value,
      notes: row.notes ?? null,
      created_at: row.created_at,
    }
  }
  if (lastKick) grouped['kick_count'] = { value: String(kicks), notes: lastKick.notes, created_at: lastKick.created_at }
  if (nutritionCount > 0) {
    grouped['nutrition'] = {
      value: String(nutritionCount),
      notes: JSON.stringify({ totalCals: nutritionTotalCals, entries: nutritionEntries }),
      created_at: nutritionEntries[nutritionEntries.length - 1].created_at,
    }
  }
  return grouped
}

/** Today's pregnancy_logs grouped by log_type (groupPregnancyTodayLogs). */
export function usePregnancyTodayLogs(userId: string | undefined) {
  return useQuery({
    queryKey: ['pregnancy-today-logs', userId],
    queryFn: async (): Promise<Record<string, TodayLogEntry>> => {
      if (!userId) return {}
      const today = toDateStr(new Date())
      const { data, error } = await supabase
        .from('pregnancy_logs')
        .select('log_type, value, notes, created_at')
        .eq('user_id', userId)
        .eq('log_date', today)
        .order('created_at', { ascending: true })
      if (error) throw error
      return groupPregnancyTodayLogs(data ?? [])
    },
    enabled: !!userId,
    staleTime: 30_000,
  })
}

/**
 * Returns today's child_logs for one child as a count-per-type map
 * ({ sleep: 1, feeding: 3, ... }). The kids "Today at a glance" card uses it to
 * mark chips done (count > 0) and compute the "X/Y logged today" progress. Keyed
 * on child so it refetches when the active child switches; auto-invalidated by
 * invalidateKidsLogQueries() after any save (the 'kids-' prefix matches).
 */
export function useKidsTodayLogs(childId: string | undefined) {
  return useQuery({
    queryKey: ['kids-today-logs', childId],
    queryFn: async (): Promise<Record<string, number>> => {
      if (!childId) return {}
      const today = toDateStr(new Date())
      const { data, error } = await supabase
        .from('child_logs')
        .select('type')
        .eq('child_id', childId)
        .eq('date', today)
      if (error) throw error
      const counts: Record<string, number> = {}
      for (const row of data ?? []) {
        const type = row.type as string
        counts[type] = (counts[type] ?? 0) + 1
      }
      return counts
    },
    enabled: !!childId,
    staleTime: 30_000,
  })
}

// ─── Pregnancy — calendar month logs ─────────────────────────────────────────

export interface PregnancyCalendarLog {
  id: string
  log_date: string
  log_type: string
  value: string | null
  notes: string | null
  created_at: string
}

/**
 * Returns all pregnancy_logs for a given year+month, grouped by date string.
 * Example: { '2026-04-15': [{log_type:'mood',...}, {log_type:'water',...}] }
 */
export function usePregnancyCalendarLogs(
  userId: string | undefined,
  year: number,
  month: number // 0-indexed
) {
  return useQuery({
    queryKey: ['pregnancy-calendar-logs', userId, year, month],
    queryFn: async (): Promise<Record<string, PregnancyCalendarLog[]>> => {
      if (!userId) return {}
      const from = `${year}-${String(month + 1).padStart(2, '0')}-01`
      const lastDay = new Date(year, month + 1, 0).getDate()
      const to = `${year}-${String(month + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
      const { data, error } = await supabase
        .from('pregnancy_logs')
        .select('id, log_date, log_type, value, notes, created_at')
        .eq('user_id', userId)
        .gte('log_date', from)
        .lte('log_date', to)
        .order('created_at', { ascending: true })
      if (error) throw error
      const grouped: Record<string, PregnancyCalendarLog[]> = {}
      for (const row of data ?? []) {
        // The onboarding/profile meta row (type note, value 'onboarding', due-date JSON in notes) is
        // settings, not something the user logged — keep it off the calendar.
        if (row.log_type === 'note' && row.value === 'onboarding') continue
        const key = row.log_date
        if (!grouped[key]) grouped[key] = []
        grouped[key].push(row as PregnancyCalendarLog)
      }
      return grouped
    },
    enabled: !!userId,
    staleTime: 60_000,
  })
}

// ─── Pregnancy — extra hooks for richer analytics ─────────────────────────────

export interface PregnancyExerciseEntry {
  date: string
  minutes: number
  notes: string | null
}

export function usePregnancyExerciseHistory(userId: string, days = 14) {
  return useQuery({
    queryKey: ['pregnancy_exercise', userId, days],
    queryFn: async (): Promise<PregnancyExerciseEntry[]> => {
      const since = new Date()
      since.setDate(since.getDate() - days)
      const { data, error } = await supabase
        .from('pregnancy_logs')
        .select('log_date, value, notes')
        .eq('user_id', userId)
        .eq('log_type', 'exercise')
        .gte('log_date', toDateStr(since))
        .order('log_date', { ascending: true })
      if (error) throw error
      return (data ?? []).map((r) => ({
        date: r.log_date,
        minutes: parseInt(r.value ?? '0', 10) || 0,
        notes: r.notes,
      }))
    },
    enabled: !!userId,
  })
}

export interface PregnancyContractionSession {
  date: string
  count: number
  avgIntervalMin: number | null
}

export function usePregnancyContractions(userId: string, days = 14) {
  return useQuery({
    queryKey: ['pregnancy_contractions', userId, days],
    queryFn: async (): Promise<PregnancyContractionSession[]> => {
      const since = new Date()
      since.setDate(since.getDate() - days)
      const { data, error } = await supabase
        .from('pregnancy_logs')
        .select('log_date, value, notes, created_at')
        .eq('user_id', userId)
        .eq('log_type', 'contraction')
        .gte('log_date', toDateStr(since))
        .order('log_date', { ascending: true })
      if (error) throw error
      const byDate: Record<string, { count: number; intervals: number[] }> = {}
      for (const r of data ?? []) {
        const d = r.log_date
        if (!byDate[d]) byDate[d] = { count: 0, intervals: [] }
        byDate[d].count += 1
        const interval = parseInt(r.value ?? '', 10)
        if (!isNaN(interval) && interval > 0) byDate[d].intervals.push(interval)
      }
      return Object.entries(byDate).map(([date, b]) => ({
        date,
        count: b.count,
        avgIntervalMin: b.intervals.length
          ? b.intervals.reduce((a, x) => a + x, 0) / b.intervals.length
          : null,
      }))
    },
    enabled: !!userId,
  })
}

export interface KickHourBucket {
  hour: number // 0–23
  count: number
}

export function usePregnancyKickTimeOfDay(userId: string, days = 30) {
  return useQuery({
    queryKey: ['pregnancy_kick_hours', userId, days],
    queryFn: async (): Promise<KickHourBucket[]> => {
      const since = new Date()
      since.setDate(since.getDate() - days)
      const { data, error } = await supabase
        .from('pregnancy_logs')
        .select('created_at')
        .eq('user_id', userId)
        .eq('log_type', 'kick_count')
        .gte('log_date', toDateStr(since))
      if (error) throw error
      const buckets = new Array(24).fill(0)
      for (const r of data ?? []) {
        if (!r.created_at) continue
        const h = new Date(r.created_at).getHours()
        if (h >= 0 && h < 24) buckets[h] += 1
      }
      return buckets.map((count, hour) => ({ hour, count }))
    },
    enabled: !!userId,
  })
}

export interface BirthReadiness {
  birthPlanCount: number    // birth_prep logs
  nestingCount: number      // nesting logs
  hospitalDocs: number      // vault docs in 'hospital' category
  insuranceDocs: number     // vault docs in 'insurance' category
  examDocs: number          // vault docs in 'exams' category
  emergencyCardComplete: boolean
  pct: number               // 0–100
}

export function usePregnancyBirthReadiness(userId: string) {
  return useQuery({
    queryKey: ['pregnancy_birth_readiness', userId],
    queryFn: async (): Promise<BirthReadiness> => {
      // NOTE: this used to read `vault_documents` + `emergency_cards`, which
      // never existed in the database — the queries threw on every run, so the
      // birth-readiness card was broken in production. Rebuilt on the real
      // tables: exam records live in `exams`, and the emergency card maps to a
      // primary `emergency_contacts` row. The old hospital/insurance doc
      // buckets had no backing table, so readiness is now 4 buckets.
      const [logsRes, examsRes, emergencyRes] = await Promise.all([
        supabase
          .from('pregnancy_logs')
          .select('log_type, value')
          .eq('user_id', userId)
          .in('log_type', ['birth_prep', 'nesting']),
        // Pregnancy exams only — counting every exam ever (pre-pregnancy, kids) inflated this.
        supabase
          .from('exams')
          .select('id')
          .eq('user_id', userId)
          .eq('behavior', 'pregnancy'),
        supabase
          .from('emergency_contacts')
          .select('name, phone, is_primary')
          .eq('user_id', userId)
          .eq('is_primary', true)
          .limit(1)
          .maybeSingle(),
      ])
      // Surface query failures as a real React Query error instead of silently
      // computing a false 0% readiness from empty data.
      if (logsRes.error) throw logsRes.error
      if (examsRes.error) throw examsRes.error
      const logs = logsRes.data ?? []
      const examCount = examsRes.data?.length ?? 0
      // Only tasks marked done count — the forms save not-done tasks too (value '0').
      const birthPlanCount = logs.filter((l) => l.log_type === 'birth_prep' && l.value === '1').length
      const nestingCount = logs.filter((l) => l.log_type === 'nesting' && l.value === '1').length
      const ec = emergencyRes.data
      const emergencyCardComplete = !!(ec && ec.name && ec.phone)
      // Score: 4 buckets, each up to 25%
      const buckets = [
        Math.min(birthPlanCount, 5) / 5,   // birth plan items
        Math.min(nestingCount, 8) / 8,     // nesting / hospital-bag prep
        Math.min(examCount, 4) / 4,        // exam records on file
        emergencyCardComplete ? 1 : 0,     // primary emergency contact set
      ]
      const pct = Math.round((buckets.reduce((a, b) => a + b, 0) / buckets.length) * 100)
      return {
        birthPlanCount,
        nestingCount,
        hospitalDocs: 0,
        insuranceDocs: 0,
        examDocs: examCount,
        emergencyCardComplete,
        pct,
      }
    },
    enabled: !!userId,
  })
}

export interface PregnancyWeightByWeek {
  week: number
  weight: number
}

/** Maps weight log dates → pregnancy week (computed from due date). */
export function usePregnancyWeightByWeek(userId: string, dueDate: string | null) {
  return useQuery({
    queryKey: ['pregnancy_weight_by_week', userId, dueDate],
    queryFn: async (): Promise<PregnancyWeightByWeek[]> => {
      if (!dueDate) return []
      const { data, error } = await supabase
        .from('pregnancy_logs')
        .select('log_date, value')
        .eq('user_id', userId)
        .eq('log_type', 'weight')
        .order('log_date', { ascending: true })
      if (error) throw error
      // Parse as local midnight (not UTC) to match the log_date parse below —
      // `new Date('YYYY-MM-DD')` is UTC and shifts the week boundary off-by-one.
      const conception = new Date(dueDate + 'T00:00:00')
      conception.setDate(conception.getDate() - 280)
      const out: PregnancyWeightByWeek[] = []
      for (const r of data ?? []) {
        const w = parseFloat(r.value ?? '0')
        if (!w || isNaN(w)) continue
        const logged = new Date(r.log_date + 'T00:00:00')
        const days = Math.round((logged.getTime() - conception.getTime()) / 86_400_000) // round: a DST day is 23h/25h
        const week = Math.max(0, Math.min(42, Math.floor(days / 7)))
        out.push({ week, weight: w })
      }
      return out
    },
    enabled: !!userId,
  })
}
