import { describe, expect, test, vi } from 'vitest'
import { trashOrigin, trashRefusal, trashTitle } from './trash-words'
import { httpError } from '../../../../test/utils/http-error'

vi.mock('#build/cwa-config', () => ({ resourcesConfig: { HtmlContent: { name: 'Text' } } }))

const page = (title: string | null, routePath: string | null) => ({ iri: '/_/pages/1', title, routePath })

describe('why Trash refused', () => {
  test.each([
    ['component_gone', 'Its content no longer exists.', false],
    ['group_gone', 'Its old place no longer exists.', true],
    ['inside_itself', 'Its old place is now inside the component itself.', true],
    ['component_not_allowed', 'Its old place no longer allows this component.', true],
    ['ui_not_allowed', 'Its old place no longer allows its UI or style.', true],
    ['group_full', 'Its old place is full.', true],
  ])('a restore refused with %s says so, and offers a new place only where one would help', (reason, text, newPlace) => {
    expect(trashRefusal(httpError(409, { reason, detail: 'Reworded.' }))).toEqual({ text, newPlace, gone: false })
  })

  test.each([
    ['restored by someone else', httpError(409, { reason: 'not_binned' })],
    ['deleted for good by someone else', httpError(404, { detail: 'Not Found' })],
  ])('one already %s is gone from Trash', (_name, error) => {
    expect(trashRefusal(error)).toEqual({ text: 'It isn\'t in Trash any more.', newPlace: false, gone: true })
  })

  test.each([
    ['dynamic_position', 'This place is filled from page data, so it can\'t go to Trash.'],
    ['empty_position', 'There is no component here to move to Trash.'],
  ])('moving to Trash refused with %s says so', (reason, text) => {
    expect(trashRefusal(httpError(422, { reason })).text).toBe(text)
  })

  test.each([
    ['no permission', httpError(403, { reason: 'publish_permission_live_change', detail: 'Access Denied.' }), 'This would change the live site straight away. Someone who can publish needs to do this.'],
    ['an unknown reason', httpError(409, { reason: 'constructor', detail: 'Something new.' }), 'Something new.'],
    ['no words at all', httpError(500, '<html>'), 'The server answered 500.'],
    ['no answer', new Error('offline'), 'Check your connection, then try again.'],
  ])('%s', (_name, error, text) => {
    expect(trashRefusal(error)).toEqual({ text, newPlace: false, gone: false })
  })
})

describe('what is in Trash', () => {
  test.each([
    [{ label: ' Welcome ', componentType: 'HtmlContent' }, 'Welcome'],
    [{ label: null, componentType: 'HtmlContent' }, 'Text'],
    [{ label: null, componentType: 'ImageGallery' }, 'Image gallery'],
    [{ label: null, componentType: null }, 'Component'],
  ])('is named by its label, its component\'s name, or what is left: %j', (entry, title) => {
    expect(trashTitle(entry)).toBe(title)
  })

  test.each([
    [{ layout: { iri: '/_/layouts/1', reference: 'main' }, renderedOn: [page('Home', '/')], renderedOnCount: 9 }, 'From the layout main'],
    [{ layout: null, renderedOn: [page('Home', '/')], renderedOnCount: 1 }, 'From Home (/)'],
    [{ layout: null, renderedOn: [page(null, '/about')], renderedOnCount: 2 }, 'From /about and 1 more page'],
    [{ layout: null, renderedOn: [page('Draft', null)], renderedOnCount: 4 }, 'From Draft and 3 more pages'],
    [{ layout: null, renderedOn: [page(null, null)], renderedOnCount: 1 }, 'From a page with no title'],
    [{ layout: null, renderedOn: [], renderedOnCount: 0 }, undefined],
  ])('says where it came from, case %#', (entry, origin) => {
    expect(trashOrigin(entry)).toBe(origin)
  })
})
