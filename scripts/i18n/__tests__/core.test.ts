import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { fnv1a } from '../../../lib/i18nHash'
import { diffSet, looksUntranslated, paramMismatch, readLocaleFile, writeLocaleFile } from '../core'

describe('fnv1a', () => {
  it('is a stable 8-hex hash', () => {
    expect(fnv1a('abc')).toMatch(/^[0-9a-f]{8}$/)
    expect(fnv1a('abc')).toBe(fnv1a('abc'))
    expect(fnv1a('abc')).not.toBe(fnv1a('abd'))
  })
})

describe('diffSet', () => {
  const english = { a: 'One', b: 'Two', c: 'Three' }
  it('flags missing, stale and removed keys', () => {
    const locale = { a: 'Um', b: 'Dois', z: 'Velho' }
    const done = { a: fnv1a('One'), b: fnv1a('Two (old)') }
    const { todo, removed } = diffSet(english, locale, done)
    expect(todo.sort()).toEqual(['b', 'c']) // b stale, c missing
    expect(removed).toEqual(['z'])
  })
  it('re-translates a value with a stray backslash (escape written twice)', () => {
    const done = { a: fnv1a('One'), b: fnv1a('Two'), c: fnv1a('Three') }
    const { todo } = diffSet(english, { a: 'Um\\u2026', b: 'Dois', c: 'Três' }, done)
    expect(todo).toEqual(['a'])
  })
  it('is clean when every key matches its hash', () => {
    const done = { a: fnv1a('One'), b: fnv1a('Two'), c: fnv1a('Three') }
    expect(diffSet(english, { a: 'Um', b: 'Dois', c: 'Três' }, done)).toEqual({ todo: [], removed: [] })
  })
})

describe('paramMismatch', () => {
  it('detects renamed or dropped params', () => {
    expect(paramMismatch('Hi {{name}}', 'Olá {{nome}}')).toBe(true)
    expect(paramMismatch('Hi {{name}}', 'Olá')).toBe(true)
    expect(paramMismatch('{{a}} and {{b}}', '{{b}} e {{a}}')).toBe(false)
  })
})

describe('locale file round-trip', () => {
  it('keeps untouched lines, updates, appends and removes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'i18n-'))
    const p = join(dir, 'pt-BR.ts')
    const src = [
      '// header',
      "import type { X } from './types'",
      '',
      'export const ptBR: X = {',
      '  keep: "a \\"q\\" \\n ç",',
      "  single: 'it\\'s',",
      '  change: "old",',
      '  drop: "bye",',
      '  "pillar_a-b": "hífen",',
      '}',
      '',
    ].join('\n')
    writeFileSync(p, src)
    expect(readLocaleFile(p)).toEqual({ keep: 'a "q" \n ç', single: "it's", change: 'old', drop: 'bye', 'pillar_a-b': 'hífen' })
    writeLocaleFile(p, { change: 'novo', added: 'olá "x"', 'pillar_a-b': 'traço' }, ['drop'])
    const out = readFileSync(p, 'utf8')
    expect(out).toContain('  keep: "a \\"q\\" \\n ç",')
    expect(out).toContain("  single: 'it\\'s',")
    expect(out).toContain('  change: "novo",')
    expect(out).not.toContain('drop')
    expect(out).toMatch(/ {2}added: "olá \\"x\\"",\n}\n$/)
    expect(out).toContain('  "pillar_a-b": "traço",')
    expect(readLocaleFile(p)).toEqual({ keep: 'a "q" \n ç', single: "it's", change: 'novo', 'pillar_a-b': 'traço', added: 'olá "x"' })
  })
})

import { fillPlaceholders } from '../core'

describe('fillPlaceholders (hidden languages)', () => {
  it('adds new English keys as placeholders and drops removed ones, keeping translations', () => {
    const dir = mkdtempSync(join(tmpdir(), 'i18n-'))
    const p = join(dir, 'fr.ts')
    writeFileSync(p, 'export const fr: X = {\n  a: "Un",\n  gone: "Parti",\n}\n')
    fillPlaceholders(p, { a: 'One', b: 'Two' })
    expect(readLocaleFile(p)).toEqual({ a: 'Un', b: 'Two' })
  })
})

describe('looksUntranslated', () => {
  it('catches English left in a locale even when only the apostrophe differs', () => {
    expect(looksUntranslated('I agree to the app’s features.', "I agree to the app's features.")).toBe(true)
  })
  it('accepts real translations and brand-only strings', () => {
    expect(looksUntranslated('I agree to the terms.', 'Eu concordo com os termos.')).toBe(false)
    expect(looksUntranslated('Grandma', 'Grandma')).toBe(false)
  })
  it('catches upper-case labels left in English', () => {
    expect(looksUntranslated('FERTILE WINDOW', 'FERTILE WINDOW')).toBe(true)
    expect(looksUntranslated('MOOD', 'MOOD')).toBe(true)
    expect(looksUntranslated('Fertile Window', 'Fertile Window')).toBe(true)
  })
  it('accepts acronyms and words that are the same in the language', () => {
    expect(looksUntranslated('BBT', 'BBT')).toBe(false)
    expect(looksUntranslated('TOTAL', 'TOTAL')).toBe(false)
    expect(looksUntranslated('Okay', 'Okay')).toBe(false)
  })
})

describe('diffSet retranslates English left in a locale', () => {
  it('queues a key whose value is still the English sentence', () => {
    const english = { a: 'Keep this for later.' }
    const { todo } = diffSet(english, { a: 'Keep this for later.' }, { a: fnv1a('Keep this for later.') })
    expect(todo).toEqual(['a'])
  })
})
