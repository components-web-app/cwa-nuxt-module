// The words saying who has the other version of a component, draft or published, open or is editing it.
import { peerName } from '#cwa/resources/model-editors'
import type { PresenceActivity, PresenceUser, PresenceVersion } from './presence'

interface VersionPeer {
  user: PresenceUser
  isSelf: boolean
  state: PresenceActivity
}

const VERSION_NAMES: Record<PresenceVersion, string> = { draft: 'the draft', published: 'the published version' }

export function otherVersionPart(editing: boolean, version: PresenceVersion) {
  return editing ? `editing ${VERSION_NAMES[version]}` : `has ${VERSION_NAMES[version]} open`
}

export function otherVersionNote(peers: VersionPeer[], version: PresenceVersion): string | undefined {
  const people = new Map<string, { name: string, isSelf: boolean, editing: boolean }>()
  for (const peer of peers) {
    const person = people.get(peer.user.id) ?? { name: peerName(peer.user.name, peer.isSelf), isSelf: peer.isSelf, editing: false }
    person.editing ||= peer.state === 'editing'
    people.set(peer.user.id, person)
  }
  const list = [...people.values()].sort((a, b) => Number(b.isSelf) - Number(a.isSelf))
  const where = VERSION_NAMES[version]
  if (list.length === 1) {
    const [person] = list as [typeof list[number]]
    if (person.isSelf) {
      return person.editing ? `You're editing ${where} in another window` : `You have ${where} open in another window`
    }
    return person.editing ? `${person.name} is editing ${where}` : `${person.name} has ${where} open`
  }
  if (!list.length) {
    return
  }
  const names = list.map(person => person.name)
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)} are in ${where}`
}
