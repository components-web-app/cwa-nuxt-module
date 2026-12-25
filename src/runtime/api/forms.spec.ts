import { computed } from 'vue'
import { describe, expect, test, vi, beforeEach } from 'vitest'
import Forms from './forms'

let formsByIdStoreState = {
  current: {
    byId: {},
  },
}

function createForms(opts: { fetchFn?: ReturnType<typeof vi.fn> } = {}) {
  const mockSaveResource = vi.fn()
  const mockStore: any = {
    get current() { return formsByIdStoreState.current },
    saveResource: mockSaveResource,
  }
  const mockResourcesStore = {
    useStore() {
      return mockStore
    },
  }
  const fetchFn = opts.fetchFn ?? vi.fn()
  const mockCwaFetch: any = { fetch: fetchFn }
  // @ts-expect-error
  const forms = new Forms(mockResourcesStore, mockCwaFetch)

  return { forms, resourcesStore: mockStore, mockCwaFetch, fetchFn }
}

describe('Forms', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    formsByIdStoreState = { current: { byId: {} } }
  })

  describe('submitAttempted', () => {
    test('isSubmitAttempted returns false by default', () => {
      const { forms } = createForms()
      expect(forms.isSubmitAttempted('/_/contact/1')).toBe(false)
    })

    test('isSubmitAttempted returns true after setSubmitAttempted(iri, true)', () => {
      const { forms } = createForms()
      forms.setSubmitAttempted('/_/contact/1', true)
      expect(forms.isSubmitAttempted('/_/contact/1')).toBe(true)
    })

    test('isSubmitAttempted returns false after setSubmitAttempted(iri, false)', () => {
      const { forms } = createForms()
      forms.setSubmitAttempted('/_/contact/1', true)
      forms.setSubmitAttempted('/_/contact/1', false)
      expect(forms.isSubmitAttempted('/_/contact/1')).toBe(false)
    })

    test('isSubmitAttempted is reactive inside computed', () => {
      const { forms } = createForms()
      const isAttempted = computed(() => forms.isSubmitAttempted('/_/contact/1'))
      expect(isAttempted.value).toBe(false)
      forms.setSubmitAttempted('/_/contact/1', true)
      expect(isAttempted.value).toBe(true)
    })
  })

  describe('fieldValues', () => {
    test('getFieldValues returns empty object for unknown iri', () => {
      const { forms } = createForms()
      expect(forms.getFieldValues('/_/contact/1')).toEqual({})
    })

    test('setFieldValue stores a value keyed by fullName', () => {
      const { forms } = createForms()
      forms.setFieldValue('/_/contact/1', 'contact_form[name]', 'Alice')
      expect(forms.getFieldValues('/_/contact/1')).toEqual({ 'contact_form[name]': 'Alice' })
    })

    test('clearFieldValue removes a stored value', () => {
      const { forms } = createForms()
      forms.setFieldValue('/_/contact/1', 'contact_form[name]', 'Alice')
      forms.clearFieldValue('/_/contact/1', 'contact_form[name]')
      expect(forms.getFieldValues('/_/contact/1')).toEqual({})
    })

    test('getFieldValues is reactive inside computed', () => {
      const { forms } = createForms()
      const values = computed(() => forms.getFieldValues('/_/contact/1'))
      expect(values.value).toEqual({})
      forms.setFieldValue('/_/contact/1', 'contact_form[name]', 'Alice')
      expect(values.value).toEqual({ 'contact_form[name]': 'Alice' })
    })

    test('stores values for multiple iris independently', () => {
      const { forms } = createForms()
      forms.setFieldValue('/_/contact/1', 'contact_form[name]', 'Alice')
      forms.setFieldValue('/_/contact/2', 'contact_form[name]', 'Bob')
      expect(forms.getFieldValues('/_/contact/1')).toEqual({ 'contact_form[name]': 'Alice' })
      expect(forms.getFieldValues('/_/contact/2')).toEqual({ 'contact_form[name]': 'Bob' })
    })
  })

  describe('validateField', () => {
    test('PATCHes the endpoint with the body converted to nested object', async () => {
      const fetchFn = vi.fn().mockResolvedValue({ '@id': '/_/contact/1' })
      const { forms } = createForms({ fetchFn })
      await forms.validateField('/_/contact/1', { 'contact_form[name]': 'Alice' })
      expect(fetchFn).toHaveBeenCalledWith('/_/contact/1', expect.objectContaining({
        method: 'PATCH',
        body: { contact_form: { name: 'Alice' } },
      }))
    })

    test('merges multiple bracket-notation keys under the same root', async () => {
      const fetchFn = vi.fn().mockResolvedValue({ '@id': '/_/contact/1' })
      const { forms } = createForms({ fetchFn })
      await forms.validateField('/_/contact/1', {
        'contact_form[name]': 'Alice',
        'contact_form[email]': 'a@b.com',
      })
      expect(fetchFn).toHaveBeenCalledWith('/_/contact/1', expect.objectContaining({
        body: { contact_form: { name: 'Alice', email: 'a@b.com' } },
      }))
    })

    test('handles deeply nested bracket notation', async () => {
      const fetchFn = vi.fn().mockResolvedValue({ '@id': '/_/contact/1' })
      const { forms } = createForms({ fetchFn })
      await forms.validateField('/_/contact/1', { 'example_form[plainPassword][first]': 'abc' })
      expect(fetchFn).toHaveBeenCalledWith('/_/contact/1', expect.objectContaining({
        body: { example_form: { plainPassword: { first: 'abc' } } },
      }))
    })

    test('does not save Error-type 422 responses to the store', async () => {
      const errorData = { '@id': '/_api/errors/422', '@type': 'Error', 'title': 'An error occurred' }
      const fetchFn = vi.fn().mockRejectedValue({ data: errorData })
      const { forms, resourcesStore } = createForms({ fetchFn })
      await forms.validateField('/_/contact/1', { 'contact_form[name]': 'Alice' })
      expect(resourcesStore.saveResource).not.toHaveBeenCalled()
    })

    test('saves successful response to store', async () => {
      const resource = { '@id': '/_/contact/1', 'formView': {} }
      const fetchFn = vi.fn().mockResolvedValue(resource)
      const { forms, resourcesStore } = createForms({ fetchFn })
      await forms.validateField('/_/contact/1', {})
      expect(resourcesStore.saveResource).toHaveBeenCalledWith({ resource })
    })

    test('saves error response data to store on fetch failure', async () => {
      const errorData = { '@id': '/_/contact/1', 'formView': { vars: { errors: ['Invalid'] } } }
      const fetchFn = vi.fn().mockRejectedValue({ data: errorData })
      const { forms, resourcesStore } = createForms({ fetchFn })
      await forms.validateField('/_/contact/1', {})
      expect(resourcesStore.saveResource).toHaveBeenCalledWith({ resource: errorData })
    })

    test('swallows errors that have no response data', async () => {
      const fetchFn = vi.fn().mockRejectedValue(new Error('Network error'))
      const { forms, resourcesStore } = createForms({ fetchFn })
      await expect(forms.validateField('/_/contact/1', {})).resolves.toBeUndefined()
      expect(resourcesStore.saveResource).not.toHaveBeenCalled()
    })
  })

  describe('submitForm', () => {
    test('sends the correct method and converts body to nested object', async () => {
      const fetchFn = vi.fn().mockResolvedValue({ '@id': '/_/contact_requests/1' })
      const { forms } = createForms({ fetchFn })
      await forms.submitForm('/_/contact_requests', {
        'contact_form[name]': 'Alice',
        'contact_form[email]': 'a@b.com',
      }, 'POST')
      expect(fetchFn).toHaveBeenCalledWith('/_/contact_requests', expect.objectContaining({
        method: 'POST',
        body: { contact_form: { name: 'Alice', email: 'a@b.com' } },
      }))
    })

    test('uses merge-patch content-type for PATCH method', async () => {
      const fetchFn = vi.fn().mockResolvedValue({ '@id': '/_/contact_requests/1' })
      const { forms } = createForms({ fetchFn })
      await forms.submitForm('/_/contact_requests/1', {}, 'PATCH')
      expect(fetchFn).toHaveBeenCalledWith('/_/contact_requests/1', expect.objectContaining({
        headers: expect.objectContaining({ 'content-type': 'application/merge-patch+json' }),
      }))
    })

    test('returns { success: true } and saves resource on success', async () => {
      const resource = { '@id': '/_/contact_requests/1' }
      const fetchFn = vi.fn().mockResolvedValue(resource)
      const { forms, resourcesStore } = createForms({ fetchFn })
      const result = await forms.submitForm('/_/contact_requests', {}, 'POST')
      expect(result).toEqual({ success: true })
      expect(resourcesStore.saveResource).toHaveBeenCalledWith({ resource })
    })

    test('returns { success: false, formErrors } and saves error response on 422', async () => {
      const errorData = { '@id': '/_/contact_requests', 'formView': { vars: { errors: ['Fix this'] } } }
      const fetchFn = vi.fn().mockRejectedValue({ data: errorData })
      const { forms, resourcesStore } = createForms({ fetchFn })
      const result = await forms.submitForm('/_/contact_requests', {}, 'POST')
      expect(result).toEqual({ success: false, formErrors: ['Fix this'] })
      expect(resourcesStore.saveResource).toHaveBeenCalledWith({ resource: errorData })
    })

    test('returns empty formErrors when 422 has no root errors', async () => {
      const errorData = { '@id': '/_/contact_requests', 'formView': {} }
      const fetchFn = vi.fn().mockRejectedValue({ data: errorData })
      const { forms } = createForms({ fetchFn })
      const result = await forms.submitForm('/_/contact_requests', {}, 'POST')
      expect(result).toEqual({ success: false, formErrors: [] })
    })

    test('returns the status the API refused the submit with', async () => {
      const errorData = { '@id': '/_/contact_requests', 'formView': {} }
      const { forms } = createForms({ fetchFn: vi.fn().mockRejectedValue({ data: errorData, statusCode: 422 }) })
      expect(await forms.submitForm('/_/contact_requests', {}, 'POST')).toEqual({ success: false, formErrors: [], status: 422 })
      const offline = createForms({ fetchFn: vi.fn().mockRejectedValue({ statusCode: 503 }) })
      expect(await offline.forms.submitForm('/_/contact_requests', {}, 'POST')).toEqual({ success: false, status: 503 })
    })

    test('returns { success: false } on non-API error', async () => {
      const fetchFn = vi.fn().mockRejectedValue(new Error('Network error'))
      const { forms, resourcesStore } = createForms({ fetchFn })
      const result = await forms.submitForm('/_/contact_requests', {}, 'POST')
      expect(result).toEqual({ success: false })
      expect(resourcesStore.saveResource).not.toHaveBeenCalled()
    })

    describe('success response normalisation (#312)', () => {
      const formIri = '/_/forms/contact'
      const action = '/_/forms/contact/submit'

      function storedForm(vars: Record<string, any>) {
        return {
          '@id': formIri,
          '@type': 'Form',
          'formView': { vars: { full_name: 'contact_form', ...vars }, children: [] },
        }
      }

      function createFormsWithWritableStore(fetchFn: ReturnType<typeof vi.fn>) {
        const created = createForms({ fetchFn })
        created.resourcesStore.saveResource.mockImplementation(({ resource }: { resource: any }) => {
          (formsByIdStoreState.current.byId as any)[resource['@id']] = { data: resource }
        })
        return created
      }

      test('a successful submit whose response has an empty formView action keeps the stored action and method, so a second submit reaches the right URL', async () => {
        formsByIdStoreState.current.byId = {
          [formIri]: { data: storedForm({ action, method: 'POST' }) },
        }
        const fetchFn = vi.fn().mockResolvedValue({
          ...storedForm({ action: '', method: '' }),
          '@id': action,
        })
        const { forms, resourcesStore } = createFormsWithWritableStore(fetchFn)

        const first = await forms.submitForm(action, {}, 'POST')
        expect(first).toEqual({ success: true })

        const saved = resourcesStore.saveResource.mock.calls[0][0].resource
        expect(saved.formView.vars.action).toBe(action)
        expect(saved.formView.vars.method).toBe('POST')

        const rootVars = forms.getForm(formIri).value?.contact_form?.vars
        expect(rootVars?.action).toBe(action)
        expect(rootVars?.method).toBe('POST')

        await forms.submitForm(rootVars!.action!, {}, rootVars!.method as 'POST')
        expect(fetchFn).toHaveBeenCalledTimes(2)
        expect(fetchFn.mock.calls[1][0]).toBe(action)
        expect(fetchFn.mock.calls[1][1]).toEqual(expect.objectContaining({ method: 'POST' }))
      })

      test('a successful submit whose response @id ends in /submit updates the form resource, not a separate entry', async () => {
        formsByIdStoreState.current.byId = {
          [formIri]: { data: storedForm({ action, method: 'POST', valid: null }) },
        }
        const fetchFn = vi.fn().mockResolvedValue({
          ...storedForm({ action, method: 'POST', valid: true }),
          '@id': action,
        })
        const { forms, resourcesStore } = createFormsWithWritableStore(fetchFn)

        await forms.submitForm(action, {}, 'POST')

        expect(resourcesStore.saveResource).toHaveBeenCalledTimes(1)
        expect(resourcesStore.saveResource.mock.calls[0][0].resource['@id']).toBe(formIri)
        expect(Object.keys(formsByIdStoreState.current.byId)).toEqual([formIri])
        expect((formsByIdStoreState.current.byId as any)[formIri].data.formView.vars.valid).toBe(true)
      })

      test('the error path still normalises the response @id and carries the stored action over', async () => {
        formsByIdStoreState.current.byId = {
          [formIri]: { data: storedForm({ action, method: 'POST' }) },
        }
        const fetchFn = vi.fn().mockRejectedValue({
          data: { ...storedForm({ action: '', errors: ['Fix this'] }), '@id': action },
        })
        const { forms, resourcesStore } = createFormsWithWritableStore(fetchFn)

        const result = await forms.submitForm(action, {}, 'POST')

        expect(result).toEqual({ success: false, formErrors: ['Fix this'] })
        const saved = resourcesStore.saveResource.mock.calls[0][0].resource
        expect(saved['@id']).toBe(formIri)
        expect(saved.formView.vars.action).toBe(action)
        expect(saved.formView.vars.method).toBe('POST')
      })
    })
  })

  describe('get form', () => {
    test('preserves prototype when present on a collection field', () => {
      const iri = 'mockIri'
      formsByIdStoreState = {
        current: {
          byId: {
            [iri]: {
              data: {
                '@type': 'Form',
                'formView': {
                  vars: { full_name: 'example_form' },
                  children: [
                    {
                      vars: { full_name: 'example_form[children]', allow_add: true },
                      children: [],
                      prototype: {
                        vars: { full_name: 'example_form[children][__name__]' },
                        children: [
                          { vars: { full_name: 'example_form[children][__name__][name]' }, children: [] },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          },
        },
      }
      const { forms } = createForms()
      const form = forms.getForm(iri).value
      expect(form?.['example_form[children]']?.prototype).toBeDefined()
      expect(form?.['example_form[children]']?.prototype?.vars?.full_name).toBe('example_form[children][__name__]')
      expect(form?.['example_form[children]']?.prototype?.children?.[0]?.vars?.full_name).toBe('example_form[children][__name__][name]')
    })

    test('omits prototype when not present on a field', () => {
      const iri = 'mockIri'
      formsByIdStoreState = {
        current: {
          byId: {
            [iri]: {
              data: {
                '@type': 'Form',
                'formView': {
                  vars: { full_name: 'example_form' },
                  children: [{ vars: { full_name: 'example_form[text]' }, children: [] }],
                },
              },
            },
          },
        },
      }
      const { forms } = createForms()
      expect(forms.getForm(iri).value?.['example_form[text]']?.prototype).toBeUndefined()
    })

    test('should return nothing IF requested resource does not exist', () => {
      const iri = 'i do not exist'
      const { forms } = createForms()

      expect(forms.getForm(iri).value).toBeUndefined()
    })

    test('should return nothing IF requested resource is NOT of type Form', () => {
      const iri = 'mockIri'

      formsByIdStoreState = {
        current: {
          byId: {
            [iri]: {
              data: {
                '@type': 'Component',
              },
            },
          },
        },
      }

      const { forms } = createForms()

      expect(forms.getForm(iri).value).toBeUndefined()
    })

    test('should return formatted form data IF requested resource is found AND is of type form', () => {
      const iri = 'mockIri'

      formsByIdStoreState = {
        current: {
          byId: {
            [iri]: {
              data: {
                '@type': 'Form',
                'formView': {
                  vars: {
                    full_name: 'form full name',
                    depth: 0,
                  },
                  children: [
                    {
                      vars: {
                        full_name: 'child full name',
                        depth: 1,
                      },
                      children: [{
                        vars: {
                          full_name: 'grandchild full name',
                          depth: 2,
                        },
                      }],
                    },
                    {
                      vars: {
                        full_name: 'second child full name',
                        depth: 1,
                      },
                      children: [],
                    },
                  ],
                },
              },
            },
          },
        },
      }

      const { forms } = createForms()

      expect(forms.getForm(iri).value).toEqual({
        'form full name': {
          vars: {
            full_name: 'form full name',
            depth: 0,
          },
        },
        'child full name': {
          vars: {
            full_name: 'child full name',
            depth: 1,
          },
        },
        'grandchild full name': {
          vars: {
            full_name: 'grandchild full name',
            depth: 2,
          },
        },
        'second child full name': {
          vars: {
            full_name: 'second child full name',
            depth: 1,
          },
        },
      })
    })
  })

  describe('form view error codes (#616)', () => {
    const BREACHED = 'd9bcdbfe-a9d6-4bfa-a8ff-da5fd93e0f6d'
    const TOO_SHORT = '9ff3fdc4-b214-49db-8718-39c315e33d45'
    const leaked = 'This password has been leaked in a data breach, it must not be used. Please use another password.'
    const ours = 'This password has appeared in a data breach. Choose a different one.'

    function storeForm(first: Record<string, any>, root: Record<string, any> = {}) {
      formsByIdStoreState = {
        current: {
          byId: {
            '/forms/reset': {
              data: {
                '@type': 'Form',
                'formView': {
                  vars: { full_name: 'password_update', ...root },
                  children: [{ vars: { full_name: 'password_update[plainPassword]' }, children: [
                    { vars: { full_name: 'password_update[plainPassword][first]', ...first }, children: [] },
                  ] }],
                },
              },
            },
          },
        },
      }
    }

    test('each error is worded by its code, in the same order, so a breached password reads as the module words it on every Symfony form', () => {
      storeForm({ errors: ['Use at least 12 characters.', leaked, 'Something else.'], errorCodes: [TOO_SHORT, BREACHED, null] })
      const { forms } = createForms()

      expect(forms.getForm('/forms/reset').value!['password_update[plainPassword][first]']!.vars.errors).toEqual(['Use at least 12 characters.', ours, 'Something else.'])
      expect(forms.getFormViewErrors('/forms/reset', 'password_update[plainPassword][first]').value).toEqual(['Use at least 12 characters.', ours, 'Something else.'])
    })

    test('without errorCodes, or with too few, the messages are kept as the API sends them', () => {
      storeForm({ errors: [leaked] })
      expect(createForms().forms.getFormViewErrors('/forms/reset', 'password_update[plainPassword][first]').value).toEqual([leaked])

      storeForm({ errors: ['First.', leaked], errorCodes: [null] })
      expect(createForms().forms.getFormViewErrors('/forms/reset', 'password_update[plainPassword][first]').value).toEqual(['First.', leaked])
    })

    test('the stored form view is never changed', () => {
      storeForm({ errors: [leaked], errorCodes: [BREACHED] })
      const { forms } = createForms()
      expect(forms.getForm('/forms/reset').value).toBeDefined()

      const stored = (formsByIdStoreState.current.byId as any)['/forms/reset'].data.formView.children[0].children[0].vars
      expect(stored.errors).toEqual([leaked])
    })

    test('a failed submit returns the root form\'s errors worded by their codes', async () => {
      const errorData = { '@id': '/_/contact_requests', 'formView': { vars: { errors: [leaked, 'Fix this'], errorCodes: [BREACHED, null] } } }
      const { forms } = createForms({ fetchFn: vi.fn().mockRejectedValue({ data: errorData }) })

      expect(await forms.submitForm('/_/contact_requests', {}, 'POST')).toEqual({ success: false, formErrors: [ours, 'Fix this'] })
    })
  })

  describe('local form view entries', () => {
    const iri = 'mockIri'

    function withBaseForm() {
      formsByIdStoreState = {
        current: {
          byId: {
            [iri]: {
              data: {
                '@type': 'Form',
                'formView': { vars: { full_name: 'example_form' }, children: [] },
              },
            },
          },
        },
      }
    }

    test('registerLocalEntry adds flattened entry to getForm()', () => {
      withBaseForm()
      const { forms } = createForms()
      forms.registerLocalEntry(iri, {
        vars: { full_name: 'example_form[children][0]' } as any,
        children: [{ vars: { full_name: 'example_form[children][0][name]', label: 'Child object text label' } as any, children: [] }],
      })
      expect(forms.getForm(iri).value?.['example_form[children][0][name]']?.vars?.label).toBe('Child object text label')
    })

    test('registerLocalEntry returns the flat keys that were registered', () => {
      withBaseForm()
      const { forms } = createForms()
      const keys = forms.registerLocalEntry(iri, {
        vars: { full_name: 'example_form[children][0]' } as any,
        children: [{ vars: { full_name: 'example_form[children][0][name]' } as any, children: [] }],
      })
      expect(keys).toEqual(expect.arrayContaining(['example_form[children][0]', 'example_form[children][0][name]']))
    })

    test('API store data wins over local entries for the same key', () => {
      formsByIdStoreState = {
        current: {
          byId: {
            [iri]: {
              data: {
                '@type': 'Form',
                'formView': {
                  vars: { full_name: 'example_form' },
                  children: [{ vars: { full_name: 'example_form[children][0][name]', label: 'API Label' } as any, children: [] }],
                },
              },
            },
          },
        },
      }
      const { forms } = createForms()
      forms.registerLocalEntry(iri, { vars: { full_name: 'example_form[children][0][name]', label: 'Local Label' } as any, children: [] })
      expect(forms.getForm(iri).value?.['example_form[children][0][name]']?.vars?.label).toBe('API Label')
    })

    test('unregisterLocalEntries removes keys from getForm()', () => {
      withBaseForm()
      const { forms } = createForms()
      const keys = forms.registerLocalEntry(iri, {
        vars: { full_name: 'example_form[children][0]' } as any,
        children: [{ vars: { full_name: 'example_form[children][0][name]' } as any, children: [] }],
      })
      forms.unregisterLocalEntries(iri, keys)
      expect(forms.getForm(iri).value?.['example_form[children][0][name]']).toBeUndefined()
    })

    test('registerLocalEntry is reactive — getForm() computed updates after call', () => {
      withBaseForm()
      const { forms } = createForms()
      const formView = forms.getForm(iri)
      expect(formView.value?.['example_form[children][0][name]']).toBeUndefined()
      forms.registerLocalEntry(iri, {
        vars: { full_name: 'example_form[children][0]' } as any,
        children: [{ vars: { full_name: 'example_form[children][0][name]' } as any, children: [] }],
      })
      expect(formView.value?.['example_form[children][0][name]']).toBeDefined()
    })
  })

  describe('get form view errors', () => {
    test('should return errors BASED on form data AND field', () => {
      const iri = 'mockIri'
      const mockErrors = ['oops', ':(']

      formsByIdStoreState = {
        current: {
          byId: {
            [iri]: {
              data: {
                '@type': 'Form',
                'formView': {
                  vars: {
                    full_name: 'test_form',
                    errors: mockErrors,
                  },
                },
              },
            },
          },
        },
      }

      const { forms } = createForms()

      expect(forms.getFormViewErrors(iri, 'test_form').value).toEqual(mockErrors)
    })

    test('should return nothing IF no there are no errors present', () => {
      const iri = 'mockIri'

      formsByIdStoreState = {
        current: {
          byId: {
            [iri]: {
              data: {
                '@type': 'Form',
                'formView': {
                  vars: {
                    full_name: 'test_form',
                  },
                },
              },
            },
          },
        },
      }

      const { forms } = createForms()

      expect(forms.getFormViewErrors(iri, 'test_form').value).toBeUndefined()
    })
  })
})
