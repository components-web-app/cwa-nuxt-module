// Answers once per Cwa whether the API has any page data types.
import { pageDataTypes } from './page-data-types'
import type Cwa from '#cwa/cwa'

export function hasPageDataTypes($cwa: Cwa): Promise<boolean> {
  const slot = $cwa.services.get('pageDataPresence', () => ({}))
  slot.answer ??= $cwa.getApiDocumentation().then(docs => pageDataTypes(docs).length > 0, () => {
    slot.answer = undefined
    return false
  })
  return slot.answer
}
