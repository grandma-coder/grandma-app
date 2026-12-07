/**
 * Pregnancy Profile Screen
 *
 * 10 sections:
 * 1. Hero          — avatar, name, week, trimester, days to go
 * 2. Pregnancy Info — editable grid (due date, week, blood type, weights)
 * 3. Birth Preferences — editable JSONB fields
 * 4. Birth Team    — links to care circle
 * 5. Health Flags  — conditions/allergies
 * 6. Baby Info     — name, sex, position
 * 7. Emergency Contacts — link to emergency card
 * 8. Postpartum Prep — checklist
 * 9. Breastfeeding Plan — feeding intention + supplies
 * 10. Nesting Checklist — standard items
 */

import { useUnitsStore } from '../../store/useUnitsStore'
import { formatWeight, weightLabel, kgToDisplay, displayToKg } from '../../lib/units'
import { useState, useEffect, useRef } from 'react'
import {
  View,
  Text,
  Pressable,
  ScrollView,
  TextInput,
  Modal,
  Alert,
  StyleSheet,
  ActivityIndicator,
  Platform,
  Animated,
  Easing,
} from 'react-native'
import { StickerDateModal } from '../../components/ui/StickerDateModal'
import { router } from 'expo-router'
import { Edit2, Check, ChevronRight, X } from 'lucide-react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme, brand, useDiffuseTheme, diffuseFont, getModeColorSoft } from '../../constants/theme'
import { SiteSticker, type SiteStickerName } from '../../components/stickers/SiteSticker'
import { InkBackButton } from '../../components/ui/InkBackButton'
import { SiteChoice } from '../../components/ui/SiteChoice'
import { useIsDiffuse } from '../../components/ui/diffuse/DiffuseKit'
import { useTranslation, translations, t as tNow, type TranslationKey } from '../../lib/i18n'
import { BrandedLoader } from '../../components/ui/BrandedLoader'
import { usePregnancyStore } from '../../store/usePregnancyStore'
import { useJourneyStore } from '../../store/useJourneyStore'
import { getCurrentWeekFromDueDate, dueDateFromLmp } from '../../lib/pregnancyData'
import { getTrimester } from '../../lib/pregnancyWeeks'
import { supabase } from '../../lib/supabase'
import { getDaysToGo } from '../../lib/pregnancyData'
import { ScreenHeader } from '../../components/ui/ScreenHeader'
import { Display } from '../../components/ui/Typography'
import {
  Heart as HeartSticker, Squishy, Star as StarSticker, Flower as FlowerSticker,
  Sparkle, Squiggle, CircleDashed,
} from '../../components/ui/Stickers'
import { Character, type CharacterName } from '../../components/characters/Characters'
import { PaperCard } from '../../components/ui/PaperCard'
import { PillButton } from '../../components/ui/PillButton'
import { PaperAlert } from '../../components/ui/PaperAlert'
import { dateLoc, numLoc } from '../../lib/kpLocale'
import { wheelIndex } from '../../lib/wheelIndex'
import { AfterTransition } from '../../components/ui/AfterTransition'
import { SheetModal } from '../../components/ui/SheetModal'
import { BabyArrivedSheet } from '../../components/journey/BabyArrivedSheet'

// ─── Types ────────────────────────────────────────────────────────────────────

interface BirthPreferences {
  prePregnancyWeight?: string
  height?: string
  birthLocation?: string
  painManagement?: string
  atmosphere?: string
  cordCutting?: string
  feedingPlan?: string
  breastfeedingGoal?: string
  lactationBooked?: boolean
  pumpOrdered?: boolean
  durationGoal?: string
  // Pregnancy info extras
  lmpDate?: string            // ISO YYYY-MM-DD — last menstrual period
  conceptionType?: string     // Spontaneous / IVF / IUI / Other
  rhFactor?: string           // Positive / Negative / Unknown
  // The baby-to-be. Kept here, not on a `children` row: there is no child row during pregnancy,
  // and the oldest child (an older sibling) is NOT this baby.
  babyName?: string
  babySex?: string
  lastScanWeek?: string
  babyPosition?: 'cephalic' | 'breech' | 'transverse' | 'unknown'
}

// ─── Diffuse-aware theme accessor ───────────────────────────────────────────────
// Under the Diffuse variant (now the default), source the canvas/surface palette +
// serif from the v3 tokens; every consumer reads `colors`/`font` below, so we swap
// the source here. The cream path is untouched for current-variant users.
function usePregTheme() {
  const theme = useTheme()
  const diffuse = useIsDiffuse()
  const dt = useDiffuseTheme()
  const colors = diffuse
    ? {
        ...theme.colors,
        bg: dt.colors.bg,
        bgWarm: dt.colors.bg,
        surface: dt.colors.surface,
        surfaceRaised: dt.colors.surface,
        border: dt.colors.line,
        borderLight: dt.colors.line,
        text: dt.colors.ink,
        textSecondary: dt.colors.ink2,
        textMuted: dt.colors.ink3,
        textFaint: dt.colors.ink4,
      }
    : theme.colors
  const font = diffuse
    ? { ...theme.font, display: diffuseFont.display, body: diffuseFont.body, italic: diffuseFont.italic }
    : theme.font
  return { ...theme, diffuse, colors, font }
}

const TRIMESTER_LABEL = (week: number): TranslationKey => {
  if (week <= 13) return 'sw1_pp_tri1'
  if (week <= 27) return 'sw1_pp_tri2'
  return 'sw1_pp_tri3'
}

interface ProfileData {
  name: string
  bloodType: string
  healthNotes: string
  birthPreferences: BirthPreferences
}

interface BabyData {
  name: string
  sex: string
  lastScanWeek: string
  position: 'cephalic' | 'breech' | 'transverse' | 'unknown'
}

// ─── Static checklist items ───────────────────────────────────────────────────

const POSTPARTUM_ITEMS = [
  'Meal prep frozen meals',
  'Postpartum support person confirmed',
  'Breastfeeding supplies ready',
  'Read about baby blues vs PPD',
  '6-week checkup scheduled',
  'Postpartum vitamin plan',
]

const NESTING_ITEMS = [
  'Nursery ready',
  'Crib assembled',
  'Car seat installed',
  'Baby monitor set up',
  'Outlet covers',
  'Washing baby clothes',
]

// Display keys for stored English ids (state keys / DB values stay English).
const ITEM_KEYS: Record<string, TranslationKey> = {
  'Meal prep frozen meals': 'sw1_pp_ppItem1',
  'Postpartum support person confirmed': 'sw1_pp_ppItem2',
  'Breastfeeding supplies ready': 'sw1_pp_ppItem3',
  'Read about baby blues vs PPD': 'sw1_pp_ppItem4',
  '6-week checkup scheduled': 'sw1_pp_ppItem5',
  'Postpartum vitamin plan': 'sw1_pp_ppItem6',
  'Nursery ready': 'sw1_pp_nestItem1',
  'Crib assembled': 'sw1_pp_nestItem2',
  'Car seat installed': 'sw1_pp_nestItem3',
  'Baby monitor set up': 'sw1_pp_nestItem4',
  'Outlet covers': 'sw1_pp_nestItem5',
  'Washing baby clothes': 'sw1_pp_nestItem6',
}

const OPT_KEYS: Record<string, TranslationKey> = {
  Unknown: 'sw1_pp_oUnknown', unknown: 'sw1_pp_oUnknown', Other: 'sw1_pp_oOther', Undecided: 'sw1_pp_oUndecided',
  Positive: 'sw1_pp_oPositive', Negative: 'sw1_pp_oNegative',
  Spontaneous: 'sw1_pp_oSpontaneous', IVF: 'sw1_pp_oIvf', IUI: 'sw1_pp_oIui',
  Boy: 'sw1_pp_oBoy', Girl: 'sw1_pp_oGirl', 'Not revealed': 'sw1_pp_oNotRevealed',
  Hospital: 'sw1_pp_oHospital', 'Birth center': 'sw1_pp_oBirthCenter', Home: 'sw1_pp_oHome',
  Epidural: 'sw1_pp_oEpidural', 'Natural / unmedicated': 'sw1_pp_oNatural', 'Nitrous oxide': 'sw1_pp_oNitrous', 'IV medication': 'sw1_pp_oIv',
  'Calm & quiet': 'sw1_pp_oCalm', 'Music & playlist': 'sw1_pp_oMusic', 'Dim lights': 'sw1_pp_oDim', 'Family present': 'sw1_pp_oFamily', Photographer: 'sw1_pp_oPhotographer',
  Immediate: 'sw1_pp_oImmediate', Delayed: 'sw1_pp_oDelayed', 'Partner cuts': 'sw1_pp_oPartnerCuts', 'Cord blood banking': 'sw1_pp_oCordBlood', 'Lotus birth': 'sw1_pp_oLotus',
  Breastfeed: 'sw1_pp_oBreastfeed', Formula: 'sw1_pp_oFormula', Mixed: 'sw1_pp_oMixed', Pumping: 'sw1_pp_oPumping',
  'Less than 3 months': 'sw1_pp_oLess3',
  cephalic: 'sw1_pp_oCephalic', breech: 'sw1_pp_oBreech', transverse: 'sw1_pp_oTransverse',
}

/** Display text for a stored option value. Unknown / free-typed values pass through. */
function optText(t: (key: TranslationKey, params?: Record<string, string | number>) => string, v: string): string {
  const k = OPT_KEYS[v]
  if (k) return t(k)
  const m = /^(\d+) months$/.exec(v)
  if (m) return t('sw1_pp_nMonths', { n: m[1] })
  return v
}

// ─── Animated hero heart — gentle pulse + sway ────────────────────────────────

function AnimatedHeartHero({ size = 64, fill, site = false }: { size?: number; fill: string; site?: boolean }) {
  const pulse = useRef(new Animated.Value(0)).current
  const sway = useRef(new Animated.Value(0)).current

  useEffect(() => {
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    )
    const swayLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(sway, { toValue: 1, duration: 2400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(sway, { toValue: 0, duration: 2400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    )
    pulseLoop.start()
    swayLoop.start()
    return () => { pulseLoop.stop(); swayLoop.stop() }
  }, [pulse, sway])

  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] })
  const rotate = sway.interpolate({ inputRange: [0, 1], outputRange: ['-4deg', '4deg'] })

  return (
    <Animated.View style={{ transform: [{ scale }, { rotate }] }}>
      {site ? <SiteSticker name="heart" size={size} cut /> : <HeartSticker size={size} fill={fill} />}
    </Animated.View>
  )
}

// ─── Edit field modal ─────────────────────────────────────────────────────────

interface EditFieldModalProps {
  visible: boolean
  label: string
  value: string
  onSave: (v: string) => void
  onClose: () => void
  multiline?: boolean
}

function EditFieldModal({ visible, label, value, onSave, onClose, multiline = false }: EditFieldModalProps) {
  const { colors, font, isDark, stickers: st, diffuse } = usePregTheme()
  const paper = diffuse ? colors.surface : colors.bg
  const paperBorder = colors.border
  const { t } = useTranslation()
  const [text, setText] = useState(value)
  useEffect(() => { setText(value) }, [value])

  const sheetStyle = [styles.editSheet, { backgroundColor: paper, borderColor: paperBorder, borderWidth: 1 }, !diffuse && { borderWidth: 0, borderTopWidth: 2.5, borderColor: colors.text, borderTopLeftRadius: 26, borderTopRightRadius: 26 }]
  const renderBody = (dz?: object) => (
    <>
    <ModalHeader label={label} onClose={onClose} stickers={st} dragZone={dz} />
    <TextInput
      value={text}
      onChangeText={setText}
      multiline={multiline}
      style={[
        styles.editInput,
        {
          color: colors.text,
          backgroundColor: colors.surfaceRaised,
          borderColor: paperBorder,
          height: multiline ? 110 : 56,
          fontFamily: font.body,
        },
        !diffuse && { backgroundColor: colors.surface, borderColor: colors.text, borderWidth: 1.5, borderRadius: 16, ...(multiline ? {} : { height: 52 }) },
      ]}
      autoFocus
      placeholderTextColor={colors.textMuted}
    />
    <View style={styles.editButtons}>
      <PillButton label={t('common_cancel')} variant="paper" onPress={onClose} height={52} style={{ flex: 1 }} />
      <PillButton
        label={t('common_save')}
        variant={diffuse ? 'accent' : 'ink'}
        accentColor={st.lilac}
        onPress={() => { onSave(text); onClose() }}
        height={52}
        style={{ flex: 1 }}
      />
    </View>
    </>
  )

  if (diffuse) {
    return (
      <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
        <View style={styles.editOverlay}>
          <View style={sheetStyle}>
            {renderBody()}
          </View>
        </View>
      </Modal>
    )
  }

  return (
    <SheetModal visible={visible} onClose={onClose} backdropColor="rgba(20,19,19,0.6)">
      {(dz) => (
        <View style={sheetStyle}>
          {renderBody(dz)}
        </View>
      )}
    </SheetModal>
  )
}

// ─── Option / Wheel constants ─────────────────────────────────────────────────

const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown']
const RH_FACTORS = ['Positive', 'Negative', 'Unknown']
const CONCEPTION_TYPES = ['Spontaneous', 'IVF', 'IUI', 'Other']

function range(start: number, end: number, step = 1): number[] {
  const out: number[] = []
  for (let v = start; v <= end + 1e-6; v += step) out.push(Math.round(v * 10) / 10)
  return out
}

const HEIGHT_OPTIONS = range(130, 210, 1).map((n) => String(n))
const WEIGHT_OPTIONS = range(35, 200, 0.5).map((n) => n.toFixed(1))
const WEIGHT_OPTIONS_LB = range(77, 440, 1).map((n) => String(n))

const SEX_OPTIONS = ['Boy', 'Girl', 'Not revealed', 'Other']
const POSITION_OPTIONS = ['cephalic', 'breech', 'transverse', 'unknown']
const SCAN_WEEK_OPTIONS = range(1, 40, 1).map((n) => String(n))

const BIRTH_LOCATIONS = ['Hospital', 'Birth center', 'Home', 'Undecided', 'Other']
const PAIN_MGMT_OPTIONS = ['Epidural', 'Natural / unmedicated', 'Nitrous oxide', 'IV medication', 'Undecided', 'Other']
const ATMOSPHERE_OPTIONS = ['Calm & quiet', 'Music & playlist', 'Dim lights', 'Family present', 'Photographer', 'Undecided', 'Other']
const CORD_CUTTING_OPTIONS = ['Immediate', 'Delayed', 'Partner cuts', 'Cord blood banking', 'Lotus birth', 'Undecided', 'Other']
const FEEDING_PLAN_OPTIONS = ['Breastfeed', 'Formula', 'Mixed', 'Pumping', 'Undecided', 'Other']
const DURATION_GOAL_OPTIONS = ['Less than 3 months', '3 months', '6 months', '9 months', '12 months', '18 months', '24 months', 'Undecided', 'Other']

// ─── Options sheet (radio list) ───────────────────────────────────────────────

interface OptionsSheetProps {
  visible: boolean
  label: string
  value: string
  options: string[]
  onSave: (v: string) => void
  onClose: () => void
}

// Map a label → sticker + tint pair so each modal feels like its own object.
// Edit-field modal header icon → the unified Character-blob family, keyed off the
// field label. `tint` keeps the soft badge background per field.
// Modal labels arrive translated; the icon pickers below match English words. Map a translated
// field label back to its English text so non-English users get the right icon.
const ICON_LABEL_KEYS = [
  'preg_profile_conceptionType', 'preg_profile_bloodType', 'preg_profile_rhFactor', 'preg_profile_height',
  'sw1_pp_prePregWeight', 'preg_profile_currentWeight', 'preg_profile_birthLocation', 'preg_profile_painManagement',
  'preg_profile_atmosphere', 'preg_profile_cordCutting', 'preg_profile_feedingPlan', 'sw1_pp_healthNotes',
] as const
function englishLabel(label: string): string {
  for (const key of ICON_LABEL_KEYS) {
    if (tNow(key) === label) return translations.en[key]
  }
  return label
}

function modalAccent(label: string, stickers: ReturnType<typeof useTheme>['stickers']):
  { node: React.ReactNode; tint: string } {
  const k = englishLabel(label).toLowerCase()
  const blob = (name: CharacterName, color: string) => <Character name={name} size={24} color={color} />
  if (k.includes('blood')) return { node: blob('water', stickers.pink), tint: stickers.pinkSoft }
  if (k.includes('rh')) return { node: blob('water', stickers.lilac), tint: stickers.lilacSoft }
  if (k.includes('conception')) return { node: blob('sparkle', stickers.yellow), tint: stickers.yellowSoft }
  if (k.includes('location')) return { node: blob('nutrition', stickers.green), tint: stickers.greenSoft }
  if (k.includes('pain')) return { node: blob('lungs', stickers.peach), tint: stickers.peachSoft }
  if (k.includes('atmos')) return { node: blob('night', stickers.lilac), tint: stickers.lilacSoft }
  if (k.includes('cord')) return { node: blob('heartbeat', stickers.coral), tint: stickers.peachSoft }
  if (k.includes('feed') || k.includes('breast')) return { node: blob('feeding', stickers.pink), tint: stickers.pinkSoft }
  if (k.includes('duration')) return { node: blob('clock', stickers.blue), tint: stickers.blueSoft }
  if (k.includes('height')) return { node: blob('growth', stickers.yellow), tint: stickers.yellowSoft }
  if (k.includes('weight')) return { node: blob('growth', stickers.green), tint: stickers.greenSoft }
  if (k.includes('scan') || k.includes('week')) return { node: blob('clock', stickers.lilac), tint: stickers.lilacSoft }
  if (k.includes('sex')) return { node: blob('heart', stickers.pink), tint: stickers.pinkSoft }
  if (k.includes('position')) return { node: blob('kick', stickers.peach), tint: stickers.peachSoft }
  if (k.includes('baby')) return { node: blob('baby', stickers.yellow), tint: stickers.yellowSoft }
  if (k.includes('health')) return { node: blob('health', stickers.peach), tint: stickers.peachSoft }
  return { node: blob('sparkle', stickers.lilac), tint: stickers.lilacSoft }
}

function siteStickerForLabel(label: string): SiteStickerName {
  const k = englishLabel(label).toLowerCase()
  if (k.includes('blood') || k.includes('rh')) return 'drop'
  if (k.includes('conception') || k.includes('cord')) return 'heart'
  if (k.includes('location')) return 'house'
  if (k.includes('pain')) return 'flame'
  if (k.includes('atmos')) return 'moon'
  if (k.includes('feed') || k.includes('breast')) return 'bottle'
  if (k.includes('duration') || k.includes('scan') || k.includes('week')) return 'cal'
  if (k.includes('height')) return 'ruler'
  if (k.includes('weight')) return 'bars'
  if (k.includes('position')) return 'baby2'
  if (k.includes('sex') || k.includes('baby')) return 'baby'
  if (k.includes('health')) return 'thermo'
  return 'pencil'
}

function ModalHeader({ label, onClose, stickers: st, dragZone }: { label: string; onClose: () => void; stickers: ReturnType<typeof useTheme>['stickers']; dragZone?: object }) {
  const { colors, font, isDark, diffuse } = usePregTheme()
  const { t } = useTranslation()
  const ink = colors.text
  const accent = modalAccent(label, st)
  if (!diffuse) {
    return (
      <View {...dragZone} style={styles.modalHeader}>
        <SiteSticker name={siteStickerForLabel(label)} size={40} cut />
        <View style={{ flex: 1 }}>
          <Text style={[styles.siteModalTitle, { color: ink, fontFamily: font.display }]} numberOfLines={1}>{label}</Text>
          <Text style={[styles.modalHeaderSub, { color: colors.textSecondary, fontFamily: font.body }]}>
            {t('profPreg_pickOneThatFits')}
          </Text>
        </View>
        <InkBackButton icon="close" ink={ink} paper={colors.surface} label={t('common_close')} onPress={onClose} style={{ marginBottom: 0 }} />
      </View>
    )
  }
  return (
    <View style={styles.modalHeader}>
      <View style={[styles.modalHeaderBadge, { backgroundColor: accent.tint, borderColor: ink }]}>
        {accent.node}
      </View>
      <View style={{ flex: 1 }}>
        <Display size={22} color={colors.text}>{label}</Display>
        <Text style={[styles.modalHeaderSub, { color: colors.textMuted, fontFamily: font.italic }]}>
          {t('profPreg_pickOneThatFits')}
        </Text>
      </View>
      <Pressable
        onPress={onClose}
        style={({ pressed }) => [styles.modalCloseX, {
          borderColor: ink,
          shadowColor: ink,
          shadowOffset: { width: 0, height: pressed ? 1 : 2 },
          transform: [{ translateY: pressed ? 1 : 0 }],
        }]}
        hitSlop={8}
      >
        <X size={16} color={ink} strokeWidth={2.2} />
      </Pressable>
    </View>
  )
}

function OptionsSheet({ visible, label, value, options, onSave, onClose }: OptionsSheetProps) {
  const { colors, font, isDark, stickers: st, diffuse } = usePregTheme()
  const paper = diffuse ? colors.surface : colors.bg
  const paperBorder = colors.border
  const ink = colors.text
  const { t } = useTranslation()

  const isInList = (v: string) => options.includes(v)
  const initialSelected = !value ? '' : isInList(value) ? value : 'Other'
  const initialOtherText = !value || isInList(value) ? '' : value

  const [selected, setSelected] = useState(initialSelected)
  const [otherText, setOtherText] = useState(initialOtherText)

  useEffect(() => {
    if (!visible) return
    setSelected(initialSelected)
    setOtherText(initialOtherText)
  }, [value, visible]) // eslint-disable-line react-hooks/exhaustive-deps

  const showOtherInput = selected === 'Other'

  function handleSave() {
    if (showOtherInput) {
      const trimmed = otherText.trim()
      if (!trimmed) return
      onSave(trimmed)
    } else {
      onSave(selected)
    }
    onClose()
  }

  const sheetStyle = [styles.editSheet, { backgroundColor: paper, borderColor: paperBorder, borderWidth: 1 }, !diffuse && { borderWidth: 0, borderTopWidth: 2.5, borderColor: colors.text, borderTopLeftRadius: 26, borderTopRightRadius: 26 }]
  const renderBody = (dz?: object) => (
    <>
    <ModalHeader label={label} onClose={onClose} stickers={st} dragZone={dz} />
    <ScrollView style={{ maxHeight: 380, marginTop: 4 }} showsVerticalScrollIndicator={false}>
      {options.map((opt) => {
        const active = opt === selected
        if (!diffuse) {
          return (
            <SiteChoice key={opt} align="start" label={optText(t, opt)} selected={active} tone={getModeColorSoft('pregnancy')}
              onPress={() => setSelected(opt)} style={{ marginBottom: 10 }} />
          )
        }
        return (
          <Pressable
            key={opt}
            onPress={() => setSelected(opt)}
            style={({ pressed }) => [
              styles.optionPill,
              {
                borderColor: ink,
                borderWidth: 1.5,
                backgroundColor: active ? st.lilacSoft : (colors.surface),
                shadowColor: ink,
                shadowOffset: { width: 0, height: active ? (pressed ? 1 : 3) : 0 },
                shadowOpacity: active ? 1 : 0,
                shadowRadius: 0,
                elevation: active ? 3 : 0,
                transform: [{ translateY: active && pressed ? 2 : 0 }],
              },
            ]}
          >
            <Text style={[styles.optionText, { color: colors.text, fontFamily: active ? font.bodySemiBold : font.body }]}>
              {optText(t, opt)}
            </Text>
            {active && <Check size={16} color={ink} strokeWidth={2.5} />}
          </Pressable>
        )
      })}
    </ScrollView>

    {showOtherInput && (
      <TextInput
        value={otherText}
        onChangeText={setOtherText}
        placeholder={t('sw1_pp_typeAnswer')}
        placeholderTextColor={colors.textMuted}
        autoFocus
        style={[
          styles.editInput,
          {
            color: colors.text,
            backgroundColor: colors.surfaceRaised,
            borderColor: paperBorder,
            height: 56,
            fontFamily: font.body,
            marginTop: 8,
          },
          !diffuse && { backgroundColor: colors.surface, borderColor: colors.text, borderWidth: 1.5, borderRadius: 16, height: 52 },
        ]}
      />
    )}

    <View style={styles.editButtons}>
      <PillButton
        label={t('common_cancel')}
        variant="paper"
        onPress={onClose}
        height={52}
        style={{ flex: 1 }}
      />
      <PillButton
        label={t('common_save')}
        variant={diffuse ? 'accent' : 'ink'}
        accentColor={st.lilac}
        onPress={handleSave}
        disabled={showOtherInput && !otherText.trim()}
        height={52}
        style={{ flex: 1 }}
      />
    </View>
    </>
  )

  if (diffuse) {
    return (
      <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
        <View style={styles.editOverlay}>
          <View style={sheetStyle}>
            {renderBody()}
          </View>
        </View>
      </Modal>
    )
  }

  return (
    <SheetModal visible={visible} onClose={onClose} backdropColor="rgba(20,19,19,0.6)">
      {(dz) => (
        <View style={sheetStyle}>
          {renderBody(dz)}
        </View>
      )}
    </SheetModal>
  )
}

// ─── Wheel sheet (iOS-style spinning picker) ──────────────────────────────────

interface WheelSheetProps {
  visible: boolean
  label: string
  value: string
  options: string[]
  unit?: string
  onSave: (v: string) => void
  onClose: () => void
}

const WHEEL_ITEM_HEIGHT = 44
const WHEEL_VISIBLE = 5
const WHEEL_PAD = ((WHEEL_VISIBLE - 1) / 2) * WHEEL_ITEM_HEIGHT

/** Numeric options are stored with a dot ("61.5"); show them with the language's decimal mark. */
function wheelLabel(opt: string): string {
  if (!/^\d+(\.\d+)?$/.test(opt)) return opt
  const places = opt.split('.')[1]?.length ?? 0
  return numLoc(parseFloat(opt), places, places)
}

function WheelSheet({ visible, label, value, options, unit, onSave, onClose }: WheelSheetProps) {
  const { colors, font, isDark, stickers: st, diffuse } = usePregTheme()
  const paper = diffuse ? colors.surface : colors.bg
  const paperBorder = colors.border
  const { t } = useTranslation()
  const [selected, setSelected] = useState(() => wheelIndex(options, value))
  const scrollRef = useRef<ScrollView>(null)

  useEffect(() => {
    if (!visible) return
    const idx = wheelIndex(options, value)
    setSelected(idx)
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ y: idx * WHEEL_ITEM_HEIGHT, animated: false })
    })
  }, [visible, value, options])

  const sheetStyle = [styles.editSheet, { backgroundColor: paper, borderColor: paperBorder, borderWidth: 1 }, !diffuse && { borderWidth: 0, borderTopWidth: 2.5, borderColor: colors.text, borderTopLeftRadius: 26, borderTopRightRadius: 26 }]
  const renderBody = (dz?: object) => (
    <>
    <ModalHeader label={label} onClose={onClose} stickers={st} dragZone={dz} />
    <View style={{ height: WHEEL_VISIBLE * WHEEL_ITEM_HEIGHT, marginTop: 4 }}>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: WHEEL_PAD,
          left: 0,
          right: 0,
          height: WHEEL_ITEM_HEIGHT,
          borderTopWidth: diffuse ? 1 : 1.5,
          borderBottomWidth: diffuse ? 1 : 1.5,
          borderColor: diffuse ? paperBorder : colors.text,
        }}
      />
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        snapToInterval={WHEEL_ITEM_HEIGHT}
        decelerationRate="fast"
        contentContainerStyle={{ paddingVertical: WHEEL_PAD }}
        onMomentumScrollEnd={(e) => {
          const i = Math.round(e.nativeEvent.contentOffset.y / WHEEL_ITEM_HEIGHT)
          setSelected(Math.max(0, Math.min(options.length - 1, i)))
        }}
      >
        {options.map((opt, i) => {
          const active = i === selected
          return (
            <View
              key={opt}
              style={{ height: WHEEL_ITEM_HEIGHT, justifyContent: 'center', alignItems: 'center' }}
            >
              <Text
                style={{
                  fontSize: active ? 22 : 16,
                  opacity: active ? 1 : 0.35,
                  color: colors.text,
                  fontFamily: active ? (diffuse ? font.bodySemiBold : font.bodyBold) : font.body,
                }}
              >
                {wheelLabel(opt)}{unit ? ` ${unit}` : ''}
              </Text>
            </View>
          )
        })}
      </ScrollView>
    </View>
    <View style={styles.editButtons}>
      <PillButton label={t('common_cancel')} variant="paper" onPress={onClose} height={52} style={{ flex: 1 }} />
      <PillButton
        label={t('common_save')}
        variant={diffuse ? 'accent' : 'ink'}
        accentColor={st.lilac}
        onPress={() => { onSave(options[selected]); onClose() }}
        height={52}
        style={{ flex: 1 }}
      />
    </View>
    </>
  )

  if (diffuse) {
    return (
      <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
        <View style={styles.editOverlay}>
          <View style={sheetStyle}>
            {renderBody()}
          </View>
        </View>
      </Modal>
    )
  }

  return (
    <SheetModal visible={visible} onClose={onClose} backdropColor="rgba(20,19,19,0.6)">
      {(dz) => (
        <View style={sheetStyle}>
          {renderBody(dz)}
        </View>
      )}
    </SheetModal>
  )
}

// ─── Section card ─────────────────────────────────────────────────────────────

interface SectionCardProps {
  title: string
  subtitle?: string
  badge: React.ReactNode
  badgeTint: string
  /** Site look: card-less sticker beside the title. */
  sticker?: SiteStickerName
  children: React.ReactNode
}

function SectionCard({ title, subtitle, badge, badgeTint, sticker, children }: SectionCardProps) {
  const { colors, font, isDark, diffuse } = usePregTheme()
  const paper = colors.surface
  const paperBorder = colors.border
  const ink = colors.text
  if (!diffuse) {
    return (
      <View style={[styles.sectionSite, { borderTopColor: colors.border }]}>
        <View style={styles.sectionHeader}>
          <SiteSticker name={sticker ?? 'pencil'} size={38} cut />
          <View style={{ flex: 1 }}>
            <Text style={[styles.siteSectionTitle, { color: ink, fontFamily: font.display }]}>{title}</Text>
            {subtitle ? (
              <Text style={[styles.sectionSubtitle, { color: colors.textSecondary, fontFamily: font.body }]}>
                {subtitle}
              </Text>
            ) : null}
          </View>
        </View>
        {children}
      </View>
    )
  }
  return (
    <View style={[styles.sectionCard, { backgroundColor: paper, borderColor: paperBorder }]}>
      <View style={styles.sectionHeader}>
        <View style={[styles.sectionBadge, { backgroundColor: badgeTint, borderColor: ink }]}>
          {badge}
        </View>
        <View style={{ flex: 1 }}>
          <Display size={20} color={colors.text}>{title}</Display>
          {subtitle ? (
            <Text style={[styles.sectionSubtitle, { color: colors.textMuted, fontFamily: font.italic }]}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
      {children}
    </View>
  )
}

// Sticker dot accent palette — cycles per row for the cream-paper look.
const ROW_DOTS = ['#F2B2C7', '#C8B6E8', '#9DC3E8', '#BDD48C', '#F5D652', '#F5B896']

interface InfoRowProps {
  label: string
  value: string
  onEdit?: () => void
  dotColor?: string
}

function InfoRow({ label, value, onEdit, dotColor }: InfoRowProps) {
  const { colors, font, isDark, diffuse, stickers: st } = usePregTheme()
  const ink = colors.text
  const SOFT_DOTS = [st.pinkSoft, st.lilacSoft, st.blueSoft, st.greenSoft, st.yellowSoft, st.peachSoft]
  const dotIdx = dotColor ? ROW_DOTS.indexOf(dotColor) : -1
  const dotFill = diffuse ? (dotColor ?? '#E0D5F3') : (dotIdx >= 0 ? SOFT_DOTS[dotIdx] : st.lilacSoft)
  const inkSoft = colors.textSecondary
  const muted = colors.textFaint
  return (
    <Pressable
      onPress={onEdit}
      style={({ pressed }) => [
        styles.infoRow,
        { borderBottomColor: diffuse ? colors.borderLight : colors.border, opacity: pressed ? 0.6 : 1 },
      ]}
    >
      <View style={styles.infoLeft}>
        <View
          style={[
            styles.infoDot,
            {
              backgroundColor: dotFill,
              borderColor: ink,
              borderWidth: diffuse ? 1.2 : 1.5,
            },
          ]}
        />
        <Text style={[styles.infoLabel, { color: inkSoft, fontFamily: font.bodyMedium }]}>{label}</Text>
      </View>
      <View style={styles.infoRight}>
        <Text style={[styles.infoValue, { color: value ? ink : (diffuse ? muted : colors.textMuted), fontFamily: font.bodySemiBold }]}>
          {value || '—'}
        </Text>
        {onEdit && <Edit2 size={14} color={diffuse ? muted : ink} strokeWidth={2} />}
      </View>
    </Pressable>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function PregnancyProfileScreen() {
  const { colors, font, stickers, isDark, diffuse } = usePregTheme()
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const ink = colors.text

  const storedWeek = usePregnancyStore((s) => s.weekNumber)
  const dueDate = usePregnancyStore((s) => s.dueDate) ?? ''
  const setStoreDueDate = usePregnancyStore((s) => s.setDueDate)
  const setStoreWeekNumber = usePregnancyStore((s) => s.setWeekNumber)
  const setJourneyDueDate = useJourneyStore((s) => s.setDueDate)
  const setJourneyWeekNumber = useJourneyStore((s) => s.setWeekNumber)
  const weekNumber: number | null = dueDate
    ? getCurrentWeekFromDueDate(dueDate)
    : storedWeek
  const parentName = useJourneyStore((s) => s.parentName) ?? ''
  const babyNameStore = useJourneyStore((s) => s.babyName) ?? ''
  const setJourneyBabyName = useJourneyStore((s) => s.setBabyName)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savedAlertVisible, setSavedAlertVisible] = useState(false)

  const [profile, setProfile] = useState<ProfileData>({
    name: parentName,
    bloodType: '',
    healthNotes: '',
    birthPreferences: {},
  })

  const [baby, setBaby] = useState<BabyData>({
    name: babyNameStore,
    sex: 'Not revealed',
    lastScanWeek: '',
    position: 'unknown',
  })
  const [currentWeight, setCurrentWeight] = useState<string>('')
  const weightUnit = useUnitsStore((u) => u.weightUnit)
  const wheelWeightOptions = weightUnit === 'lb' ? WEIGHT_OPTIONS_LB : WEIGHT_OPTIONS
  // Store stays kg; the wheel shows/accepts the user's unit.
  const toWheelWeight = (kg: string) => weightUnit === 'lb' ? String(Math.round(kgToDisplay(parseFloat(kg), 'lb'))) : kg
  const fromWheelWeight = (v: string) => weightUnit === 'lb' ? displayToKg(parseFloat(v), 'lb').toFixed(1) : v

  const [postpartumDone, setPostpartumDone] = useState<Record<string, boolean>>({})
  const [nestingDone, setNestingDone] = useState<Record<string, boolean>>({})
  const [editField, setEditField] = useState<{
    label: string
    value: string
    onSave: (v: string) => void
    multiline?: boolean
  } | null>(null)
  const [dueDatePickerOpen, setDueDatePickerOpen] = useState(false)
  const [draftDueDate, setDraftDueDate] = useState<Date>(() =>
    dueDate ? new Date(dueDate + 'T00:00:00') : new Date(),
  )
  const [lmpPickerOpen, setLmpPickerOpen] = useState(false)
  const [draftLmpDate, setDraftLmpDate] = useState<Date>(new Date())
  const [babyArrivedOpen, setBabyArrivedOpen] = useState(false)
  const [optionsSheet, setOptionsSheet] = useState<{
    label: string
    value: string
    options: string[]
    onSave: (v: string) => void
  } | null>(null)
  const [wheelSheet, setWheelSheet] = useState<{
    label: string
    value: string
    options: string[]
    unit?: string
    onSave: (v: string) => void
  } | null>(null)

  function openDueDatePicker() {
    setDraftDueDate(dueDate ? new Date(dueDate + 'T00:00:00') : new Date())
    setDueDatePickerOpen(true)
  }

  async function persistDueDateToDb(iso: string) {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return
    const userId = session.user.id

    const { data: existing } = await supabase
      .from('pregnancy_logs')
      .select('id, notes')
      .eq('user_id', userId)
      .eq('log_type', 'note')
      .eq('value', 'onboarding')
      .order('log_date', { ascending: false })
      .limit(1)
      .maybeSingle()

    let meta: Record<string, unknown> = {}
    if (existing?.notes) {
      try { meta = JSON.parse(existing.notes as string) ?? {} } catch { meta = {} }
    }
    meta.dueDate = iso
    meta.weekNumber = getCurrentWeekFromDueDate(iso)

    // profiles.due_date is what a fresh install / second device restores the due date from
    // (app/_layout). Left at the onboarding value, a changed due date reverted there.
    const { error: profileErr } = await supabase
      .from('profiles')
      .update({ due_date: iso })
      .eq('id', userId)
    if (profileErr) throw profileErr

    if (existing?.id) {
      const { error } = await supabase
        .from('pregnancy_logs')
        .update({ notes: JSON.stringify(meta) })
        .eq('id', existing.id)
      if (error) throw error
    } else {
      const today = new Date()
      const log_date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
      const { error } = await supabase
        .from('pregnancy_logs')
        .insert({
          user_id: userId,
          log_date,
          log_type: 'note',
          value: 'onboarding',
          notes: JSON.stringify(meta),
        })
      if (error) throw error
    }
  }

  async function applyDueDate(d: Date) {
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const week = getCurrentWeekFromDueDate(iso)
    setStoreDueDate(iso)
    setStoreWeekNumber(week)
    setJourneyDueDate(iso)
    setJourneyWeekNumber(week)
    setDueDatePickerOpen(false)
    setSaving(true)
    try {
      await persistDueDateToDb(iso)
    } catch (e: unknown) {
      Alert.alert(t('common_error'), t('common_saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const trimester: number | null =
    weekNumber == null ? null : getTrimester(weekNumber)
  const daysToGo = dueDate ? getDaysToGo(dueDate) : null

  useEffect(() => {
    async function load() {
      try {
        const { data: { session } } = await supabase.auth.getSession()
        if (!session) return

        const { data: profileRow } = await supabase
          .from('profiles')
          .select('name, blood_type, health_notes, birth_preferences')
          .eq('id', session.user.id)
          .single()

        if (profileRow) {
          const bp = (profileRow.birth_preferences as BirthPreferences) ?? {}
          setBaby((prev) => ({
            name: bp.babyName ?? prev.name,
            sex: bp.babySex ?? prev.sex,
            lastScanWeek: bp.lastScanWeek ?? prev.lastScanWeek,
            position: bp.babyPosition ?? prev.position,
          }))
          setProfile({
            name: (profileRow.name as string | null) ?? parentName,
            bloodType: (profileRow.blood_type as string | null) ?? '',
            healthNotes: (profileRow.health_notes as string | null) ?? '',
            birthPreferences: bp,
          })
        }

        // Hydrate due date from the onboarding note (the canonical source)
        const { data: noteRows } = await supabase
          .from('pregnancy_logs')
          .select('id, notes')
          .eq('user_id', session.user.id)
          .eq('log_type', 'note')
          .eq('value', 'onboarding')
          .order('log_date', { ascending: false })
          .limit(1)
        if (noteRows && noteRows[0]?.notes) {
          try {
            const meta = JSON.parse(noteRows[0].notes as string)
            if (meta.dueDate && typeof meta.dueDate === 'string') {
              setStoreDueDate(meta.dueDate)
              setStoreWeekNumber(getCurrentWeekFromDueDate(meta.dueDate))
              setJourneyDueDate(meta.dueDate)
              setJourneyWeekNumber(getCurrentWeekFromDueDate(meta.dueDate))
            }
          } catch { /* ignore */ }
        }

        // Latest weight log for this user
        const { data: weightRow } = await supabase
          .from('pregnancy_logs')
          .select('value')
          .eq('user_id', session.user.id)
          .eq('log_type', 'weight')
          .order('log_date', { ascending: false })
          .limit(1)
          .maybeSingle()
        if (weightRow?.value) setCurrentWeight(String(weightRow.value))
      } catch {
        // silent
      } finally {
        setLoading(false)
      }
    }
    void load()
  }, [])

  async function saveBirthPreferences(updates: Partial<BirthPreferences>) {
    setSaving(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return
      const merged = { ...profile.birthPreferences, ...updates }
      const { error } = await supabase
        .from('profiles')
        .update({ birth_preferences: merged })
        .eq('id', session.user.id)
      if (error) throw error
      setProfile((prev) => ({ ...prev, birthPreferences: merged }))
    } catch (e: unknown) {
      Alert.alert(t('common_error'), t('common_saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  async function saveCurrentWeight(value: string) {
    setSaving(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return
      const today = new Date()
      const log_date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
      const { error } = await supabase
        .from('pregnancy_logs')
        .insert({ user_id: session.user.id, log_date, log_type: 'weight', value, notes: null })
      if (error) throw error
      setCurrentWeight(value)
    } catch (e: unknown) {
      Alert.alert(t('common_error'), t('common_saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  async function saveLmpDate(lmpIso: string) {
    // Update LMP and auto-derive due date + week
    await saveBirthPreferences({ lmpDate: lmpIso })
    const newDue = dueDateFromLmp(lmpIso)
    if (newDue) {
      const week = getCurrentWeekFromDueDate(newDue)
      setStoreDueDate(newDue)
      setStoreWeekNumber(week)
      setJourneyDueDate(newDue)
      setJourneyWeekNumber(week)
      try {
        await persistDueDateToDb(newDue)
      } catch (e: unknown) {
        Alert.alert(t('common_error'), t('common_saveFailed'))
      }
    }
  }

  async function saveProfileField(field: string, value: string) {
    setSaving(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return
      const { error } = await supabase
        .from('profiles')
        .update({ [field]: value })
        .eq('id', session.user.id)
      if (error) throw error
    } catch (e: unknown) {
      Alert.alert(t('common_error'), t('common_saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  // The baby fields used to write to the user's OLDEST `children` row: with no child the edit was
  // silently dropped, with an older sibling it renamed that child. Sex / last scan never saved.
  function saveBabyField(updates: Pick<BirthPreferences, 'babyName' | 'babySex' | 'lastScanWeek' | 'babyPosition'>) {
    if (updates.babyName !== undefined) setJourneyBabyName(updates.babyName || null)
    return saveBirthPreferences(updates)
  }

  if (loading) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: colors.bg }]}>
        <BrandedLoader />
      </View>
    )
  }

  const bp = profile.birthPreferences

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      {/* Header */}
      <View style={[styles.headerWrap, { paddingTop: insets.top + 8 }]}>
        {diffuse ? (
          <ScreenHeader
            title={t('sw1_pp_title')}
            right={saving ? <ActivityIndicator color={colors.text} size="small" /> : undefined}
          />
        ) : (
          <View style={styles.siteHeader}>
            <InkBackButton ink={ink} paper={colors.surface} style={{ marginBottom: 0 }} />
            <SiteSticker name="heart" size={30} cut />
            <Text style={[styles.siteTitle, { color: ink, fontFamily: font.display }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{t('sw1_pp_title')}</Text>
            {saving ? <ActivityIndicator color={ink} size="small" /> : null}
          </View>
        )}
      </View>

      <AfterTransition>
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Hero — site look: card-less sticker + name + ink-outlined tags */}
        {!diffuse ? (
          <View style={styles.heroSite}>
            <Text style={[styles.heroEyebrow, { color: colors.textMuted }]}>{t('profPreg_taglineExpecting')}</Text>
            <AnimatedHeartHero size={92} fill={stickers.pink} site />
            <Display size={32} color={ink} style={{ marginTop: 8, textTransform: 'uppercase', letterSpacing: 0.3 }}>
              {profile.name || t('sw1_pp_you')}
            </Display>
            {weekNumber != null && trimester != null && (
              <View style={styles.heroChips}>
                <View style={[styles.heroChip, { backgroundColor: stickers.lilacSoft, borderColor: ink, borderWidth: 1.5 }]}>
                  <Text style={[styles.heroChipText, { color: ink, fontFamily: font.bodyBold }]}>{t('profPreg_chipWeek', { n: weekNumber })}</Text>
                </View>
                <View style={[styles.heroChip, { backgroundColor: stickers.greenSoft, borderColor: ink, borderWidth: 1.5 }]}>
                  <Text style={[styles.heroChipText, { color: ink, fontFamily: font.bodyBold }]}>{t('profPreg_chipTrimester', { n: trimester })}</Text>
                </View>
              </View>
            )}
            {daysToGo !== null && (
              <View style={[styles.heroDaysRibbon, { borderColor: ink, borderWidth: 1.5, backgroundColor: colors.surface }]}>
                <Text style={[styles.heroDaysText, { color: ink, fontFamily: font.bodyBold }]}>{daysToGo === 0 ? t('preg_anyDayNow') : t('profPreg_daysToGo', { n: daysToGo })}</Text>
              </View>
            )}
            {bp.birthLocation ? (
              <View style={[styles.heroPill, { backgroundColor: colors.surface, borderColor: ink, borderWidth: 1.5, marginTop: 12 }]}>
                <Ionicons name="location-outline" size={12} color={ink} />
                <Text style={[styles.heroPillText, { color: ink, fontFamily: font.bodyMedium }]}>{optText(t, bp.birthLocation)}</Text>
              </View>
            ) : null}
          </View>
        ) : (
        <PaperCard
          tint={isDark ? colors.surface : colors.bgWarm}
          radius={28}
          padding={24}
          style={styles.heroCard}
        >
          {/* Decorative floating stickers */}
          <View style={[styles.heroFloatA, { transform: [{ rotate: '-12deg' }] }]} pointerEvents="none">
            <StarSticker size={26} fill={stickers.yellow} />
          </View>
          <View style={[styles.heroFloatB, { transform: [{ rotate: '14deg' }] }]} pointerEvents="none">
            <FlowerSticker size={24} petal={stickers.green} center={stickers.yellow} />
          </View>
          <View style={[styles.heroFloatC, { transform: [{ rotate: '-8deg' }] }]} pointerEvents="none">
            <Squishy w={32} h={20} fill={stickers.blue} />
          </View>
          <View style={[styles.heroFloatD, { transform: [{ rotate: '18deg' }] }]} pointerEvents="none">
            <Sparkle size={20} fill={stickers.pink} />
          </View>

          {/* Tagline */}
          <Text style={[styles.heroTagline, { color: colors.textMuted, fontFamily: font.italic }]}>
            {t('profPreg_taglineExpecting')}
          </Text>

          {/* Heart with halo */}
          <View style={styles.heroHeartWrap}>
            <View
              style={[
                styles.heroHalo,
                { backgroundColor: isDark ? stickers.pink + '30' : stickers.pinkSoft },
              ]}
              pointerEvents="none"
            />
            <View style={styles.heroHaloRing} pointerEvents="none">
              <CircleDashed size={108} stroke={isDark ? stickers.pink : '#D87FA0'} />
            </View>
            <AnimatedHeartHero size={64} fill={stickers.pink} />
          </View>

          {/* Name + squiggle underline */}
          <Display size={36} color={colors.text} style={{ marginTop: 10 }}>
            {profile.name || t('sw1_pp_you')}
          </Display>
          <View style={{ marginTop: 2 }} pointerEvents="none">
            <Squiggle w={90} h={14} stroke={stickers.coral ?? '#EE7B6D'} />
          </View>

          {weekNumber != null && trimester != null && (
            <View style={styles.heroChips}>
              <View style={[styles.heroChip, { backgroundColor: stickers.lilacSoft, borderColor: stickers.lilac }]}>
                <Text style={[styles.heroChipText, { color: isDark ? stickers.lilac : '#3A2A6E', fontFamily: font.bodySemiBold }]}>
                  {t('profPreg_chipWeek', { n: weekNumber })}
                </Text>
              </View>
              <View style={[styles.heroChip, { backgroundColor: stickers.greenSoft, borderColor: stickers.green }]}>
                <Text style={[styles.heroChipText, { color: isDark ? stickers.green : '#2F4D1A', fontFamily: font.bodySemiBold }]}>
                  {t('profPreg_chipTrimester', { n: trimester })}
                </Text>
              </View>
            </View>
          )}

          {daysToGo !== null && (
            <View style={[styles.heroDaysRibbon, { borderColor: stickers.lilac, backgroundColor: colors.surface }]}>
              <Sparkle size={14} fill={stickers.yellow} />
              <Text style={[styles.heroDaysText, { color: colors.text, fontFamily: font.bodySemiBold }]}>
                {daysToGo === 0 ? t('preg_anyDayNow') : t('profPreg_daysToGo', { n: daysToGo })}
              </Text>
              <Sparkle size={14} fill={stickers.yellow} />
            </View>
          )}

          {bp.birthLocation ? (
            <View style={styles.heroPills}>
              <View style={[styles.heroPill, { backgroundColor: colors.surfaceRaised }]}>
                <Ionicons name="location-outline" size={12} color={colors.textSecondary} />
                <Text style={[styles.heroPillText, { color: colors.textSecondary, fontFamily: font.bodyMedium }]}>
                  {optText(t, bp.birthLocation)}
                </Text>
              </View>
            </View>
          ) : null}
        </PaperCard>
        )}

        {/* 2. Pregnancy Info */}
        <SectionCard
          title={t('sw1_pp_info')}
          sticker="cal"
          subtitle={t('sw1_pp_info_sub')}
          badge={<Character name="clock" size={26} />}
          badgeTint={stickers.lilacSoft}
        >
          <InfoRow
            dotColor={ROW_DOTS[0]}
            label={t('preg_profile_dueDate')}
            value={dueDate ? new Date(dueDate + 'T12:00:00').toLocaleDateString(dateLoc(), { month: 'long', day: 'numeric', year: 'numeric' }) : ''}
            onEdit={openDueDatePicker}
          />
          <InfoRow dotColor={ROW_DOTS[1]} label={t('preg_profile_currentWeek')} value={weekNumber != null ? t('profPreg_chipWeek', { n: weekNumber }) : ''} />
          <InfoRow dotColor={ROW_DOTS[2]} label={t('preg_profile_trimester')} value={weekNumber != null ? t(TRIMESTER_LABEL(weekNumber)) : ''} />
          <InfoRow dotColor={ROW_DOTS[3]} label={t('preg_profile_daysToGo')} value={daysToGo != null ? (daysToGo === 0 ? t('preg_anyDayNow') : t('sw1_pp_nDays', { n: daysToGo })) : ''} />
          <InfoRow
            dotColor={ROW_DOTS[4]}
            label={t('sw1_pp_lmp')}
            value={bp.lmpDate ? new Date(bp.lmpDate + 'T12:00:00').toLocaleDateString(dateLoc(), { month: 'long', day: 'numeric', year: 'numeric' }) : ''}
            onEdit={() => {
              setDraftLmpDate(bp.lmpDate ? new Date(bp.lmpDate + 'T00:00:00') : new Date())
              setLmpPickerOpen(true)
            }}
          />
          <InfoRow
            dotColor={ROW_DOTS[5]}
            label={t('preg_profile_conceptionType')}
            value={optText(t, bp.conceptionType ?? '')}
            onEdit={() => setOptionsSheet({
              label: t('preg_profile_conceptionType'),
              value: bp.conceptionType ?? '',
              options: CONCEPTION_TYPES,
              onSave: (v) => void saveBirthPreferences({ conceptionType: v }),
            })}
          />
          <InfoRow
            dotColor={ROW_DOTS[0]}
            label={t('preg_profile_bloodType')}
            value={optText(t, profile.bloodType)}
            onEdit={() => setOptionsSheet({
              label: t('preg_profile_bloodType'),
              value: profile.bloodType,
              options: BLOOD_TYPES,
              onSave: (v) => {
                setProfile((p) => ({ ...p, bloodType: v }))
                void saveProfileField('blood_type', v)
              },
            })}
          />
          <InfoRow
            dotColor={ROW_DOTS[1]}
            label={t('preg_profile_rhFactor')}
            value={optText(t, bp.rhFactor ?? '')}
            onEdit={() => setOptionsSheet({
              label: t('preg_profile_rhFactor'),
              value: bp.rhFactor ?? '',
              options: RH_FACTORS,
              onSave: (v) => void saveBirthPreferences({ rhFactor: v }),
            })}
          />
          <InfoRow
            dotColor={ROW_DOTS[2]}
            label={t('preg_profile_height')}
            value={bp.height ? `${bp.height} cm` : ''}
            onEdit={() => setWheelSheet({
              label: t('preg_profile_height'),
              value: bp.height ?? '170',
              options: HEIGHT_OPTIONS,
              unit: 'cm',
              onSave: (v) => void saveBirthPreferences({ height: v }),
            })}
          />
          <InfoRow
            dotColor={ROW_DOTS[3]}
            label={t('sw1_pp_prePregWeight')}
            value={bp.prePregnancyWeight ? formatWeight(parseFloat(bp.prePregnancyWeight), weightUnit) : ''}
            onEdit={() => setWheelSheet({
              label: t('sw1_pp_prePregWeight'),
              value: toWheelWeight(bp.prePregnancyWeight ?? '60.0'),
              options: wheelWeightOptions,
              unit: weightLabel(weightUnit),
              onSave: (v) => void saveBirthPreferences({ prePregnancyWeight: fromWheelWeight(v) }),
            })}
          />
          <InfoRow
            dotColor={ROW_DOTS[4]}
            label={t('preg_profile_currentWeight')}
            value={currentWeight ? formatWeight(parseFloat(currentWeight), weightUnit) : ''}
            onEdit={() => setWheelSheet({
              label: t('preg_profile_currentWeight'),
              value: toWheelWeight(currentWeight || '62.0'),
              options: wheelWeightOptions,
              unit: weightLabel(weightUnit),
              onSave: (v) => void saveCurrentWeight(fromWheelWeight(v)),
            })}
          />
          <InfoRow
            dotColor={ROW_DOTS[5]}
            label={t('preg_profile_weightGained')}
            value={(() => {
              const cur = parseFloat(currentWeight)
              const pre = parseFloat(bp.prePregnancyWeight ?? '')
              if (Number.isNaN(cur) || Number.isNaN(pre)) return ''
              const diff = cur - pre
              const sign = diff >= 0 ? '+' : ''
              return `${sign}${numLoc(kgToDisplay(diff, weightUnit), 1, 1)} ${weightLabel(weightUnit)}`
            })()}
          />
        </SectionCard>

        {/* Birth Planning — link to the full birth-plan screen */}
        <SectionCard
          title={t('sw1_pp_birthPlanning')}
          sticker="pencil"
          subtitle={t('sw1_pp_birthPlanning_sub')}
          badge={<Character name="calendar" size={26} />}
          badgeTint={stickers.greenSoft}
        >
          <Pressable
            onPress={() => router.push('/birth-plan')}
            style={[styles.linkRow, { borderBottomColor: diffuse ? colors.borderLight : colors.border }]}
          >
            <Text style={[styles.infoLabel, { color: diffuse ? colors.textMuted : ink, fontFamily: font.bodyMedium }]}>{t('profPreg_openBirthPlan')}</Text>
            <View style={styles.infoRight}>
              <Text style={[styles.infoValue, { color: colors.textSecondary, fontFamily: font.body }]}>{t('profPreg_birthPlanSubLabel')}</Text>
              <ChevronRight size={14} color={diffuse ? colors.textMuted : ink} strokeWidth={2} />
            </View>
          </Pressable>
        </SectionCard>

        {/* 3. Birth Preferences */}
        <SectionCard
          title={t('sw1_pp_birthPrefs')}
          sticker="heart"
          subtitle={t('sw1_pp_birthPrefs_sub')}
          badge={<Character name="heart" size={26} />}
          badgeTint={stickers.pinkSoft}
        >
          <InfoRow
            label={t('preg_profile_birthLocation')}
            value={optText(t, bp.birthLocation ?? '')}
            onEdit={() => setOptionsSheet({
              label: t('preg_profile_birthLocation'),
              value: bp.birthLocation ?? '',
              options: BIRTH_LOCATIONS,
              onSave: (v) => void saveBirthPreferences({ birthLocation: v }),
            })}
          />
          <InfoRow
            label={t('preg_profile_painManagement')}
            value={optText(t, bp.painManagement ?? '')}
            onEdit={() => setOptionsSheet({
              label: t('preg_profile_painManagement'),
              value: bp.painManagement ?? '',
              options: PAIN_MGMT_OPTIONS,
              onSave: (v) => void saveBirthPreferences({ painManagement: v }),
            })}
          />
          <InfoRow
            label={t('preg_profile_atmosphere')}
            value={optText(t, bp.atmosphere ?? '')}
            onEdit={() => setOptionsSheet({
              label: t('preg_profile_atmosphere'),
              value: bp.atmosphere ?? '',
              options: ATMOSPHERE_OPTIONS,
              onSave: (v) => void saveBirthPreferences({ atmosphere: v }),
            })}
          />
          <InfoRow
            label={t('preg_profile_cordCutting')}
            value={optText(t, bp.cordCutting ?? '')}
            onEdit={() => setOptionsSheet({
              label: t('preg_profile_cordCutting'),
              value: bp.cordCutting ?? '',
              options: CORD_CUTTING_OPTIONS,
              onSave: (v) => void saveBirthPreferences({ cordCutting: v }),
            })}
          />
          <InfoRow
            label={t('preg_profile_feedingPlan')}
            value={optText(t, bp.feedingPlan ?? '')}
            onEdit={() => setOptionsSheet({
              label: t('preg_profile_feedingPlan'),
              value: bp.feedingPlan ?? '',
              options: FEEDING_PLAN_OPTIONS,
              onSave: (v) => void saveBirthPreferences({ feedingPlan: v }),
            })}
          />
        </SectionCard>

        {/* 4. Birth Team */}
        <SectionCard
          title={t('sw1_pp_birthTeam')}
          sticker="bubble"
          subtitle={t('sw1_pp_birthTeam_sub')}
          badge={<Character name="community" size={26} />}
          badgeTint={stickers.blueSoft}
        >
          <Pressable
            onPress={() => router.push('/profile/care-circle')}
            style={[styles.linkRow, { borderBottomColor: diffuse ? colors.borderLight : colors.border }]}
          >
            <Text style={[styles.infoLabel, { color: diffuse ? colors.textMuted : ink, fontFamily: font.bodyMedium }]}>{t('profPreg_manageBirthTeam')}</Text>
            <View style={styles.infoRight}>
              <Text style={[styles.infoValue, { color: colors.textSecondary }]}>{t('profPreg_careCircle')}</Text>
              <ChevronRight size={14} color={diffuse ? colors.textMuted : ink} strokeWidth={2} />
            </View>
          </Pressable>
        </SectionCard>

        {/* 5. Health Flags */}
        <SectionCard
          title={t('sw1_pp_health')}
          sticker="thermo"
          subtitle={t('sw1_pp_health_sub')}
          badge={<Character name="health" size={26} />}
          badgeTint={stickers.peachSoft}
        >
          <InfoRow
            label={t('sw1_pp_conditions')}
            value={profile.healthNotes}
            onEdit={() => setEditField({
              label: t('sw1_pp_healthNotes'), value: profile.healthNotes,
              multiline: true,
              onSave: (v) => {
                setProfile((p) => ({ ...p, healthNotes: v }))
                void saveProfileField('health_notes', v)
              },
            })}
          />
        </SectionCard>

        {/* 6. Baby Info */}
        <SectionCard
          title={t('sw1_pp_baby')}
          sticker="baby"
          subtitle={t('sw1_pp_baby_sub')}
          badge={<Character name="baby" size={28} />}
          badgeTint={stickers.yellowSoft}
        >
          <InfoRow
            label={t('sw1_pp_babyName')}
            value={baby.name}
            onEdit={() => setEditField({
              label: t('sw1_pp_babyName'), value: baby.name,
              onSave: (v) => {
                setBaby((b) => ({ ...b, name: v }))
                void saveBabyField({ babyName: v })
              },
            })}
          />
          <InfoRow
            label={t('sw1_pp_sex')}
            value={optText(t, baby.sex)}
            onEdit={() => setOptionsSheet({
              label: t('sw1_pp_babySex'),
              value: baby.sex,
              options: SEX_OPTIONS,
              onSave: (v) => {
                setBaby((b) => ({ ...b, sex: v }))
                void saveBabyField({ babySex: v })
              },
            })}
          />
          <InfoRow
            label={t('sw1_pp_position')}
            value={optText(t, baby.position)}
            onEdit={() => setOptionsSheet({
              label: t('sw1_pp_babyPosition'),
              value: baby.position,
              options: POSITION_OPTIONS,
              onSave: (v) => {
                const pos = (POSITION_OPTIONS as readonly string[]).includes(v)
                  ? (v as BabyData['position'])
                  : 'unknown'
                setBaby((b) => ({ ...b, position: pos }))
                void saveBabyField({ babyPosition: pos })
              },
            })}
          />
          <InfoRow
            label={t('sw1_pp_lastScan')}
            value={baby.lastScanWeek ? t('profPreg_chipWeek', { n: baby.lastScanWeek }) : ''}
            onEdit={() => setWheelSheet({
              label: t('sw1_pp_lastScan'),
              value: baby.lastScanWeek || '20',
              options: SCAN_WEEK_OPTIONS,
              unit: '',
              onSave: (v) => {
                setBaby((b) => ({ ...b, lastScanWeek: v }))
                void saveBabyField({ lastScanWeek: v })
              },
            })}
          />
          {/* Always available here (the home offers it from week 37). */}
          <PillButton
            label={t('babyArrived_cta')}
            variant="ink"
            onPress={() => setBabyArrivedOpen(true)}
            style={{ marginTop: 14 }}
          />
        </SectionCard>

        {/* 7. Emergency Contacts */}
        <SectionCard
          title={t('sw1_pp_emergency')}
          sticker="phone"
          subtitle={t('sw1_pp_emergency_sub')}
          badge={<Character name="key" size={26} />}
          badgeTint={stickers.peachSoft}
        >
          <Pressable
            onPress={() => router.push('/profile/emergency-insurance')}
            style={styles.linkRow}
          >
            <Text style={[styles.infoLabel, { color: diffuse ? colors.textMuted : ink, fontFamily: font.bodyMedium }]}>{t('profPreg_emergencyCard')}</Text>
            <View style={styles.infoRight}>
              <Text style={[styles.infoValue, { color: diffuse ? brand.pregnancy : ink, fontFamily: font.bodySemiBold }]}>{t('profPreg_manageArrow')}</Text>
              <ChevronRight size={14} color={diffuse ? brand.pregnancy : ink} strokeWidth={2} />
            </View>
          </Pressable>
        </SectionCard>

        {/* 8. Postpartum Prep */}
        <SectionCard
          title={t('sw1_pp_postpartum')}
          sticker="flower"
          subtitle={t('sw1_pp_postpartum_sub')}
          badge={<Character name="selfcare" size={24} />}
          badgeTint={stickers.lilacSoft}
        >
          {POSTPARTUM_ITEMS.map((item) => (
            <Pressable
              key={item}
              onPress={() => setPostpartumDone((p) => ({ ...p, [item]: !p[item] }))}
              style={[styles.checkRow, { borderBottomColor: diffuse ? colors.borderLight : colors.border }]}
            >
              <View
                style={[
                  styles.checkbox,
                  {
                    backgroundColor: postpartumDone[item] ? (diffuse ? stickers.green : stickers.greenSoft) : 'transparent',
                    borderColor: diffuse ? (postpartumDone[item] ? stickers.green : colors.border) : colors.text,
                  },
                ]}
              >
                {postpartumDone[item] && <Check size={12} color={diffuse ? colors.bg : ink} strokeWidth={3} />}
              </View>
              <Text
                style={[
                  styles.checkLabel,
                  {
                    color: postpartumDone[item] ? colors.textMuted : colors.text,
                    textDecorationLine: postpartumDone[item] ? 'line-through' : 'none',
                  },
                ]}
              >
                {ITEM_KEYS[item] ? t(ITEM_KEYS[item]) : item}
              </Text>
            </Pressable>
          ))}
        </SectionCard>

        {/* 9. Breastfeeding Plan */}
        <SectionCard
          title={t('sw1_pp_bf')}
          sticker="love"
          subtitle={t('sw1_pp_bf_sub')}
          badge={<Character name="milk" size={26} />}
          badgeTint={stickers.pinkSoft}
        >
          <InfoRow
            label={t('sw1_pp_feedIntent')}
            value={optText(t, bp.breastfeedingGoal ?? '')}
            onEdit={() => setOptionsSheet({
              label: t('sw1_pp_feedIntent'),
              value: bp.breastfeedingGoal ?? '',
              options: FEEDING_PLAN_OPTIONS,
              onSave: (v) => void saveBirthPreferences({ breastfeedingGoal: v }),
            })}
          />
          <InfoRow
            label={t('sw1_pp_durationGoal')}
            value={optText(t, bp.durationGoal ?? '')}
            onEdit={() => setOptionsSheet({
              label: t('sw1_pp_durationGoal'),
              value: bp.durationGoal ?? '',
              options: DURATION_GOAL_OPTIONS,
              onSave: (v) => void saveBirthPreferences({ durationGoal: v }),
            })}
          />
          <InfoRow
            label={t('sw1_pp_lactation')}
            value={bp.lactationBooked ? t('sw1_pp_booked') : t('sw1_pp_notBooked')}
            onEdit={() => void saveBirthPreferences({ lactationBooked: !bp.lactationBooked })}
          />
          <InfoRow
            label={t('sw1_pp_pump')}
            value={bp.pumpOrdered ? t('sw1_pp_yes') : t('sw1_pp_notYet')}
            onEdit={() => void saveBirthPreferences({ pumpOrdered: !bp.pumpOrdered })}
          />
        </SectionCard>

        {/* 10. Nesting Checklist */}
        <SectionCard
          title={t('sw1_pp_nesting')}
          sticker="crib"
          subtitle={t('sw1_pp_nesting_sub')}
          badge={<Character name="night" size={26} />}
          badgeTint={stickers.blueSoft}
        >
          {NESTING_ITEMS.map((item) => (
            <Pressable
              key={item}
              onPress={() => setNestingDone((p) => ({ ...p, [item]: !p[item] }))}
              style={[styles.checkRow, { borderBottomColor: diffuse ? colors.borderLight : colors.border }]}
            >
              <View
                style={[
                  styles.checkbox,
                  {
                    backgroundColor: nestingDone[item] ? (diffuse ? stickers.green : stickers.greenSoft) : 'transparent',
                    borderColor: diffuse ? (nestingDone[item] ? stickers.green : colors.border) : colors.text,
                  },
                ]}
              >
                {nestingDone[item] && <Check size={12} color={diffuse ? colors.bg : ink} strokeWidth={3} />}
              </View>
              <Text
                style={[
                  styles.checkLabel,
                  {
                    color: nestingDone[item] ? colors.textMuted : colors.text,
                    textDecorationLine: nestingDone[item] ? 'line-through' : 'none',
                  },
                ]}
              >
                {ITEM_KEYS[item] ? t(ITEM_KEYS[item]) : item}
              </Text>
            </Pressable>
          ))}
        </SectionCard>

        <PillButton
          label={saving ? t('sw1_pp_saving') : t('sw1_pp_saveChanges')}
          variant="ink"
          onPress={() => setSavedAlertVisible(true)}
          disabled={saving}
          leading={
            <Ionicons
              name="checkmark-circle"
              size={18}
              color={isDark ? '#1A1713' : colors.bg}
            />
          }
          style={{ marginTop: 8, marginBottom: 16 }}
        />
      </ScrollView>
      </AfterTransition>

      {editField && (
        <EditFieldModal
          visible
          label={editField.label}
          value={editField.value}
          onSave={editField.onSave}
          onClose={() => setEditField(null)}
          multiline={editField.multiline}
        />
      )}

      {optionsSheet && (
        <OptionsSheet
          visible
          label={optionsSheet.label}
          value={optionsSheet.value}
          options={optionsSheet.options}
          onSave={optionsSheet.onSave}
          onClose={() => setOptionsSheet(null)}
        />
      )}

      <BabyArrivedSheet visible={babyArrivedOpen} onClose={() => setBabyArrivedOpen(false)} />

      {wheelSheet && (
        <WheelSheet
          visible
          label={wheelSheet.label}
          value={wheelSheet.value}
          options={wheelSheet.options}
          unit={wheelSheet.unit}
          onSave={wheelSheet.onSave}
          onClose={() => setWheelSheet(null)}
        />
      )}

      <StickerDateModal
        visible={lmpPickerOpen}
        title={t('sw1_pp_lmp')}
        value={draftLmpDate}
        onChange={setDraftLmpDate}
        onClose={() => setLmpPickerOpen(false)}
        onSave={() => {
          const d = draftLmpDate
          const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
          setLmpPickerOpen(false)
          void saveLmpDate(iso)
        }}
        // LMP 42 weeks back at most (= a due date two weeks past, week 42).
        minimumDate={new Date(Date.now() - 1000 * 60 * 60 * 24 * 7 * 42)}
        maximumDate={new Date()}
      />

      <StickerDateModal
        visible={dueDatePickerOpen}
        title={t('preg_profile_dueDate')}
        value={draftDueDate}
        onChange={setDraftDueDate}
        onClose={() => setDueDatePickerOpen(false)}
        onSave={() => applyDueDate(draftDueDate)}
        // Same window the weeks can show: 42w0d (two weeks past) … 280 days away (week 1, as in
        // onboarding). 42 weeks out gave "week 1 — 294 days to go"; 42 weeks back pinned week 42.
        minimumDate={new Date(Date.now() - 1000 * 60 * 60 * 24 * 14)}
        maximumDate={new Date(Date.now() + 1000 * 60 * 60 * 24 * 280)}
      />

      <PaperAlert
        visible={savedAlertVisible}
        title={t('sw1_pp_savedTitle')}
        italic={t('sw1_pp_savedItalic')}
        message={t('sw1_pp_savedMsg')}
        buttons={[
          {
            label: t('common_ok'),
            variant: 'primary',
            onPress: () => router.back(),
          },
        ]}
        onRequestClose={() => setSavedAlertVisible(false)}
      />
    </View>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  headerWrap: { paddingHorizontal: 16, paddingBottom: 6 },
  scroll: { paddingHorizontal: 20, paddingTop: 8 },

  siteHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 8 },
  siteTitle: { flex: 1, fontSize: 26, textTransform: 'uppercase', letterSpacing: 0.3 },
  siteModalTitle: { fontSize: 22, textTransform: 'uppercase', letterSpacing: 0.3 },
  siteSectionTitle: { fontSize: 17, textTransform: 'uppercase', letterSpacing: 0.3 },
  sectionSite: { borderTopWidth: 1, paddingTop: 16, paddingBottom: 8, marginBottom: 6 },
  heroSite: { alignItems: 'center', paddingBottom: 18 },
  heroEyebrow: { fontFamily: 'SpaceMono_400Regular', fontSize: 10, letterSpacing: 1.4, textTransform: 'uppercase', marginBottom: 6 },
  heroCard: { marginBottom: 18, alignItems: 'center', position: 'relative' as const, overflow: 'hidden' },
  heroSticker: { marginBottom: 4 },
  heroFloatA: { position: 'absolute', top: 14, left: 18 },
  heroFloatB: { position: 'absolute', top: 22, right: 22 },
  heroFloatC: { position: 'absolute', bottom: 22, left: 22 },
  heroFloatD: { position: 'absolute', bottom: 26, right: 24 },
  heroTagline: { fontSize: 12, letterSpacing: 0.5, marginBottom: 8, textTransform: 'lowercase' as const },
  heroHeartWrap: { width: 124, height: 124, alignItems: 'center', justifyContent: 'center', position: 'relative' as const },
  heroHalo: { position: 'absolute', width: 96, height: 96, borderRadius: 48 },
  heroHaloRing: { position: 'absolute', width: 108, height: 108, alignItems: 'center', justifyContent: 'center' },
  heroChips: { flexDirection: 'row', gap: 8, marginTop: 14, flexWrap: 'wrap', justifyContent: 'center' },
  heroChip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  heroChipText: { fontSize: 12 },
  heroDaysRibbon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 14,
  },
  heroDaysText: { fontSize: 13 },
  heroPills: { flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap', justifyContent: 'center' },
  heroPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999 },
  heroPillText: { fontSize: 12 },

  sectionCard: {
    borderRadius: 28,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    shadowColor: '#141313',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 2,
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  sectionBadge: {
    width: 44, height: 44, borderRadius: 22, borderWidth: 1.2,
    alignItems: 'center', justifyContent: 'center',
  },
  sectionSubtitle: { fontSize: 13, marginTop: 2 },

  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  modalHeaderBadge: {
    width: 44, height: 44, borderRadius: 22, borderWidth: 1.2,
    alignItems: 'center', justifyContent: 'center',
  },
  modalHeaderSub: { fontSize: 13, marginTop: 2 },
  modalCloseX: {
    width: 32, height: 32, borderRadius: 16, borderWidth: 1.5,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#141313',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 2,
  },
  optionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    height: 52,
    borderRadius: 999,
    marginBottom: 10,
  },

  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1 },
  infoLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  infoDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 1.2 },
  infoLabel: { fontSize: 14 },
  infoRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  infoValue: { fontSize: 14, maxWidth: 180, textAlign: 'right' },
  linkRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12 },

  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1 },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, justifyContent: 'center', alignItems: 'center' },
  checkLabel: { fontSize: 14, flex: 1 },

  editOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(20,19,19,0.6)' },
  editSheet: { padding: 24, borderTopLeftRadius: 32, borderTopRightRadius: 32 },
  editInput: { borderRadius: 18, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 14, fontSize: 16, marginTop: 12 },
  editButtons: { flexDirection: 'row', gap: 12, marginTop: 16 },
  editBtn: { flex: 1, paddingVertical: 14, borderRadius: 999, alignItems: 'center' },
  editBtnText: { fontSize: 15 },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 8,
  },
  optionText: { fontSize: 15 },

  dateModalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(20,19,19,0.6)' },
  dateModalSheet: { borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingBottom: 24 },
  dateModalHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingTop: 18, paddingBottom: 6,
  },
  dateModalTitle: { fontSize: 16 },
  dateModalCancel: { fontSize: 15 },
  dateModalSave: { fontSize: 15 },
})
