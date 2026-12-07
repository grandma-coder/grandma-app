import { wheelIndex } from '../wheelIndex'

const KG = ['35.0', '35.5', '36.0', '61.5', '62.0', '62.5']

describe('wheelIndex', () => {
  it('finds an exact match', () => {
    expect(wheelIndex(KG, '61.5')).toBe(3)
  })
  it('matches a stored value without the trailing .0', () => {
    expect(wheelIndex(KG, '62')).toBe(4)
  })
  it('snaps an off-grid value to the nearest option', () => {
    expect(wheelIndex(KG, '62.3')).toBe(5)
    expect(wheelIndex(KG, '61.6')).toBe(3)
  })
  it('falls back to the first option for empty or non-numeric values', () => {
    expect(wheelIndex(KG, '')).toBe(0)
    expect(wheelIndex(['A+', 'B-'], 'B-')).toBe(1)
    expect(wheelIndex(['A+', 'B-'], 'x')).toBe(0)
  })
})
