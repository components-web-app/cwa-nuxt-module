// Reads a positive whole number from a runtime config value, or nothing.
export function positiveInteger(value: number | string | undefined): number | undefined {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : undefined
}
