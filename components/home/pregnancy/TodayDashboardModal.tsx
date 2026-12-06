/**
 * TodayDashboardModal — full daily dashboard for the pregnancy home.
 *
 * Read-only view of today's logged metrics with mini-charts and
 * weekly context. Tapping a metric tile is non-interactive — logging
 * lives in the Today's Routines chips on the home screen.
 */

import { useEffect, useState } from 'react'
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native'
import Svg, { Path as SvgPath, Circle as SvgCircle } from 'react-native-svg'
import { useTheme, useDiffuseTheme, diffuseFont, getDiffuseAccent, getModeColorSoft } from '../../../constants/theme'
import { useIsDiffuse } from '../../ui/diffuse/DiffuseKit'
import { Character } from '../../characters/Characters'
import { toDateStr } from '../../../lib/cycleLogic'
import { useTranslation } from '../../../lib/i18n'
import { LogSheet } from '../../calendar/LogSheet'
import { Display, MonoCaps, Body } from '../../ui/Typography'
import { PaperCard } from '../../ui/PaperCard'
import { SiteSticker, type SiteStickerName } from '../../stickers/SiteSticker'
import { PREGNANCY_MOOD_STICKER } from '../../../lib/logStickers'
import { FadeUp } from '../../ui/Motion'
import {
  MoodFace, LogWeight, LogWater, LogSleep, LogKicks, LogNutrition, LogExercise,
} from '../../stickers/RewardStickers'
import { moodFaceVariant, moodFaceFill, moodExpression, moodBlobFill } from '../../../lib/moodFace'
import { supabase } from '../../../lib/supabase'
import type { TodayLogEntry } from '../../../lib/analyticsData'
import { dateLoc } from '../../../lib/kpLocale'

const nf = (x: number, n: number): string => x.toLocaleString(dateLoc(), { minimumFractionDigits: n, maximumFractionDigits: n, useGrouping: false })

interface Props {
  visible: boolean
  onClose: () => void
  todayLogs: Record<string, TodayLogEntry>
  weekNumber: number
  userId: string
}

interface Point { date: string; value: number }

const MOOD_STICKER: Record<string, SiteStickerName> = PREGNANCY_MOOD_STICKER

const MOOD_LABELS: Record<string, string> = {
  excited: 'Excited', happy: 'Happy', okay: 'Okay',
  anxious: 'Anxious', nauseous: 'Nauseous', energetic: 'Energetic', sad: 'Sad',
}

async function fetchHistory(userId: string, logType: string, days = 7): Promise<Point[]> {
  const since = new Date()
  since.setDate(since.getDate() - days + 1)
  const from = toDateStr(since)
  const { data } = await supabase
    .from('pregnancy_logs')
    .select('log_date, value')
    .eq('user_id', userId)
    .eq('log_type', logType)
    .gte('log_date', from)
    .order('log_date', { ascending: true })
  if (!data) return []
  return data
    .map((r) => ({ date: r.log_date as string, value: parseFloat(r.value ?? '0') }))
    .filter((r) => !isNaN(r.value))
}

function fillDays(history: Point[], days = 7): { values: number[]; labels: string[] } {
  const values: number[] = []
  const labels: string[] = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    const dateStr = toDateStr(d)
    const match = history.find((h) => h.date === dateStr)
    values.push(match ? match.value : 0)
    labels.push(d.toLocaleDateString(dateLoc(), { weekday: 'narrow' }))
  }
  return { values, labels }
}

export function TodayDashboardModal({ visible, onClose, todayLogs, weekNumber, userId }: Props) {
  const { colors, font, stickers, isDark } = useTheme()
  const diffuse = useIsDiffuse()
  const dt = useDiffuseTheme()
  const { t } = useTranslation()
  const [weightHist, setWeightHist] = useState<Point[]>([])
  const [waterHist, setWaterHist] = useState<Point[]>([])
  const [sleepHist, setSleepHist] = useState<Point[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!visible) return
    setLoading(true)
    Promise.all([
      fetchHistory(userId, 'weight'),
      fetchHistory(userId, 'water'),
      fetchHistory(userId, 'sleep'),
    ]).then(([w, h, s]) => {
      setWeightHist(w)
      setWaterHist(h)
      setSleepHist(s)
      setLoading(false)
    })
  }, [visible, userId])

  const weightVal = todayLogs['weight']?.value ? parseFloat(todayLogs['weight'].value) : null
  const waterVal = todayLogs['water']?.value ? parseInt(todayLogs['water'].value, 10) : 0
  const sleepVal = todayLogs['sleep']?.value ? parseFloat(todayLogs['sleep'].value) : null
  const kicksVal = todayLogs['kick_count']?.value ? parseInt(todayLogs['kick_count'].value, 10) : null
  const moodKey = (todayLogs['mood']?.value ?? null) as string | null
  const nutritionVal = todayLogs['nutrition']?.value ? parseInt(todayLogs['nutrition'].value, 10) : 0
  const nutritionTotalCals: number = (() => {
    const raw = todayLogs['nutrition']?.notes
    if (!raw) return 0
    try {
      const parsed = JSON.parse(raw) as { totalCals?: number }
      return typeof parsed.totalCals === 'number' ? parsed.totalCals : 0
    } catch { return 0 }
  })()
  const exerciseLogged = !!todayLogs['exercise']

  const ink = diffuse ? dt.colors.ink : colors.text
  const muted = diffuse ? dt.colors.ink3 : colors.textMuted
  const italicFont = diffuse ? diffuseFont.italic : font.italic
  // Under Diffuse the accent replaces the per-metric sticker hues; charts + bars
  // + progress use it, and tiles drop their color wash (tint=undefined = paper).
  const accent = getDiffuseAccent('preg', dt.isDark)
  const chartColor = diffuse ? accent : stickers.lilac
  const barColor = diffuse ? accent : stickers.blue
  const dropFill = diffuse ? accent : stickers.blue
  const dropMuted = diffuse ? dt.colors.line : (isDark ? colors.border : 'rgba(20,19,19,0.18)')
  const barTrack = diffuse ? dt.colors.line : 'rgba(20,19,19,0.08)'
  const tileTint = (c: string) => (diffuse ? undefined : c)

  return (
    <LogSheet
      visible={visible}
      title={t('pregnancy_todayDashboard')}
      onClose={onClose}
      chip={t('kp_pa_weekN', { n: weekNumber })}
      chipColor={diffuse ? undefined : stickers.lilac}
      sticker={diffuse ? undefined : 'bars'}
    >
      {!diffuse ? (
        <CalmBody
          moodKey={moodKey} waterVal={waterVal} sleepVal={sleepVal} nutritionVal={nutritionVal}
          nutritionTotalCals={nutritionTotalCals} exerciseLogged={exerciseLogged} kicksVal={kicksVal}
          weightVal={weightVal} weekNumber={weekNumber} loading={loading}
          weightHist={weightHist} waterHist={waterHist}
        />
      ) : (
      <View style={{ gap: 14 }}>
        {/* Mood — full-width hero tile */}
        <PaperCard tint={tileTint(stickers.yellowSoft)} radius={20} padding={18} flat>
          <View style={styles.tileHeader}>
            <MonoCaps size={10} color={muted}>{t('pregnancy_todayDash_labelMood')}</MonoCaps>
          </View>
          <View style={styles.moodRow}>
            {diffuse ? (
              <Character name="mood" size={48} face={moodExpression(moodKey)} color={moodKey ? moodBlobFill(moodKey) : stickers.yellow} />
            ) : (
              <MoodFace
                size={56}
                variant={moodKey ? moodFaceVariant(moodKey) : 'okay'}
                fill={moodKey ? moodFaceFill(moodKey) : stickers.yellow}
              />
            )}
            <View style={{ flex: 1 }}>
              <Display size={28} color={ink}>
                {moodKey ? (MOOD_LABELS[moodKey] ?? moodKey) : t('pregnancy_dashboard_notLoggedYet')}
              </Display>
              <Body size={12} color={muted} style={{ marginTop: 2, fontFamily: italicFont }}>
                {moodKey ? t('pregnancy_dashboard_howYouFelt') : t('pregnancy_dashboard_tapMoodAbove')}
              </Body>
            </View>
          </View>
        </PaperCard>

        {/* Hydration — full-width with 8 droplets */}
        <PaperCard tint={tileTint(stickers.blueSoft)} radius={20} padding={18} flat>
          <View style={styles.tileHeader}>
            {diffuse ? <Character name="water" size={16} color={dt.colors.ink3} /> : <LogWater size={20} />}
            <MonoCaps size={10} color={muted}>{t('pregnancy_todayDash_labelHydration')}</MonoCaps>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 4 }}>
            <Display size={32} color={ink}>{waterVal}</Display>
            <Body size={14} color={muted} style={{ fontFamily: italicFont }}>{t('pregnancy_dashboard_perEight')}</Body>
          </View>
          <View style={styles.dropletRow}>
            {Array.from({ length: 8 }, (_, i) => (
              <Droplet key={i} filled={i < waterVal} fill={dropFill} muted={dropMuted} ink={ink} />
            ))}
          </View>
        </PaperCard>

        {/* 2-col grid: Sleep + Meals */}
        <View style={styles.twoCol}>
          <PaperCard tint={tileTint(stickers.lilacSoft)} radius={20} padding={16} flat style={styles.colTile}>
            <View style={styles.tileHeader}>
              {diffuse ? <Character name="sleep" size={16} color={dt.colors.ink3} /> : <LogSleep size={18} />}
              <MonoCaps size={10} color={muted}>{t('pregnancy_todayDash_labelSleep')}</MonoCaps>
            </View>
            <Display size={28} color={ink} style={{ marginTop: 4 }}>
              {sleepVal !== null ? `${nf(sleepVal, 1)}h` : '—'}
            </Display>
            <Body size={11} color={muted} style={{ marginTop: 2, fontFamily: italicFont }}>
              {sleepVal !== null
                ? sleepVal >= 7 ? t('pregnancy_dashboard_restfulNight') : t('pregnancy_dashboard_couldUseMore')
                : t('pregnancy_dashboard_notLogged')}
            </Body>
            {sleepVal !== null && (
              <View style={[styles.tileBar, { backgroundColor: barTrack }]}>
                <View style={[styles.tileBarFill, {
                  width: `${Math.min(100, (sleepVal / 9) * 100)}%`,
                  backgroundColor: diffuse ? accent : stickers.lilac,
                }]} />
              </View>
            )}
          </PaperCard>

          <PaperCard tint={tileTint(stickers.peachSoft)} radius={20} padding={16} flat style={styles.colTile}>
            <View style={styles.tileHeader}>
              {diffuse ? <Character name="nutrition" size={16} color={dt.colors.ink3} /> : <LogNutrition size={18} />}
              <MonoCaps size={10} color={muted}>{t('pregnancy_todayDash_labelMeals')}</MonoCaps>
            </View>
            <Display size={28} color={ink} style={{ marginTop: 4 }}>{nutritionVal}/3</Display>
            <Body size={11} color={muted} style={{ marginTop: 2, fontFamily: italicFont }}>
              {nutritionTotalCals > 0 ? t('pregnancy_dashboard_kcal', { count: nutritionTotalCals }) : t('pregnancy_dashboard_notLogged')}
            </Body>
            <View style={[styles.tileBar, { backgroundColor: barTrack }]}>
              <View style={[styles.tileBarFill, {
                width: `${Math.min(100, (nutritionVal / 3) * 100)}%`,
                backgroundColor: diffuse ? accent : stickers.peach,
              }]} />
            </View>
          </PaperCard>
        </View>

        {/* 2-col grid: Exercise + (Kicks if T3 / else Weight today) */}
        <View style={styles.twoCol}>
          <PaperCard tint={tileTint(stickers.pinkSoft)} radius={20} padding={16} flat style={styles.colTile}>
            <View style={styles.tileHeader}>
              {diffuse ? <Character name="activity" size={16} color={dt.colors.ink3} /> : <LogExercise size={18} />}
              <MonoCaps size={10} color={muted}>{t('pregnancy_todayDash_labelExercise')}</MonoCaps>
            </View>
            <Display size={28} color={ink} style={{ marginTop: 4 }}>
              {exerciseLogged ? '✓' : '—'}
            </Display>
            <Body size={11} color={muted} style={{ marginTop: 2, fontFamily: italicFont }}>
              {exerciseLogged ? t('pregnancy_dashboard_doneToday') : t('pregnancy_dashboard_notLogged')}
            </Body>
          </PaperCard>

          {weekNumber >= 28 ? (
            <PaperCard tint={tileTint(stickers.greenSoft)} radius={20} padding={16} flat style={styles.colTile}>
              <View style={styles.tileHeader}>
                {diffuse ? <Character name="kick" size={16} color={dt.colors.ink3} /> : <LogKicks size={18} />}
                <MonoCaps size={10} color={muted}>{t('pregnancy_todayDash_labelKicks')}</MonoCaps>
              </View>
              <Display size={28} color={ink} style={{ marginTop: 4 }}>
                {kicksVal !== null ? String(kicksVal) : '—'}
              </Display>
              <Body size={11} color={muted} style={{ marginTop: 2, fontFamily: italicFont }}>
                {kicksVal !== null ? t('pregnancy_dashboard_loggedToday') : t('pregnancy_dashboard_notLogged')}
              </Body>
            </PaperCard>
          ) : (
            <PaperCard tint={tileTint(stickers.greenSoft)} radius={20} padding={16} flat style={styles.colTile}>
              <View style={styles.tileHeader}>
                {diffuse ? <Character name="growth" size={16} color={dt.colors.ink3} /> : <LogWeight size={18} />}
                <MonoCaps size={10} color={muted}>{t('pregnancy_todayDash_labelWeight')}</MonoCaps>
              </View>
              <Display size={28} color={ink} style={{ marginTop: 4 }}>
                {weightVal !== null ? `${nf(weightVal, 1)}` : '—'}
                {weightVal !== null && (
                  <Text style={{ fontSize: 14, color: muted, fontFamily: italicFont }}>{t('pregnancy_todayDash_unitKg')}</Text>
                )}
              </Display>
              <Body size={11} color={muted} style={{ marginTop: 2, fontFamily: italicFont }}>
                {weightVal !== null ? t('pregnancy_dashboard_loggedToday') : t('pregnancy_dashboard_notLogged')}
              </Body>
            </PaperCard>
          )}
        </View>

        {/* 7-day weight sparkline */}
        <PaperCard tint={diffuse ? undefined : colors.surface} radius={20} padding={18} flat>
          <View style={styles.tileHeader}>
            {diffuse ? <Character name="growth" size={16} color={dt.colors.ink3} /> : <LogWeight size={18} />}
            <MonoCaps size={10} color={muted}>{t('pregnancy_todayDash_labelWeightLast7')}</MonoCaps>
          </View>
          {loading ? (
            <View style={{ height: 100, justifyContent: 'center' }}>
              <ActivityIndicator color={muted} />
            </View>
          ) : weightHist.filter((h) => h.value > 0).length >= 2 ? (
            <Sparkline points={fillDays(weightHist).values} color={chartColor} ink={ink} axis={diffuse ? dt.colors.line : ink} />
          ) : (
            <Body size={12} color={muted} style={{ marginTop: 8, fontFamily: italicFont }}>
              {t('pregnancy_todayDash_weightNeedMore')}
            </Body>
          )}
        </PaperCard>

        {/* 7-day hydration bars */}
        <PaperCard tint={diffuse ? undefined : colors.surface} radius={20} padding={18} flat>
          <View style={styles.tileHeader}>
            {diffuse ? <Character name="water" size={16} color={dt.colors.ink3} /> : <LogWater size={18} />}
            <MonoCaps size={10} color={muted}>{t('pregnancy_todayDash_labelHydrationLast7')}</MonoCaps>
          </View>
          {loading ? (
            <View style={{ height: 80, justifyContent: 'center' }}>
              <ActivityIndicator color={muted} />
            </View>
          ) : (
            <BarSeries
              values={fillDays(waterHist).values}
              labels={fillDays(waterHist).labels}
              max={8}
              color={barColor}
              ink={ink}
              muted={muted}
              emptyBar={diffuse ? dt.colors.line : 'rgba(20,19,19,0.06)'}
              barBorder={diffuse ? dt.colors.line2 : ink}
              labelFont={diffuse ? diffuseFont.mono : undefined}
            />
          )}
        </PaperCard>
      </View>
      )}
    </LogSheet>
  )
}

// ─── Site-look body (light): one hero, quiet rows, hairlines ─────────────────

function CalmBody(p: {
  moodKey: string | null; waterVal: number; sleepVal: number | null; nutritionVal: number
  nutritionTotalCals: number; exerciseLogged: boolean; kicksVal: number | null; weightVal: number | null
  weekNumber: number; loading: boolean; weightHist: Point[]; waterHist: Point[]
}) {
  const { colors, font } = useTheme()
  const { t } = useTranslation()
  const ink = colors.text
  const ink2 = colors.textSecondary
  const tone = getModeColorSoft('pregnancy')
  const eyebrow = [styles.eyebrow, { color: colors.textMuted }]
  const Divider = () => <View style={[styles.divider, { backgroundColor: colors.border }]} />
  const Row = ({ sticker, label, value, sub }: { sticker: SiteStickerName; label: string; value: string; sub: string }) => (
    <View style={styles.calmRow}>
      <SiteSticker name={sticker} size={30} cut />
      <View style={{ flex: 1 }}>
        <Text style={eyebrow}>{label}</Text>
        <Text style={[styles.rowSub, { color: ink2, fontFamily: font.body }]}>{sub}</Text>
      </View>
      <Text style={[styles.rowValue, { color: ink, fontFamily: font.displayBold }]}>{value}</Text>
    </View>
  )
  const notLogged = t('pregnancy_dashboard_notLogged')
  const weightPts = p.weightHist.filter((h) => h.value > 0).length
  const water = fillDays(p.waterHist)
  let i = 0

  return (
    <View>
      <FadeUp index={i++}>
        <Text style={eyebrow}>{t('pregnancy_todayDash_labelMood')}</Text>
        <View style={styles.moodRow}>
          <SiteSticker name={p.moodKey ? (MOOD_STICKER[p.moodKey] ?? 'face2') : 'face2'} size={64} cut />
          <View style={{ flex: 1 }}>
            <Text style={[styles.hero, { color: ink, fontFamily: font.displayBold }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
              {p.moodKey ? (MOOD_LABELS[p.moodKey] ?? p.moodKey) : t('pregnancy_dashboard_notLoggedYet')}
            </Text>
            <Text style={[styles.rowSub, { color: ink2, fontFamily: font.body }]}>
              {p.moodKey ? t('pregnancy_dashboard_howYouFelt') : t('pregnancy_dashboard_tapMoodAbove')}
            </Text>
          </View>
        </View>
      </FadeUp>

      <FadeUp index={i++}>
        <Divider />
        <Row sticker="glass" label={t('pregnancy_todayDash_labelHydration')} value={`${p.waterVal}/8`} sub={t('pregnancy_dashboard_perEight')} />
        <View style={styles.dropletRow}>
          {Array.from({ length: 8 }, (_, d) => (
            <Droplet key={d} filled={d < p.waterVal} fill={getModeColorSoft('kids')} muted={colors.borderStrong} ink={ink} />
          ))}
        </View>
      </FadeUp>

      <FadeUp index={i++}>
        <Divider />
        <Row
          sticker="moon" label={t('pregnancy_todayDash_labelSleep')}
          value={p.sleepVal !== null ? `${nf(p.sleepVal, 1)}h` : '—'}
          sub={p.sleepVal !== null ? (p.sleepVal >= 7 ? t('pregnancy_dashboard_restfulNight') : t('pregnancy_dashboard_couldUseMore')) : notLogged}
        />
        <Divider />
        <Row
          sticker="avocado" label={t('pregnancy_todayDash_labelMeals')}
          value={`${p.nutritionVal}/3`}
          sub={p.nutritionTotalCals > 0 ? t('pregnancy_dashboard_kcal', { count: p.nutritionTotalCals }) : notLogged}
        />
        <Divider />
        <Row
          sticker="dumbbell" label={t('pregnancy_todayDash_labelExercise')}
          value={p.exerciseLogged ? '✓' : '—'}
          sub={p.exerciseLogged ? t('pregnancy_dashboard_doneToday') : notLogged}
        />
        <Divider />
        {p.weekNumber >= 28 ? (
          <Row
            sticker="foot" label={t('pregnancy_todayDash_labelKicks')}
            value={p.kicksVal !== null ? String(p.kicksVal) : '—'}
            sub={p.kicksVal !== null ? t('pregnancy_dashboard_loggedToday') : notLogged}
          />
        ) : (
          <Row
            sticker="scale" label={t('pregnancy_todayDash_labelWeight')}
            value={p.weightVal !== null ? `${nf(p.weightVal, 1)}${t('pregnancy_todayDash_unitKg')}` : '—'}
            sub={p.weightVal !== null ? t('pregnancy_dashboard_loggedToday') : notLogged}
          />
        )}
      </FadeUp>

      <FadeUp index={i++}>
        <Divider />
        <Text style={eyebrow}>{t('pregnancy_todayDash_labelWeightLast7')}</Text>
        {p.loading ? (
          <View style={{ height: 100, justifyContent: 'center' }}><ActivityIndicator color={colors.textMuted} /></View>
        ) : weightPts >= 2 ? (
          <Sparkline points={fillDays(p.weightHist).values} color={ink} ink={ink} />
        ) : (
          <Text style={[styles.rowSub, { color: ink2, fontFamily: font.body, marginTop: 8 }]}>{t('pregnancy_todayDash_weightNeedMore')}</Text>
        )}
      </FadeUp>

      <FadeUp index={i++}>
        <Divider />
        <Text style={eyebrow}>{t('pregnancy_todayDash_labelHydrationLast7')}</Text>
        {p.loading ? (
          <View style={{ height: 80, justifyContent: 'center' }}><ActivityIndicator color={colors.textMuted} /></View>
        ) : (
          <>
            <BarSeries
              values={water.values} labels={water.labels} max={8}
              color={getModeColorSoft('kids')} ink={ink} muted={colors.textMuted}
              emptyBar={colors.border} barBorder={ink} showValues valueFont={font.bodyBold}
            />
            <Text style={[styles.rowSub, { color: colors.textMuted, fontFamily: font.body, marginTop: 8 }]}>
              {t('pregTodayDashboard_glassesPerDayGoal')}
            </Text>
          </>
        )}
      </FadeUp>
    </View>
  )
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function Droplet({ filled, fill, muted, ink }: { filled: boolean; fill: string; muted: string; ink: string }) {
  return (
    <Svg width={20} height={26} viewBox="0 0 20 26">
      <SvgPath
        d="M10 2 C5.5 9 2.5 14 2.5 18 C2.5 22.4 5.9 25.5 10 25.5 C14.1 25.5 17.5 22.4 17.5 18 C17.5 14 14.5 9 10 2 Z"
        fill={filled ? fill : 'none'}
        stroke={filled ? ink : muted}
        strokeWidth={1.4}
        strokeLinejoin="round"
      />
    </Svg>
  )
}

function Sparkline({ points, color, ink, axis }: { points: number[]; color: string; ink: string; axis?: string }) {
  const W = 280
  const H = 90
  const PAD = 6
  const min = Math.min(...points.filter((p) => p > 0))
  const max = Math.max(...points)
  const range = Math.max(0.5, max - min)
  const xs = points.map((_, i) => PAD + (i * (W - PAD * 2)) / (points.length - 1))
  const ys = points.map((v) => v === 0 ? H - PAD : H - PAD - ((v - min) / range) * (H - PAD * 2))
  const d = xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${ys[i].toFixed(1)}`).join(' ')
  const nodeStroke = axis ?? ink

  return (
    <View style={{ marginTop: 10, alignItems: 'center' }}>
      <Svg width={W} height={H}>
        <SvgPath d={d} stroke={color} strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        {xs.map((x, i) => points[i] > 0 ? (
          <SvgCircle key={i} cx={x} cy={ys[i]} r={3} fill={color} stroke={nodeStroke} strokeWidth={1} />
        ) : null)}
      </Svg>
    </View>
  )
}

function BarSeries({
  values, labels, max, color, ink, muted, emptyBar, barBorder, labelFont, showValues, valueFont,
}: { values: number[]; labels: string[]; max: number; color: string; ink: string; muted: string; emptyBar?: string; barBorder?: string; labelFont?: string; showValues?: boolean; valueFont?: string }) {
  const empty = emptyBar ?? 'rgba(20,19,19,0.06)'
  const border = barBorder ?? ink
  return (
    <View style={{ marginTop: 12 }}>
      {showValues ? (
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 4 }}>
          {values.map((v, i) => (
            <Text key={i} style={{ flex: 1, textAlign: 'center', fontSize: 11, color: ink, fontFamily: valueFont }}>{v > 0 ? String(v) : ''}</Text>
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 70 }}>
        {values.map((v, i) => {
          const pct = Math.max(0.02, Math.min(1, v / max))
          return (
            <View key={i} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
              <View style={{
                width: '100%',
                height: `${pct * 100}%`,
                backgroundColor: v > 0 ? color : empty,
                borderRadius: 6,
                borderWidth: showValues ? 1.5 : 1,
                borderColor: v > 0 ? border : 'transparent',
              }} />
            </View>
          )
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
        {labels.map((l, i) => (
          <Text key={i} style={{ flex: 1, textAlign: 'center', fontSize: 10, color: muted, fontFamily: labelFont, letterSpacing: labelFont ? 0.5 : undefined, textTransform: labelFont ? 'uppercase' : undefined }}>
            {l}
          </Text>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  eyebrow: { fontFamily: 'SpaceMono_400Regular', fontSize: 10, letterSpacing: 1.4, textTransform: 'uppercase' },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 14 },
  hero: { fontSize: 34, lineHeight: 40 },
  calmRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowSub: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  rowValue: { fontSize: 22 },
  tileHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  moodRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 8 },
  dropletRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  twoCol: { flexDirection: 'row', gap: 10 },
  colTile: { flex: 1 },
  tileBar: { height: 4, borderRadius: 2, marginTop: 8, overflow: 'hidden' },
  tileBarFill: { height: '100%', borderRadius: 2 },
})
