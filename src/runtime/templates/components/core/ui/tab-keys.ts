// The tab a tab strip's arrow, Home or End key moves to.
export function tabKeyTarget(event: KeyboardEvent, index: number, count: number): number | undefined {
  const moves: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: count - 1 }
  if (!(event.key in moves) || event.altKey || event.metaKey || event.ctrlKey || !count) {
    return undefined
  }
  event.preventDefault()
  return (moves[event.key]! + count) % count
}
