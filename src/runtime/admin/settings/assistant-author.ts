// Names an assistant by its own name and the user who connected it, for history and audit entries.
export function assistantAuthor(name: string | null | undefined, username: string | null | undefined): string {
  const assistant = username ? `${username}'s assistant` : 'an assistant'
  return name ? `${name}, ${assistant}` : assistant
}
