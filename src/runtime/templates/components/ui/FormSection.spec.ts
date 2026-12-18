// @vitest-environment nuxt
import { afterEach, describe, expect, test } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { h } from 'vue'
import { axe } from '../../../../../test/utils/axe'
import { shownFill } from '../../../../../test/utils/kit-css'
import { plainSectionsKey } from '../core/ui/field-keys'
import SectionGrid from './SectionGrid.vue'
import FormSection from './FormSection.vue'

enableAutoUnmount(afterEach)

function grid(count: number, columns: 1 | 2 = 2, hidden = 0, plain = true) {
  const wrapper = mount(FormSection, {
    props: { title: 'Appearance', columns },
    global: { provide: { [plainSectionsKey as symbol]: plain } },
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
  const plain = { global: { provide: { [plainSectionsKey as symbol]: true } } }

  test('a titled section is named by its h3 heading, white and above the container, with its description below the title', async () => {
    const wrapper = mount(FormSection, { props: { title: 'Search engines', description: 'What people see in search results.' }, slots: { default: '<p>field</p>' }, attachTo: document.body })
    const heading = wrapper.get('h3')
    const box = wrapper.get('[data-testid="form-section-grid"]')

    expect(heading.text()).toBe('Search engines')
    expect(heading.classes()).toEqual(expect.arrayContaining(['cwa:text-section', 'cwa:text-fg']))
    expect(wrapper.attributes('aria-labelledby')).toBe(heading.attributes('id'))
    expect(wrapper.text()).toContain('What people see in search results.')
    expect(box.element.contains(heading.element)).toBe(false)
    expect(heading.element.compareDocumentPosition(box.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('on a page its rows sit in one dark container divided by lines, with no rule between sections; in a dialog they sit on the dialog, with one', () => {
    const page = mount(FormSection)
    expect(shownFill(page.get('[data-testid="form-section-grid"]').element)).toBe('surface')
    expect(page.get('[data-testid="form-section-grid"]').classes()).toContain('cwa:form-rows')
    expect(page.classes()).toContain('cwa:not-first:mt-section')
    expect(page.classes()).not.toContain('cwa:not-first:border-t')

    const dialog = mount(FormSection, plain)
    expect(dialog.get('[data-testid="form-section-grid"]').classes()).not.toContain('cwa:bg-surface')
    expect(dialog.get('[data-testid="form-section-grid"]').classes()).not.toContain('cwa:form-rows')
    expect(dialog.classes()).toEqual(expect.arrayContaining(['cwa:not-first:border-t', 'cwa:not-first:mt-section', 'cwa:not-first:pt-section']))
  })

  test('two fields side by side on a page have padding around them, not a line between', () => {
    expect(grid(2, 2, 0, false)).toEqual(expect.arrayContaining(['cwa:p-5', 'cwa:@lg:grid-cols-2']))
    expect(grid(2, 2, 0, false)).not.toContain('cwa:form-rows')
  })
})

describe('CwaUiSectionGrid', () => {
  test('lays sections out in two columns, or three, once it is wide enough, and one below that', () => {
    const classes = (columns?: 2 | 3) => mount(SectionGrid, { props: { columns } }).get('[data-testid="section-grid"]').classes()
    expect(classes()).toEqual(expect.arrayContaining(['cwa:grid-cols-1', 'cwa:@2xl/sections:grid-cols-2']))
    expect(classes()).not.toContain('cwa:@5xl/sections:grid-cols-3')
    expect(classes(3)).toContain('cwa:@5xl/sections:grid-cols-3')
  })

  test('a section spans the columns and rows it asks for, only where the grid has them', () => {
    const classes = (props = {}) => mount(FormSection, { props }).classes().filter(name => name.includes('-span-'))
    expect(classes()).toEqual([])
    expect(classes({ colSpan: 2, rowSpan: 2 })).toEqual(['cwa:@2xl/sections:col-span-2', 'cwa:@2xl/sections:row-span-2'])
    expect(classes({ colSpan: 3 })).toEqual(['cwa:@2xl/sections:col-span-2', 'cwa:@5xl/sections:col-span-3'])
  })
})
