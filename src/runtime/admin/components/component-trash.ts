// Moves component placements to Trash and puts them back, keeping the page on screen in step.
import type Cwa from '#cwa/cwa'
import { binPosition, binRefusal, readBin, restorePosition } from '#cwa/api/reports/component-bin'
import type { ComponentUsage } from '#cwa/admin/components/component-usage'
import { trashRefusal } from '#cwa/admin/components/trash-words'
import { selectWhenShown } from '#cwa/admin/editing/action-focus'
import { useCwaToast } from '#cwa/composables/cwa-toast'

const TOAST_MS = 10_000

interface TrashedPlace {
  position: string
  group?: string
}

export function hasTrash($cwa: Cwa): Promise<boolean> {
  const slot = $cwa.services.get('trashPresence', () => ({}))
  slot.answer ??= readBin($cwa).then(() => true, (error) => {
    const { status } = binRefusal(error)
    if (status !== 404 && status !== 403) {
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
    return undoable ? { position, group } : undefined
  }

  async function putBack({ position, group }: TrashedPlace) {
    await write(group, async () => {
      await restorePosition($cwa, position)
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
        refusal ??= trashRefusal(error).text
      }
    }
    const shown = restored.find(place => isOnScreen(place.group))
    shown && $cwa.admin.isEditing && selectWhenShown($cwa, shown.position)
    if (!refusal) {
      toast.show({ tone: 'success', title: `“${name}” restored` })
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
