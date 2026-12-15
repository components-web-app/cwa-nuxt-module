// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createApp, defineComponent, h, useId } from 'vue'
import { createConfirmDialog } from '#cwa/admin/saving/confirm-dialog'
import { mountToaster } from '#cwa/admin/saving/toaster'
import Confirm from '#cwa/templates/components/core/ui/Confirm.vue'

const AppPage = defineComponent({
  setup() {
    const fieldId = useId()
    return () => h('div', [
      h('label', { for: fieldId }, 'Search the site'),
      h('input', { id: fieldId, type: 'search' }),
    ])
  },
})

function duplicateIds() {
  const ids = Array.from(document.querySelectorAll('[id]'), element => element.id)
  return ids.filter((id, index) => ids.indexOf(id) !== index)
}

function nameOf(input: HTMLInputElement) {
  const labels = Array.from(document.querySelectorAll<HTMLLabelElement>('label[for]'))
    .filter(label => document.getElementById(label.htmlFor) === input)
  return labels.map(label => label.textContent?.trim()).join(' ')
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('ids across the roots the module mounts (#662)', () => {
  test('a typed confirm shown beside the toaster and the app keeps its input named and every id unique', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const app = createApp(AppPage)
    app.mount(container)

    const toaster = mountToaster(app)
    for (const id of ['a', 'b', 'c', 'd']) {
      toaster.show({ id, tone: 'error', title: `Failed ${id}` })
    }

    const dialog = await createConfirmDialog(app, Confirm)
    dialog.reveal({
      title: 'Delete “Shaker kitchens”?',
      go: 'Delete page',
      typed: { noun: 'page name', value: 'Shaker kitchens' },
    })

    const input = await vi.waitFor(() => {
      const found = document.querySelector<HTMLInputElement>('[data-testid="confirm-typed"]')
      expect(found).not.toBeNull()
      expect(document.querySelector('[data-testid="toaster"] [id]')).not.toBeNull()
      return found!
    })

    expect(nameOf(input)).toBe('Type the page name, “Shaker kitchens”, to confirm')
    expect(duplicateIds()).toEqual([])
    app.unmount()
  })
})
