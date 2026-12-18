// Moves every position of one component group into another, then deletes the emptied group.
import type Cwa from '#cwa/cwa'
import { orderedPositionIris } from './ordered-position-iris'

export async function mergeComponentGroup($cwa: Cwa, sourceIri: string, targetIri: string): Promise<{ failed: string[], sourceDeleted: boolean }> {
  if (sourceIri === targetIri) {
    return { failed: [], sourceDeleted: false }
  }
  const failed: string[] = []
  let after = orderedPositionIris($cwa, targetIri).at(-1)
  for (const positionIri of orderedPositionIris($cwa, sourceIri)) {
    const moved = await $cwa.resourcesManager.updateResource({
      endpoint: positionIri,
      data: after ? { componentGroup: targetIri, after } : { componentGroup: targetIri },
      refreshEndpoints: [targetIri, sourceIri],
    })
    if (!moved) {
      failed.push(positionIri)
      continue
    }
    after = positionIri
  }
  await $cwa.resourcesManager.refreshComponentGroupOrder(targetIri)
  if (failed.length) {
    return { failed, sourceDeleted: false }
  }
  await $cwa.resourcesManager.deleteResource({ endpoint: sourceIri }, true)
  return { failed, sourceDeleted: !$cwa.resources.getResource(sourceIri).value }
}
