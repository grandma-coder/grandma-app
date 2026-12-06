import { formatDayRange } from '../dateRange'

const d = (iso: string) => new Date(iso + 'T00:00:00')

describe('formatDayRange', () => {
  it('keeps the language word order inside one month', () => {
    expect(formatDayRange(d('2026-12-18'), d('2026-12-24'), 'en-US')).toBe('Dec 18–24')
    expect(formatDayRange(d('2026-12-18'), d('2026-12-24'), 'pt-BR')).toBe('18–24 de dez.')
    expect(formatDayRange(d('2026-12-18'), d('2026-12-24'), 'es-ES')).toBe('18–24 dic')
  })
  it('spells both dates when the range crosses a month', () => {
    expect(formatDayRange(d('2026-12-30'), d('2027-01-04'), 'pt-BR')).toBe('30 de dez. – 4 de jan.')
  })
})
