// Finds a search term in text and cuts a long text so its match shows.
const SHOWN_LENGTH = 40
const LEAD_LENGTH = 20

export function matchIndex(text: string, term: string) {
  return term ? text.toLowerCase().indexOf(term.toLowerCase()) : -1
}

export function excerptAround(text: string, term: string) {
  const at = matchIndex(text, term)
  if (at < 0 || at + term.length <= SHOWN_LENGTH) {
    return text
  }
  const space = text.indexOf(' ', at - LEAD_LENGTH)
  return `…${text.slice(space >= 0 && space < at ? space + 1 : at)}`
}
