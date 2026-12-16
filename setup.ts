import { afterAll, beforeAll, beforeEach, vi } from 'vitest'
import { config, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { HoverCardContent, HoverCardRoot, PopoverContent, PopoverRoot, TooltipContent, TooltipProvider, TooltipRoot } from 'reka-ui'

// https://test-utils.vuejs.org/guide/extending-vtu/plugins.html#stubs-plugin
config.plugins.createStubs = function ({ name, component }) {
  const componentName = name || component.__file?.split('/').pop()?.replace('.vue', '')

  return defineComponent({
    name: `${componentName}`,
    props: component.props,
    setup(props, { slots }) {
      return () => h(`${componentName}-stub`, props, slots?.default?.())
    },
  })
}

beforeAll(async () => {
  if (!globalThis.document) {
    return
  }
  const contents = [
    () => h(PopoverRoot, { open: true, modal: false }, () => h(PopoverContent, () => 'x')),
    () => h(PopoverRoot, { open: true, modal: true }, () => h(PopoverContent, () => 'x')),
    () => h(HoverCardRoot, { open: true }, () => h(HoverCardContent, () => 'x')),
    () => h(TooltipProvider, () => h(TooltipRoot, { open: true }, () => h(TooltipContent, () => 'x'))),
    () => h(TooltipProvider, { disableHoverableContent: true }, () => h(TooltipRoot, { open: true }, () => h(TooltipContent, () => 'x'))),
  ]
  for (const render of contents) {
    const wrapper = mount(defineComponent({ render }), { attachTo: document.body })
    await vi.waitFor(() => {
      if (!document.querySelector('[data-reka-popper-content-wrapper], [role="dialog"], [role="tooltip"]')) {
        throw new Error('reka content not loaded')
      }
    })
    wrapper.unmount()
  }
})

beforeEach(() => {
  globalThis.document?.querySelectorAll('[data-sheet-leaving]').forEach(copy => copy.remove())
})

afterAll(() => {
  globalThis.window?.useNuxtApp?.().$cwa?.auth['cancelSessionCheck']?.()
})
