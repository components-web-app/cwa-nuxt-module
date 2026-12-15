// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { parse } from '@vue/compiler-sfc'
import postcss from 'postcss'
import type { AtRule, Rule } from 'postcss'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { axe } from '../../../../../../test/utils/axe'
import HotSpot from './HotSpot.vue'

vi.mock('#cwa/composables/public/cwa', () => ({ useCwa: () => ({ admin: { eventBus: { emit: vi.fn() } } }) }))

enableAutoUnmount(afterEach)

const source = readFileSync(resolve(import.meta.dirname, 'HotSpot.vue'), 'utf8')
const css = parse(source).descriptor.styles.map(style => style.content).join('\n')
const root = postcss.parse(css)

function declarationsIn(scope: postcss.Container, pseudo: 'before' | 'after') {
  const found: Record<string, string> = {}
  scope.walkRules((rule: Rule) => {
    if (scope === root && rule.parent?.type === 'atrule') {
      return
    }
    const selector = rule.selector.replace(/\s+/g, '')
    const parent = rule.parent && 'selector' in rule.parent ? (rule.parent as Rule).selector.replace(/\s+/g, '') : ''
    const full = selector.startsWith('&') ? parent + selector.slice(1) : selector
    if (full === `.cwa\\:hot-spot:${pseudo}` || full === `.cwa\\:hot-spot::${pseudo}`) {
      rule.walkDecls((declaration) => {
        found[declaration.prop] = declaration.value
      })
    }
  })
  return found
}

function reducedMotion() {
  const rules: AtRule[] = []
  root.walkAtRules('media', (rule) => {
    if (/prefers-reduced-motion:\s*reduce/.test(rule.params)) {
      rules.push(rule)
    }
  })
  return rules
}

describe('the hot spot', () => {
  test.each(['before', 'after'] as const)('pulses its %s ring three times with motion allowed, then rests (#667)', (pseudo) => {
    const animation = declarationsIn(root, pseudo).animation
    expect(animation).not.toMatch(/infinite/)
    expect(animation?.split(/\s+/)).toContain('3')
  })

  test.each(['before', 'after'] as const)('with reduced motion its %s ring does not move but still shows', (pseudo) => {
    const media = reducedMotion()
    expect(media.length).toBeGreaterThan(0)
    const reduced = Object.assign({}, ...media.map(rule => declarationsIn(rule, pseudo)))
    expect(reduced.animation).toBe('none')
    expect(reduced.transform).toMatch(/^scale\(1\.[1-9]\d*\)$/)
  })
})

describe('the empty group\'s + (#663)', () => {
  function mountSpot(props: Record<string, unknown> = {}) {
    return mount(HotSpot, {
      props: { screenReaderAction: 'Add a component to this group', iri: '/_/component_groups/g', ...props },
      attrs: { 'aria-describedby': 'why' },
      attachTo: document.body,
    })
  }

  test('draws a + and is named for what it does, marking the group it adds to', async () => {
    const wrapper = mountSpot()

    const button = wrapper.get('button')
    expect(button.text()).toBe('Add a component to this group')
    const plus = button.get('svg')
    expect(plus.attributes('aria-hidden')).toBe('true')
    expect(plus.findAll('path, line').length).toBeGreaterThan(0)
    expect(button.attributes('data-cwa-add-to-group')).toBe('/_/component_groups/g')
    expect(button.attributes('aria-disabled')).toBeUndefined()
    expect(button.attributes('type')).toBe('button')
    expect(await axe(document.body)).toHaveNoViolations()
  })

  test('when disabled it says so to assistive technology and stays focusable, so its reason can still be read', async () => {
    const wrapper = mountSpot({ disabled: true })

    const button = wrapper.get('button')
    expect(button.attributes('aria-disabled')).toBe('true')
    expect(button.attributes('disabled')).toBeUndefined()
    expect(button.attributes('aria-describedby')).toBe('why')
    expect(button.classes()).not.toContain('cwa:hot-spot')
    expect(button.classes()).toContain('cwa:cursor-not-allowed')
    expect(await axe(document.body)).toHaveNoViolations()
  })
})
