// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { axe } from '../../../../../../test/utils/axe'
import type { CwaFieldState } from '#cwa/storage/stores/resources/state'
import type { CwaUploadField } from '../../ui/FileUpload.vue'
import ImageSlots from './ImageSlots.vue'

enableAutoUnmount(afterEach)

function fakeUpload(name = 'workshop-bench.jpg', status: CwaFieldState['status'] = 'idle'): CwaUploadField {
  return {
    file: computed(() => ({ name, size: '240 KB', url: `/files/${name}`, mimeType: 'image/jpeg' })),
    state: computed(() => ({ status, waiting: false, slow: false, error: status === 'error' ? { kind: 'server' as const, message: 'The upload failed.' } : undefined })),
    updating: ref(false),
    handleInputChangeFile: vi.fn(async () => {}),
    handleInputDeleteFile: vi.fn(async () => {}),
    retry: vi.fn(async () => {}),
    reset: vi.fn(async () => {}),
  }
}

describe('ImageSlots (#461)', () => {
  test('one labelled image field per slot, in a group named by its label', () => {
    const wrapper = mount(ImageSlots, {
      props: { label: 'Gallery', slots: [{ label: 'Left', upload: fakeUpload('left.jpg') }, { label: 'Right', upload: fakeUpload('right.jpg') }] },
      attachTo: document.body,
    })

    const group = wrapper.get('[data-testid="image-slots"]')
    expect(group.attributes('role')).toBe('group')
    expect(group.attributes('aria-label')).toBe('Gallery')
    const uploads = wrapper.findAll('[data-testid="file-upload"]')
    expect(uploads.map(upload => upload.text())).toEqual([expect.stringContaining('left.jpg'), expect.stringContaining('right.jpg')])
    expect(wrapper.findAll('[data-testid="image-slots-divider"]')).toHaveLength(1)
  })

  test('has no axe violations', async () => {
    mount(ImageSlots, { props: { label: 'Gallery', slots: [{ label: 'Left', upload: fakeUpload() }, { label: 'Right', upload: fakeUpload() }] }, attachTo: document.body })

    expect(await axe(document.body)).toHaveNoViolations()
  })
})
