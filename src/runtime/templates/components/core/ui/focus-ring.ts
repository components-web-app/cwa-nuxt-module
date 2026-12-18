// The keyboard focus rings every kit and admin control shares.
const focusRingBase = 'cwa:outline-1 cwa:outline-transparent cwa:focus-visible:outline-2'

export const focusRing = `${focusRingBase} cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-accent-fg`

export const focusRingInset = `${focusRingBase} cwa:focus-visible:-outline-offset-2 cwa:focus-visible:outline-accent-fg`

export const focusRingOnInfo = `${focusRingBase} cwa:focus-visible:outline-offset-2 cwa:focus-visible:outline-accent-on-info`

export const focusFill = 'cwa:outline-1 cwa:outline-transparent cwa:focus-visible:bg-surface cwa:focus-visible:text-fg cwa:focus-visible:underline cwa:focus-visible:underline-offset-4'
