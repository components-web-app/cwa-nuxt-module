export function typedMatches(typed: string, value: string) {
  return typed.trim().toLocaleLowerCase() === value.trim().toLocaleLowerCase()
}

export function typedCanStillMatch(typed: string, value: string) {
  return value.trim().toLocaleLowerCase().startsWith(typed.trimStart().toLocaleLowerCase())
}
