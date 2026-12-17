import { describe, expect, test } from 'vitest'
import { unpublishedCount } from './unpublished-count'
import { NEW_RESOURCE_IRI } from '../../storage/stores/resources/state'

const live = (iri: string, draft?: string) => ({ data: { '@id': iri, '_metadata': { publishable: { published: true } }, 'draftResource': draft } })
const draft = (iri: string, published?: string) => ({ data: { '@id': iri, '_metadata': { publishable: { published: false } }, 'publishedResource': published } })

describe('the unpublished count beside Done counts the page on screen', () => {
  test('each draft once, so a component with a draft and a live version counts once, and nothing for live-only or unpublishable resources', () => {
    expect(unpublishedCount({
      '/component/a': live('/component/a', '/component/a?draft'),
      '/component/a?draft': draft('/component/a?draft', '/component/a'),
      '/component/b?draft': draft('/component/b?draft'),
      '/component/c': live('/component/c'),
      '/_/component_positions/1': { data: { '@id': '/_/component_positions/1', '_metadata': {} } },
      '/component/d': { data: undefined },
    }, false)).toBe(2)
  })

  test('a component started but not added yet counts too, and only once', () => {
    expect(unpublishedCount({
      [NEW_RESOURCE_IRI]: draft(NEW_RESOURCE_IRI),
    }, true)).toBe(1)
    expect(unpublishedCount({}, true)).toBe(1)
    expect(unpublishedCount({}, false)).toBe(0)
  })
})
