import { logProgress } from '../cycleLogProgress'

describe('logProgress', () => {
  it('counts only the signals the user can see', () => {
    const chips = [
      { key: 'mood', done: true },
      { key: 'symptoms', done: false },
      { key: 'period_start', done: true },
    ]
    expect(logProgress(chips)).toEqual({ done: 2, total: 3 })
  })
  it('is zero of zero when nothing is shown', () => {
    expect(logProgress([])).toEqual({ done: 0, total: 0 })
  })
})
