// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { computed, reactive, ref, shallowRef } from 'vue'
import { resetLocalTimeZone } from '@internationalized/date'
import { axe } from '../../../../../../../../../test/utils/axe'
import Publish from './Publish.vue'
import DatePicker from '#cwa/templates/components/ui/DatePicker.vue'
import Toggle from '#cwa/templates/components/ui/Toggle.vue'

const iri = ref('/component/draft')
const resourceData = ref<Record<string, any>>({})
const updateResource = vi.fn()
const alternate = ref<string | undefined>()
const state: Record<string, any> = reactive({})
const canPublish = ref(true)

const mockCwa = {
  resources: {
    getResource: vi.fn(() => computed(() => ({ data: resourceData.value }))),
    findDraftComponentIri: vi.fn(() => computed(() => alternate.value)),
    findPublishedComponentIri: vi.fn(() => computed(() => alternate.value)),
  },
  resourcesManager: { updateResource },
  auth: { canPublish: computed(() => canPublish.value) },
  admin: {
    resourceStackManager: {
      forcePublishedVersion: ref<boolean | undefined>(false),
      currentIri: iri,
      getState: (key: string) => state[key],
      setState: (key: string, value: any) => {
        state[key] = value
      },
    },
  },
}

const otherVersion = reactive<{ peers: Record<string, unknown>[] }>({ peers: [] })
const askedAbout: string[] = []
const realtime = vi.hoisted(() => ({ view: undefined as unknown }))

vi.mock('#cwa/resources/realtime-view', () => ({ realtimeView: () => realtime }))

vi.mock('#cwa/composables/cwa', () => ({ useCwa: () => mockCwa }))

vi.mock('#cwa/composables/cwa-resource-manager-tab', () => ({
  useCwaResourceManagerTab: () => ({
    iri,
    resource: computed(() => ({ data: resourceData.value })),
    $cwa: mockCwa,
    exposeMeta: { disabled: ref(false), fields: [] },
  }),
}))

realtime.view = shallowRef({
  inOtherVersion: (on: string) => {
    askedAbout.push(on)
    return otherVersion.peers
  },
})

const SAM = { user: { id: '/users/sam', name: 'Sam' }, isSelf: false, clientId: 'c1' }

function mountPublish(attachTo?: HTMLElement) {
  return mount(Publish, { attachTo })
}

function draft(publishedAt?: string | null) {
  resourceData.value = {
    '@id': iri.value,
    ...(publishedAt !== undefined ? { publishedAt } : {}),
    '_metadata': { publishable: { published: false } },
  }
}

function switchNamed(wrapper: ReturnType<typeof mountPublish>, name: string) {
  const label = wrapper.findAll('label').find(each => each.text() === name)
  return label ? wrapper.get(`#${label.attributes('for')}`) : undefined
}

enableAutoUnmount(afterEach)

describe('Publish tab on the kit (#459)', () => {
  const originalTz = process.env.TZ

  beforeEach(() => {
    process.env.TZ = 'Europe/London'
    resetLocalTimeZone()
    vi.useFakeTimers({ now: new Date('2026-09-25T12:00:00Z'), toFake: ['Date'] })
    updateResource.mockReset()
    canPublish.value = true
    alternate.value = undefined
    otherVersion.peers = []
    askedAbout.splice(0)
    mockCwa.admin.resourceStackManager.forcePublishedVersion.value = false
    for (const key of Object.keys(state)) {
      delete state[key]
    }
  })

  afterEach(() => {
    process.env.TZ = originalTz
    resetLocalTimeZone()
    vi.useRealTimers()
  })

  test('is one manager-tab row whose publish action is pinned in the bar, not in the tab', () => {
    draft()
    const wrapper = mountPublish()

    expect(wrapper.find('[data-testid="manager-tab"]').exists()).toBe(true)
    expect(wrapper.findAll('button').map(button => button.text())).not.toContain('Publish now')
    expect(wrapper.findAll('button').map(button => button.text())).not.toContain('Schedule')
  })

  test('a draft has a Schedule switch, off, and no date picker until it is switched on', () => {
    draft()
    const wrapper = mountPublish()

    expect(switchNamed(wrapper, 'Schedule')!.attributes('role')).toBe('switch')
    expect(switchNamed(wrapper, 'Schedule')!.attributes('aria-checked')).toBe('false')
    expect(wrapper.findComponent(DatePicker).exists()).toBe(false)
  })

  test('switching scheduling on shows the date picker, offering nothing earlier than now, and shares the choice with the bar', async () => {
    draft()
    const wrapper = mountPublish()

    await switchNamed(wrapper, 'Schedule')!.trigger('click')

    expect(state.publishScheduling).toBe(true)
    expect(wrapper.findComponent(DatePicker).props('min')).toBe('2026-09-25T12:00:00.000Z')
    await wrapper.findComponent(DatePicker).vm.$emit('update:modelValue', '2026-10-01T08:00:00.000Z')
    expect(state.publishScheduleValue).toBe('2026-10-01T08:00:00.000Z')
  })

  test('switching scheduling off again removes the date picker', async () => {
    draft()
    const wrapper = mountPublish(document.body)

    await switchNamed(wrapper, 'Schedule')!.trigger('click')
    expect(wrapper.findComponent(DatePicker).exists()).toBe(true)
    await switchNamed(wrapper, 'Schedule')!.trigger('click')

    expect(state.publishScheduling).toBe(false)
    expect(wrapper.findComponent(DatePicker).exists()).toBe(false)
  })

  test('a scheduled draft opens with scheduling on and has its date in the picker', () => {
    draft('2026-10-01T08:00:00+00:00')
    const wrapper = mountPublish()

    expect(switchNamed(wrapper, 'Schedule')!.attributes('aria-checked')).toBe('true')
    expect(wrapper.findComponent(DatePicker).props('modelValue')).toBe('2026-10-01T08:00:00+00:00')
  })

  test('a live resource with no draft has nothing to schedule and says so', () => {
    resourceData.value = {
      '@id': iri.value,
      'publishedAt': '2026-01-01T00:00:00+00:00',
      '_metadata': { publishable: { published: true } },
    }
    const wrapper = mountPublish()

    expect(wrapper.findComponent(DatePicker).exists()).toBe(false)
    expect(switchNamed(wrapper, 'Schedule')).toBeUndefined()
    expect(wrapper.text()).toContain('There is no draft to publish')
  })

  test('with both versions, Edit live version switches what the bar edits, and explains itself in an info popover', async () => {
    draft()
    alternate.value = '/component/live'
    const wrapper = mountPublish()

    expect(wrapper.find('[data-testid="field-info"]').attributes('aria-label')).toBe('About Edit live version')
    expect(wrapper.findAllComponents(Toggle).find(toggle => toggle.props('label') === 'Edit live version')!.props('info')).toBe('Visitors see changes to the live version immediately.')
    await switchNamed(wrapper, 'Edit live version')!.trigger('click')

    expect(mockCwa.admin.resourceStackManager.forcePublishedVersion.value).toBe(true)
  })

  test('has no axe violations', async () => {
    draft('2026-10-01T08:00:00+00:00')
    alternate.value = '/component/live'
    const wrapper = mountPublish(document.body)

    expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()
  })

  describe('someone who cannot publish (#634)', () => {
    const REASON = 'Someone who can publish needs to do this.'

    function toggleNamed(wrapper: ReturnType<typeof mountPublish>, label: string) {
      return wrapper.findAllComponents(Toggle).find(toggle => toggle.props('label') === label)!
    }

    test('Edit live version and Schedule are shown, disabled, saying who can do it', () => {
      canPublish.value = false
      alternate.value = '/component/live'
      draft()
      const wrapper = mountPublish()

      for (const label of ['Edit live version', 'Schedule']) {
        expect(toggleNamed(wrapper, label).props()).toMatchObject({ disabled: true, disabledReason: REASON })
      }
    })

    test('the live version selected never reads as being edited live', () => {
      canPublish.value = false
      alternate.value = '/component/draft-of-live'
      resourceData.value = { '@id': iri.value, '_metadata': { publishable: { published: true } } }
      const wrapper = mountPublish()

      expect(toggleNamed(wrapper, 'Edit live version').props('modelValue')).toBe(false)
    })

    test('someone who can publish gets both enabled', () => {
      alternate.value = '/component/live'
      draft()
      const wrapper = mountPublish()

      for (const label of ['Edit live version', 'Schedule']) {
        expect(toggleNamed(wrapper, label).props('disabled')).toBe(false)
      }
    })
  })

  describe('who is in the other version (#855)', () => {
    function note(wrapper: ReturnType<typeof mountPublish>) {
      return wrapper.find('[data-testid="other-version-note"]')
    }

    function describedText(wrapper: ReturnType<typeof mountPublish>) {
      const ids = switchNamed(wrapper, 'Edit live version')!.attributes('aria-describedby')?.split(' ') ?? []
      return ids.map(id => document.getElementById(id)?.textContent ?? '').join(' ')
    }

    test('names who is editing the draft beside Edit live version, while you have the live version', () => {
      alternate.value = '/component/draft-of-live'
      resourceData.value = { '@id': iri.value, '_metadata': { publishable: { published: true } } }
      otherVersion.peers = [{ ...SAM, state: 'editing', version: 'draft' }]
      const wrapper = mountPublish(document.body)

      expect(note(wrapper).text()).toBe('Sam is editing the draft')
      expect(askedAbout).toContain(iri.value)
    })

    test('names who has the live version open while you edit the draft', () => {
      alternate.value = '/component/live'
      draft()
      otherVersion.peers = [{ ...SAM, state: 'selected', version: 'published' }]
      const wrapper = mountPublish()

      expect(note(wrapper).text()).toBe('Sam has the live version open')
    })

    test('says you\'re editing the draft in another window, in the colour presence gives that window', () => {
      alternate.value = '/component/draft-of-live'
      resourceData.value = { '@id': iri.value, '_metadata': { publishable: { published: true } } }
      otherVersion.peers = [{ user: { id: '/users/me', name: 'Me' }, isSelf: true, clientId: 'c2', state: 'editing', version: 'draft', colour: '#a8a29e' }]
      const wrapper = mountPublish()

      expect(note(wrapper).text()).toBe('You\'re editing the draft in another window')
      expect((note(wrapper).get('[data-testid="other-version-dot"]').element as HTMLElement).style.backgroundColor).toBe('#a8a29e')
    })

    test('puts the note in the switch\'s accessible description, not in a live region', () => {
      alternate.value = '/component/live'
      draft()
      otherVersion.peers = [{ ...SAM, state: 'editing', version: 'published' }]
      const wrapper = mountPublish(document.body)

      expect(describedText(wrapper)).toContain('Sam is editing the live version')
      expect(note(wrapper).attributes('aria-hidden')).toBe('true')
      expect(wrapper.find('[aria-live]').exists()).toBe(false)
    })

    test('a truncated note keeps its full text on hover', () => {
      alternate.value = '/component/live'
      draft()
      otherVersion.peers = [{ ...SAM, state: 'editing', version: 'published' }]
      const wrapper = mountPublish()

      expect(note(wrapper).attributes('title')).toBe('Sam is editing the live version')
      expect(note(wrapper).classes()).toContain('cwa:truncate')
    })

    test('removes the note when the peer leaves the other version', async () => {
      alternate.value = '/component/live'
      draft()
      otherVersion.peers = [{ ...SAM, state: 'editing', version: 'published' }]
      const wrapper = mountPublish(document.body)
      expect(note(wrapper).exists()).toBe(true)

      otherVersion.peers = []
      await wrapper.vm.$nextTick()

      expect(note(wrapper).exists()).toBe(false)
      expect(describedText(wrapper)).not.toContain('Sam')
    })

    test('shows no note when the component has no other version', () => {
      resourceData.value = { '@id': iri.value, '_metadata': { publishable: { published: true } } }
      otherVersion.peers = [{ ...SAM, state: 'editing', version: 'draft' }]
      const wrapper = mountPublish()

      expect(note(wrapper).exists()).toBe(false)
    })

    test('has no axe violations with the note shown', async () => {
      alternate.value = '/component/live'
      draft()
      otherVersion.peers = [{ ...SAM, state: 'editing', version: 'published' }]
      const wrapper = mountPublish(document.body)

      expect(await axe(wrapper.element as HTMLElement)).toHaveNoViolations()
    })
  })
})
