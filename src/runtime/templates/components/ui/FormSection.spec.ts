// @vitest-environment nuxt
import { afterEach, describe, expect, test } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { h } from 'vue'
import { axe } from '../../../../../test/utils/axe'
import FormSection from './FormSection.vue'

enableAutoUnmount(afterEach)

function grid(count: number, columns: 1 | 2 = 2, hidden = 0) {
  const wrapper = mount(FormSection, {
    props: { title: 'Appearance', columns },
    slots: {
      default: () => [
        ...Array.from({ length: count }, (_, index) => h('div', { 'data-testid': 'item' }, `Item ${index}`)),
        ...Array.from({ length: hidden }, () => null),
      ],
    },
  })
  return wrapper.get('[data-testid="form-section-grid"]').classes()
}

describe('CwaUiFormSection grid (#461)', () => {
  test('one item is full width', () => {
    expect(grid(1)).toEqual(['cwa:grid', 'cwa:grid-cols-1', 'cwa:gap-y-stack', 'cwa:gap-x-4'])
  })

  test('two items share a row once the section is wide enough, else stack', () => {
    expect(grid(2)).toContain('cwa:@lg:grid-cols-2')
    expect(grid(2)).not.toContain('cwa:@lg:*:first:col-span-2')
  })

  test('three items put the first on its own full row and the other two side by side, as the old Appearance did, never leaving an empty cell; narrow, they stack', () => {
    expect(grid(3)).toEqual(expect.arrayContaining(['cwa:grid-cols-1', 'cwa:@lg:grid-cols-2', 'cwa:@lg:*:first:col-span-2']))
  })

  test('an item rendered as nothing (a v-if, Style with no options) is not counted, so two items still share a row', () => {
    expect(grid(2, 2, 1)).toContain('cwa:@lg:grid-cols-2')
    expect(grid(2, 2, 1)).not.toContain('cwa:@lg:*:first:col-span-2')
  })

  test('four items fill two rows of two; five give the first its own row too', () => {
    expect(grid(4)).not.toContain('cwa:@lg:*:first:col-span-2')
    expect(grid(5)).toEqual(expect.arrayContaining(['cwa:@lg:grid-cols-2', 'cwa:@lg:*:first:col-span-2']))
  })

  test('a one-column section always stacks', () => {
    expect(grid(3, 1).some(name => /grid-cols-2|col-span/.test(name))).toBe(false)
  })
})

describe('CwaUiFormSection (#461)', () => {
  test('a titled section is named by its h3 heading in fg-secondary, with its description below', async () => {
    const wrapper = mount(FormSection, { props: { title: 'Search engines', description: 'What people see in search results.' }, slots: { default: '<p>field</p>' }, attachTo: document.body })
    const heading = wrapper.get('h3')

    expect(heading.text()).toBe('Search engines')
    expect(heading.classes()).toEqual(expect.arrayContaining(['cwa:text-section', 'cwa:text-fg-secondary']))
    expect(wrapper.attributes('aria-labelledby')).toBe(heading.attributes('id'))
    expect(wrapper.text()).toContain('What people see in search results.')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('a section after the first has a rule and the section space above it', () => {
    expect(mount(FormSection).classes()).toEqual(expect.arrayContaining(['cwa:not-first:border-t', 'cwa:not-first:mt-section', 'cwa:not-first:pt-section']))
  })
})
