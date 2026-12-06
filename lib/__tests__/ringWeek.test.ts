import { ringWeek } from '../pregnancyWeeks'

describe('ringWeek', () => {
  it('keeps weeks 1–40 as they are', () => {
    expect(ringWeek(1)).toBe(1)
    expect(ringWeek(37)).toBe(37)
    expect(ringWeek(40)).toBe(40)
  })
  it('holds at 40 past the due date instead of wrapping to week 1', () => {
    expect(ringWeek(41)).toBe(40)
    expect(ringWeek(42)).toBe(40)
  })
  it('never goes below 1', () => {
    expect(ringWeek(0)).toBe(1)
  })
})
