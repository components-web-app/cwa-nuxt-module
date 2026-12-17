// Words shared by the change history and the security log: humanised names and deleted users.
const DELETED_USER = /^(?:deleted-user-[0-9a-f]{16}|forgotten-user)$/

export function humanise(name: string): string {
  const words = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function isDeletedUser(name: string | null | undefined): boolean {
  return !!name && DELETED_USER.test(name)
}
