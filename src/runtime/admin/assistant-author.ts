export function assistantAuthor(name: string | null | undefined, username: string | null | undefined): string {
  const assistant = username ? `${username}'s assistant` : 'an assistant'
  return name ? `${name}, ${assistant}` : assistant
}
