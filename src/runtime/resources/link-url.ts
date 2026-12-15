// Checks whether a value is a link address the admin accepts, and whether it points to another site.
const PATH = /^\/(?!\/)\S*$/
const ABSOLUTE = /^https?:\/\/[^\s/?#]+(?:[/?#]\S*)?$/i
const IN_PAGE = /^#\S*$/
const CONTACT = /^(?:mailto|tel):\S+$/i
const MAX_LENGTH = 2048

export function isLinkUrl(value: unknown): boolean {
  return typeof value === 'string' && value.length <= MAX_LENGTH && [PATH, ABSOLUTE, IN_PAGE, CONTACT].some(pattern => pattern.test(value))
}

export function isOffSiteUrl(value: unknown): boolean {
  return typeof value === 'string' && ABSOLUTE.test(value)
}
