import type { CwaFieldState } from './state'

type FieldStates = { [field: string]: CwaFieldState }

export function withFieldState(states: FieldStates | undefined, field: string, state: CwaFieldState | undefined): FieldStates | undefined {
  if (state) {
    return { ...states, [field]: state }
  }
  if (!states || !(field in states)) {
    return states
  }
  const { [field]: _removed, ...rest } = states
  return rest
}
