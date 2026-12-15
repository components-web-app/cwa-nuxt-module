// Compares the text typed into a confirm with the value it asks for, ignoring case and outer spaces.
export function typedMatches(typed: string, value: string) {
  return typed.trim().toLocaleLowerCase() === value.trim().toLocaleLowerCase()
}

export function typedCanStillMatch(typed: string, value: string) {
  return value.trim().toLocaleLowerCase().startsWith(typed.trimStart().toLocaleLowerCase())
}
