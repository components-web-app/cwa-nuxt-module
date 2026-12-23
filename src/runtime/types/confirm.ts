// Options for the confirm dialog: its lines, typed confirmation and password step-up.
export interface CwaConfirmLine {
  text: string
  emphasis?: 'strong' | 'muted' | 'danger'
}

export interface CwaConfirmTyped {
  noun: string
  value: string
}

export type CwaConfirmFactor = string | Record<string, unknown>

export interface CwaConfirmTwoFactor {
  methods: string[]
  message?: string
  blocked?: true
}

export interface CwaConfirmRefused {
  password?: string
  twoFactor?: CwaConfirmTwoFactor
}

export interface CwaConfirmPassword {
  submit: (password: string, twoFactorCode?: CwaConfirmFactor) => Promise<string | CwaConfirmRefused | undefined>
  error?: string | CwaConfirmRefused
  given?: string
  twoFactor?: CwaConfirmTwoFactor
  passkey?: () => Promise<Record<string, unknown>>
}

export type CwaConfirmChoice = 'go' | 'extra' | 'alternative'

export interface CwaConfirmOptions {
  title: string
  description?: string
  lines?: CwaConfirmLine[]
  keep?: string
  go: string
  tone?: 'danger' | 'accent'
  typed?: CwaConfirmTyped
  password?: CwaConfirmPassword
  work?: (choice: CwaConfirmChoice) => Promise<unknown>
}
