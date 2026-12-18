// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { mount, RouterLinkStub } from '@vue/test-utils'
import { h } from 'vue'
import { axe } from '../../../../../test/utils/axe'
import { drawsFocusRing } from '../../../../../test/utils/focus-ring'
import Stat from './Stat.vue'
import { hoverLine, statLook, statTones } from '../core/ui/kit-looks'

type Props = InstanceType<typeof Stat>['$props']

function mountStat(props: Props) {
  return mount(Stat, { props, attachTo: document.body, global: { stubs: { NuxtLink: RouterLinkStub } } })
}

const up = { text: '12%', direction: 'up', tone: 'good' } as const

describe('CwaUiStat', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  test('the label and its value are one term and its description, so a screen reader reads them as one item', () => {
    const wrapper = mountStat({ label: 'Revenue', value: '£1,240' })

    const list = wrapper.get('dl')
    expect(list.findAll('dt')).toHaveLength(1)
    expect(list.get('dt').text()).toBe('Revenue')
    const descriptions = list.findAll('dd')
    expect(descriptions).toHaveLength(1)
    expect(descriptions[0]!.text()).toBe('£1,240')
    expect(descriptions[0]!.element.previousElementSibling).toBe(list.get('dt').element)
    expect(descriptions[0]!.classes()).toEqual(expect.arrayContaining(['cwa:text-title', 'cwa:tabular-nums']))
  })

  test('the change and the caption describe the same term, after its value', () => {
    const wrapper = mountStat({ label: 'Orders', value: '86', change: up, caption: 'vs previous 30 days' })

    const descriptions = wrapper.get('dl').findAll('dd')
    expect(descriptions.map(dd => dd.text())).toEqual(['86', 'Up 12%', 'vs previous 30 days'])
    expect(descriptions[2]!.classes()).toContain(statLook.caption)
  })

  test.each([
    ['up', 'Up'],
    ['down', 'Down'],
    ['flat', 'No change'],
  ] as const)('a change %s is said in words and shown by its own arrow, never by colour alone', (direction, words) => {
    const wrapper = mountStat({ label: 'Orders', value: '86', change: { text: '4', direction, tone: 'neutral' } })

    const change = wrapper.get('[data-testid="stat-change"]')
    expect(change.get('.cwa\\:sr-only').text()).toBe(words)
    const glyph = change.get('svg')
    expect(glyph.attributes('aria-hidden')).toBe('true')
    expect(glyph.attributes('data-direction')).toBe(direction)
  })

  test('each direction draws a different arrow', () => {
    const paths = (['up', 'down', 'flat'] as const).map(direction => mountStat({ label: 'Orders', value: '86', change: { text: '4', direction, tone: 'neutral' } }).get('[data-testid="stat-change"] svg path').attributes('d'))

    expect(new Set(paths).size).toBe(3)
  })

  test.each([
    ['good', 'up'],
    ['bad', 'up'],
    ['good', 'down'],
    ['neutral', 'flat'],
  ] as const)('a %s change going %s takes its tone\'s colour, whatever its direction, so refunds going up can read as bad', (tone, direction) => {
    const wrapper = mountStat({ label: 'Refunds', value: '£90', change: { text: '3', direction, tone } })

    const change = wrapper.get('[data-testid="stat-change"]')
    expect(change.classes()).toContain(statTones[tone])
    for (const other of Object.values(statTones).filter(look => look !== statTones[tone])) {
      expect(change.classes()).not.toContain(other)
    }
    expect(change.get('svg').attributes('data-direction')).toBe(direction)
  })

  test('without a link it is not focusable and holds no link', () => {
    const wrapper = mountStat({ label: 'Revenue', value: '£1,240' })

    expect(wrapper.findAll('a')).toHaveLength(0)
    expect(wrapper.element.hasAttribute('tabindex')).toBe(false)
    expect(wrapper.classes()).toContain(statLook.tile)
    expect(wrapper.classes()).not.toEqual(expect.arrayContaining(hoverLine.split(' ')))
  })

  test('with a link the whole tile is one link, named by what it shows, with a focus ring and a line sliding in on hover', () => {
    const wrapper = mountStat({ label: 'Revenue', value: '£1,240', change: up, caption: 'vs previous 30 days', to: '/_cwa/orders' })

    const link = wrapper.getComponent(RouterLinkStub)
    expect(link.props('to')).toBe('/_cwa/orders')
    expect(link.element).toBe(wrapper.element)
    expect(wrapper.findAll('a')).toHaveLength(1)
    expect(link.find('dl').exists()).toBe(true)
    expect(link.attributes('aria-label')).toBeUndefined()
    expect(link.findAll('dt, dd').map(part => part.text())).toEqual(['Revenue', '£1,240', 'Up 12%', 'vs previous 30 days'])
    expect(drawsFocusRing(link.classes())).toBe(true)
    expect(link.classes()).toEqual(expect.arrayContaining([statLook.tile, 'cwa:relative', ...hoverLine.split(' ')]))
  })

  test('loading keeps the value\'s line and the change\'s line, each holding a skeleton in place of its text, and says it is busy', () => {
    const loaded = mountStat({ label: 'Revenue', value: '£1,240', change: up })
    const loading = mountStat({ label: 'Revenue', value: '£1,240', change: up, loading: true })

    expect(loading.attributes('aria-busy')).toBe('true')
    expect(loaded.attributes('aria-busy')).toBeUndefined()
    const [value, change] = loading.findAll('dd')
    const [loadedValue, loadedChange] = loaded.findAll('dd')
    expect(value!.classes()).toEqual(loadedValue!.classes())
    expect(change!.classes()).toEqual(expect.arrayContaining(loadedChange!.classes().filter(name => !Object.values(statTones).includes(name))))
    for (const dd of [value!, change!]) {
      const skeleton = dd.get('[data-testid="stat-skeleton"]')
      expect(skeleton.attributes('aria-hidden')).toBe('true')
      expect(skeleton.classes()).toEqual(expect.arrayContaining(['cwa:skeleton', 'cwa:h-[1lh]']))
    }
    expect(value!.text()).toBe('Loading')
    expect(value!.get('.cwa\\:sr-only').text()).toBe('Loading')
    expect(loading.text()).not.toContain('£1,240')
    expect(loading.text()).not.toContain('12%')
    expect(loading.find('[data-testid="stat-change"] svg').exists()).toBe(false)
  })

  test('loading with no change still holds the change\'s line, so the tile keeps its size when the change arrives', () => {
    const wrapper = mountStat({ label: 'Revenue', value: '', loading: true })

    expect(wrapper.findAll('dd')).toHaveLength(2)
    expect(wrapper.findAll('[data-testid="stat-skeleton"]')).toHaveLength(2)
  })

  test('can shrink in an app\'s grid or flex row and wraps a long value rather than widening the row', () => {
    const wrapper = mountStat({ label: 'Revenue', value: '£1,240,000,000.00' })

    expect(wrapper.classes()).toEqual(expect.arrayContaining(['cwa:min-w-0']))
    expect(wrapper.get('dd').classes()).toContain('cwa:break-words')
  })

  describe('a trend line', () => {
    const withTrend = (props: Partial<Props> = {}) => mount(Stat, {
      props: { label: 'Orders', value: '86', change: up, caption: 'vs previous 30 days', ...props },
      slots: { trend: () => h('svg', { 'data-testid': 'line' }) },
      attachTo: document.body,
      global: { stubs: { NuxtLink: RouterLinkStub } },
    })

    test('an app\'s own line goes under the figure in the accent colour, hidden from screen readers because the change already says it', async () => {
      const wrapper = withTrend({ to: '/_cwa/orders' })
      const trend = wrapper.get('[data-testid="stat-trend"]')
      expect(trend.find('[data-testid="line"]').exists()).toBe(true)
      expect(trend.element.previousElementSibling).toBe(wrapper.get('dl').element)
      expect(trend.attributes('aria-hidden')).toBe('true')
      expect(trend.classes()).toContain('cwa:text-accent-fg')
      expect(await axe(wrapper.element)).toHaveNoViolations()
    })

    test('while loading a skeleton holds its place at the same height, so nothing moves when the line arrives', () => {
      const loading = withTrend({ loading: true }).get('[data-testid="stat-trend"]')
      expect(loading.find('[data-testid="line"]').exists()).toBe(false)
      expect(loading.find('[data-testid="stat-skeleton"]').exists()).toBe(true)
      expect(loading.element.children[0]!.className).toBe(withTrend().get('[data-testid="stat-trend"]').element.children[0]!.className)
    })

    test('a tile without one has no empty space for it', () => {
      expect(mountStat({ label: 'Orders', value: '86' }).find('[data-testid="stat-trend"]').exists()).toBe(false)
    })
  })

  describe('has no axe violations', () => {
    const states: [string, Props][] = [
      ['plain', { label: 'Revenue', value: '£1,240' }],
      ['good up', { label: 'Revenue', value: '£1,240', change: up }],
      ['bad up', { label: 'Refunds', value: '£90', change: { text: '3', direction: 'up', tone: 'bad' } }],
      ['flat', { label: 'Visitors', value: '1,024', change: { text: '0%', direction: 'flat', tone: 'neutral' } }],
      ['with a caption', { label: 'Orders', value: '86', change: { text: '5', direction: 'down', tone: 'bad' }, caption: 'vs previous 30 days' }],
      ['linked', { label: 'Orders', value: '86', change: up, caption: 'vs previous 30 days', to: '/_cwa/orders' }],
      ['loading', { label: 'Revenue', value: '', loading: true }],
      ['linked and loading', { label: 'Orders', value: '', loading: true, to: '/_cwa/orders' }],
    ]

    test.each(states)('%s', async (_, props) => {
      const wrapper = mountStat(props)

      expect(await axe(wrapper.element)).toHaveNoViolations()
    })
  })
})
