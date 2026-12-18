// The tab an arrow, Home or End key moves to, in a row or a column of tabs.
export function tabKeyTarget(event: KeyboardEvent, index: number, count: number, vertical = false): number | undefined {
  const moves: Record<string, number> = { [vertical ? 'ArrowDown' : 'ArrowRight']: index + 1, [vertical ? 'ArrowUp' : 'ArrowLeft']: index - 1, Home: 0, End: count - 1 }
  if (!(event.key in moves) || event.altKey || event.metaKey || event.ctrlKey || !count) {
    return undefined
  }
  event.preventDefault()
  return (moves[event.key]! + count) % count
}
