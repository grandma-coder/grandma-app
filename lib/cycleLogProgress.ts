// "N of M logged" on the cycle Today card. Counted over the signal chips the
// user actually sees, so the hint never disagrees with the checkmarks.
export interface ProgressChip {
  done: boolean
}

export function logProgress(chips: readonly ProgressChip[]): { done: number; total: number } {
  return { done: chips.filter((c) => c.done).length, total: chips.length }
}
