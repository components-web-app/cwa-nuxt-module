// @vitest-environment nuxt
import { describe, expect, test, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import UsersListPage from './users.vue'
import ListRow from '#cwa/templates/components/core/admin/ListRow.vue'

vi.mock('vue-router', async () => ({ ...await vi.importActual<typeof import('vue-router')>('vue-router'), useRoute: () => ({ query: {} }) }))
vi.mock('#cwa-layer/_composables/useListPage', () => ({
  useListPage: () => ({ goToAdd: vi.fn(), triggerReload: vi.fn(), computedItemLink: vi.fn(() => '/_cwa/users/x') }),
}))

describe('/_cwa/users', () => {
  test('opens a user in the kit dialog without the old overlay around it', () => {
    const wrapper = mount(UsersListPage, { shallow: true, global: { stubs: { CwaAdminList: false } } })

    expect(wrapper.findComponent({ name: 'ResourceModalOverlay' }).props('overlay')).toBe(false)
  })

  test('a user row offers Edit only, as a user has no page to view', () => {
    const item = { '@id': '/users/1', 'username': 'admin', 'roles': [], 'enabled': true }
    const wrapper = mount(UsersListPage, {
      shallow: true,
      global: {
        stubs: {
          CwaAdminList: false,
          ListContent: {
            name: 'ListContent',
            props: ['fetchUrl', 'searchFields', 'columns'],
            setup: () => ({ item }),
            template: '<div><slot name="item" :data="item" /></div>',
          },
        },
      },
    })

    expect(wrapper.findComponent(ListRow).props()).toMatchObject({ actions: true, to: '/_cwa/users/x', view: undefined })
    expect(wrapper.findComponent({ name: 'ListContent' }).props()).toMatchObject({ fetchUrl: '/users', searchFields: ['emailAddress', 'username'] })
    expect(wrapper.findComponent({ name: 'ListContent' }).props('columns').at(-1)).toMatchObject({ label: 'Actions', labelHidden: true })
  })

  test.each([
    [{ enabled: true, emailAddressVerified: true }, 'Active'],
    [{ enabled: true, emailAddressVerified: false }, 'Email not verified'],
    [{ enabled: false, emailAddressVerified: false }, 'Disabled'],
  ])('a user who is %j has the status %s, so the column is never blank', (state, text) => {
    const item = { '@id': '/users/1', 'username': 'someone', 'roles': [], ...state }
    const wrapper = mount(UsersListPage, {
      shallow: true,
      global: {
        stubs: {
          CwaAdminList: false,
          ListContent: { name: 'ListContent', setup: () => ({ item }), template: '<div><slot name="item" :data="item" /></div>' },
          ListRow: { name: 'ListRow', template: '<div><slot /></div>' },
          ListCell: { name: 'ListCell', template: '<span class="cell"><slot /></span>' },
          Badge: { template: '<b><slot /></b>' },
          CwaUiBadge: { template: '<b><slot /></b>' },
        },
      },
    })

    expect(wrapper.findAll('.cell')[1]!.text()).toBe(text)
  })

  test.each([
    [['ROLE_USER'], 'User'],
    [['ROLE_CMS_ADMIN', 'ROLE_USER'], 'Content admin'],
    [['ROLE_USER_ADMIN', 'ROLE_USER'], 'User admin'],
    [['ROLE_ADMIN', 'ROLE_CMS_ADMIN', 'ROLE_USER'], 'Admin'],
    [['ROLE_SUPER_ADMIN', 'ROLE_ADMIN', 'ROLE_USER_ADMIN', 'ROLE_CMS_ADMIN', 'ROLE_USER'], 'Super admin'],
  ])('a user reaching %j is listed as %s, the level the dialog shows (bundle #611)', (roles, label) => {
    const item = { '@id': '/users/1', 'username': 'someone', roles, 'enabled': true }
    const wrapper = mount(UsersListPage, {
      shallow: true,
      global: {
        stubs: {
          CwaAdminList: false,
          ListContent: { name: 'ListContent', props: ['fetchUrl', 'searchFields', 'columns'], setup: () => ({ item }), template: '<div><slot name="item" :data="item" /></div>' },
          ListRow: { name: 'ListRow', template: '<div><slot /></div>' },
          ListCell: { name: 'ListCell', template: '<span class="cell"><slot /></span>' },
        },
      },
    })

    expect(wrapper.findAll('.cell').map(cell => cell.text())).toContain(label)
  })

  test('users filter by status and role, with every level the user dialog offers', () => {
    const wrapper = mount(UsersListPage, { shallow: true, global: { stubs: { CwaAdminList: false } } })
    const choices = wrapper.findComponent({ name: 'ListContent' }).props('choices')

    expect(wrapper.findComponent({ name: 'ListFilter' }).props('choices')).toEqual(choices)
    expect(choices.map((choice: { key: string }) => choice.key)).toEqual(['accountStatus', 'roleLevel'])
    expect(choices[0].options.map((option: { value: string }) => option.value)).toEqual(['active', 'unverified', 'disabled'])
    expect(choices[1].options.map((option: { value: string }) => option.value)).toEqual(['user', 'editor', 'editor-users', 'content', 'users', 'content-users', 'admin', 'admin-users', 'super'])
  })
})
