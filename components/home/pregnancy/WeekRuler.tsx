/**
 * WeekRuler — 51cm pregnancy growth ruler
 *
 * Mirrors the ruler at the bottom of each card in pregnancy-weeks.html.
 * Shows a horizontal line with tick marks (0–51cm), a position dot for
 * the current week's length, and end labels (0 / 25cm / 51cm).
 */

import { View, StyleSheet } from 'react-native'
import Svg, { Line, Circle, Text as SvgText } from 'react-native-svg'
import { useTranslation } from '../../../lib/i18n'
import { dateLoc } from '../../../lib/kpLocale'

const nf = (x: number, n: number): string => x.toLocaleString(dateLoc(), { minimumFractionDigits: n, maximumFractionDigits: n, useGrouping: false })

interface WeekRulerProps {
  /** Baby length in centimeters (0–51) */
  cm: number
  /** Color of the position dot (brand accent). */
  dotColor: string
  /** Color of the tick marks and labels. */
  lineColor: string
  /** Color of the cm value label above the dot. */
  textColor: string
  /** Stroke color for the dot outline (to stand out on dot background). */
  dotStroke: string
  /** Font for the cm value label above the dot. Defaults to Fraunces bold. */
  valueFont?: string
  /** Font for the end labels (0/25/51). Defaults to DM Sans medium. */
  labelFont?: string
}

const RULER_VB_W = 360
const RULER_VB_H = 46
const X_START = 10
const X_END = 350
const MAX_CM = 51
const TICKS = 6 // 0, ~10, 20, 30, 40, 51

export function WeekRuler({ cm, dotColor, lineColor, textColor, dotStroke, valueFont, labelFont }: WeekRulerProps) {
  const { t } = useTranslation()
  const valFont = valueFont ?? 'HankenGrotesk_700Bold'
  const endFont = labelFont ?? 'HankenGrotesk_500Medium'
  const clamped = Math.max(0, Math.min(MAX_CM, cm))
  const x = X_START + (clamped / MAX_CM) * (X_END - X_START)
  const label = clamped < 1 ? `${nf(clamped, 2)}cm` : clamped < 10 ? `${nf(clamped, 1)}cm` : `${Math.round(clamped)}cm`

  // Near either end a centred label would run past the edge ("51cn"), so pin it inside.
  const EDGE = 20
  const labelAnchor = x > RULER_VB_W - EDGE ? 'end' : x < EDGE ? 'start' : 'middle'
  const labelX = labelAnchor === 'end' ? RULER_VB_W - 2 : labelAnchor === 'start' ? 2 : x

  const tickXs = Array.from({ length: TICKS }, (_, i) => X_START + (i / (TICKS - 1)) * (X_END - X_START))

  return (
    <View style={styles.wrap}>
      <Svg width="100%" height={RULER_VB_H} viewBox={`0 0 ${RULER_VB_W} ${RULER_VB_H}`} preserveAspectRatio="xMidYMid meet">
        {/* Base line */}
        <Line x1={X_START} y1={22} x2={X_END} y2={22} stroke={lineColor} strokeWidth={1.5} />
        {/* Tick marks */}
        {tickXs.map((tx, i) => (
          <Line key={i} x1={tx} y1={20} x2={tx} y2={26} stroke={lineColor} strokeWidth={1.5} />
        ))}
        {/* Position dot */}
        <Circle cx={x} cy={22} r={8} fill={dotColor} stroke={dotStroke} strokeWidth={2} />
        {/* Value label above dot */}
        <SvgText
          x={labelX}
          y={12}
          fontFamily={valFont}
          fontSize={11}
          fontWeight="700"
          fill={textColor}
          textAnchor={labelAnchor}
        >
          {label}
        </SvgText>
        {/* End labels */}
        <SvgText
          x={X_START}
          y={42}
          fontFamily={endFont}
          fontSize={9}
          fill={lineColor}
          textAnchor="start"
          letterSpacing={1.1}
        >
          0
        </SvgText>
        <SvgText
          x={(X_START + X_END) / 2}
          y={42}
          fontFamily={endFont}
          fontSize={9}
          fill={lineColor}
          textAnchor="middle"
          letterSpacing={1.1}
        >
          {t('pregnancy_weekRuler_cmValue', { n: 25 })}
        </SvgText>
        <SvgText
          x={X_END}
          y={42}
          fontFamily={endFont}
          fontSize={9}
          fill={lineColor}
          textAnchor="end"
          letterSpacing={1.1}
        >
          {t('pregnancy_weekRuler_cmValue', { n: 51 })}
        </SvgText>
      </Svg>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { width: '100%', marginTop: 8 },
})
