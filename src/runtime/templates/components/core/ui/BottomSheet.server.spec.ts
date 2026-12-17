// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import BottomSheet from './BottomSheet.vue'

describe('BottomSheet on the server (#461)', () => {
  test('a closed sheet, which its consumers keep mounted, renders nothing and never reads the window', async () => {
    const html = await renderToString(h(BottomSheet, { open: false, label: 'More' }, { default: () => 'Dark' }))

    expect(html).not.toContain('Dark')
  })
})
