// The cycle mood scale is shown by three surfaces (log form, today card, today dashboard),
// each with its own key prefix. A user must see the same five words everywhere, and no two
// steps of the scale may share a label.
import type { TranslationKeys } from '../i18n/keys'
import { en } from '../i18n/en'
import { ptBR } from '../i18n/pt-BR'
import { es } from '../i18n/es'
import { fr } from '../i18n/fr'
import { de } from '../i18n/de'
import { it as itLang } from '../i18n/it'
import { ja } from '../i18n/ja'
import { ko } from '../i18n/ko'
import { zh } from '../i18n/zh'
import { ar } from '../i18n/ar'
import { hi } from '../i18n/hi'
import { tr } from '../i18n/tr'

const LOCALES: Record<string, TranslationKeys> = {
  en, 'pt-BR': ptBR, es, fr, de, it: itLang, ja, ko, zh, ar, hi, tr,
}
const STEPS = ['low', 'down', 'okay', 'good', 'great'] as const
const PREFIXES = ['cycleLogForm_mood', 'cyc_mood', 'cycleDash_mood'] as const

function scale(dict: TranslationKeys, prefix: string): string[] {
  const d = dict as unknown as Record<string, string>
  return STEPS.map((s) => d[`${prefix}_${s}`])
}

describe.each(Object.entries(LOCALES))('cycle mood scale (%s)', (_lang, dict) => {
  test('same labels on every surface', () => {
    const base = scale(dict, PREFIXES[0])
    for (const p of PREFIXES.slice(1)) expect(scale(dict, p)).toEqual(base)
  })
  test('five distinct labels', () => {
    expect(new Set(scale(dict, PREFIXES[0])).size).toBe(STEPS.length)
  })
})
