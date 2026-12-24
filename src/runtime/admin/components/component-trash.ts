// Moves component placements to Trash and puts them back, keeping the page on screen in step.
import type Cwa from '#cwa/cwa'
import { binPosition, binRefusal, readBin, restorePosition } from '#cwa/api/reports/component-bin'
import type { ComponentUsage } from '#cwa/admin/components/component-usage'
import { trashRefusal } from '#cwa/admin/components/trash-words'
import { selectWhenShown } from '#cwa/admin/editing/action-focus'
import { useCwaToast } from '#cwa/composables/cwa-toast'
import { CwaActionStopped } from '#cwa/events/cwa-events'

const TOAST_MS = 10_000

interface TrashedPlace {
  position: string
  group?: string
  component?: string
}

export async function restoreFromTrash($cwa: Cwa, position: string, component?: string) {
  const action = { iri: component ?? position, targetIri: position, from: 'trash' as const }
  await $cwa.events.run({ name: 'restore', ...action }, () => restorePosition($cwa, position))
  $cwa.events.tell('cwa:resource:restored', action)
}

export function hasTrash($cwa: Cwa): Promise<boolean> {
  const slot = $cwa.services.get('trashPresence', () => ({}))
  slot.answer ??= readBin($cwa).then(() => true, (error) => {
    if (binRefusal(error).status !== 404) {
      slot.answer = undefined
    }
    return false
  })
  return slot.answer
}

export function trashablePositions(usage: ComponentUsage | undefined) {
  return new Set((usage?.locations ?? []).flatMap(({ componentPosition, pageDataProperty }) => componentPosition && !pageDataProperty ? [componentPosition] : []))
}

export function useComponentTrash($cwa: Cwa) {
  const toast = useCwaToast()
  const { resources, resourcesManager: manager } = $cwa

  const isOnScreen = (group: string | undefined): group is string => !!group && resources.currentIds.includes(group)

  function write(group: string | undefined, send: () => Promise<void>) {
    return group ? manager.queueComponentGroupWrite(group, send) : send()
  }

  async function trash(position: string): Promise<TrashedPlace | undefined> {
    const group: string | undefined = resources.getResource(position).value?.data?.componentGroup
    const component: string | undefined = resources.getResource(position).value?.data?.component
    let undoable = true
    await write(group, async () => {
      try {
        await binPosition($cwa, position)
      }
      catch (error) {
        if (binRefusal(error).reason !== 'already_binned') {
          throw error
        }
        undoable = false
      }
      manager.removeResource({ resource: position })
      isOnScreen(group) && await manager.refreshEndpoints([group]).catch(() => undefined)
    })
    return undoable ? { position, group, component } : undefined
  }

  async function putBack({ position, group, component }: TrashedPlace) {
    await write(group, async () => {
      await restoreFromTrash($cwa, position, component)
      if (isOnScreen(group)) {
        await manager.refreshEndpoints([position, group]).catch(() => undefined)
        await manager.refreshComponentGroupOrder(group)
      }
    })
  }

  async function undo(name: string, places: TrashedPlace[]) {
    const restored: TrashedPlace[] = []
    let refusal: string | undefined
    for (const place of places) {
      try {
        await putBack(place)
        restored.push(place)
      }
      catch (error) {
        if (error instanceof CwaActionStopped) {
          console.warn(error.message)
          continue
        }
        refusal ??= trashRefusal(error).text
      }
    }
    const shown = restored.find(place => isOnScreen(place.group))
    shown && $cwa.admin.isEditing && selectWhenShown($cwa, shown.position)
    if (!refusal && restored.length === places.length) {
      toast.show({ tone: 'success', title: `“${name}” restored` })
      return
    }
    if (!refusal && !restored.length) {
      return
    }
    toast.show({
      tone: restored.length ? 'warning' : 'error',
      title: restored.length ? `“${name}” restored to ${restored.length} of ${places.length} places` : `“${name}” wasn't restored`,
      description: refusal,
    })
  }

  async function moveToTrash(componentIri: string, name: string, positions: string[]): Promise<boolean> {
    await Promise.all(resources.findAllPublishableIris(componentIri).map(iri => manager.settleUpdates(iri, false)))
    const undoable: TrashedPlace[] = []
    let moved = 0
    let refusal: string | undefined
    for (const position of positions) {
      try {
        const place = await trash(position)
        place && undoable.push(place)
        moved++
      }
      catch (error) {
        refusal ??= trashRefusal(error).text
      }
    }
    if (!moved) {
      toast.show({ tone: 'error', title: `“${name}” wasn't moved to Trash`, description: refusal })
      return false
    }
    toast.show({
      tone: refusal ? 'warning' : 'success',
      title: refusal ? `“${name}” moved to Trash from ${moved} of ${positions.length} places` : `“${name}” moved to Trash`,
      description: refusal ?? ($cwa.auth.hasRole('ROLE_CMS_ADMIN') ? 'You can restore it later from Site settings.' : undefined),
      duration: refusal ? undefined : TOAST_MS,
      actions: undoable.length ? [{ label: 'Undo', onClick: () => undo(name, undoable) }] : undefined,
    })
    return true
  }

  return { moveToTrash }
}
