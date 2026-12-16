// @vitest-environment happy-dom
import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest'
import { computed, nextTick, reactive, ref } from 'vue'
import { useCwaFormInput } from '#cwa/composables/public/cwa-form-input'

const mockGetForm = vi.hoisted(() => vi.fn())
const mockValidateField = vi.hoisted(() => vi.fn())
const mockIsSubmitAttempted = vi.hoisted(() => vi.fn().mockReturnValue(false))
const mockSetFieldValue = vi.hoisted(() => vi.fn())
const mockClearFieldValue = vi.hoisted(() => vi.fn())
const mockGetFieldValues = vi.hoisted(() => vi.fn().mockReturnValue({}))

vi.mock('#cwa/composables/public/cwa', () => ({
  useCwa: () => ({
    forms: {
      getForm: mockGetForm,
      validateField: mockValidateField,
      isSubmitAttempted: mockIsSubmitAttempted,
      setFieldValue: mockSetFieldValue,
      clearFieldValue: mockClearFieldValue,
      getFieldValues: mockGetFieldValues,
    },
  }),
}))

function makeFormData(overrides: Record<string, any> = {}, rootMethod = 'PATCH') {
  return reactive({
    'contact_form': {
      vars: {
        full_name: 'contact_form',
        action: '/_/contact_requests',
        method: rootMethod,
      } as Record<string, any>,
    },
    'contact_form[name]': {
      vars: {
        full_name: 'contact_form[name]',
        value: 'Alice',
        errors: [] as string[],
        valid: null as boolean | null,
        submitted: false as boolean | undefined,
        label: 'Name',
        required: true,
        action: '/_/contact_requests',
        block_prefixes: ['text', 'form'] as string[],
        ...overrides,
      },
    },
  })
}

describe('useCwaFormInput', () => {
  const iri = ref<string | undefined>('/_/form_components/123')

  beforeEach(() => {
    iri.value = '/_/form_components/123'
    vi.clearAllMocks()
    mockIsSubmitAttempted.mockReturnValue(false)
  })

  afterEach(() => {
    vi.useRealTimers()
    mockValidateField.mockReset()
  })

  describe('vars', () => {
    test('returns the ViewVars for the given fullName', () => {
      const formData = makeFormData()
      mockGetForm.mockReturnValue(computed(() => formData))
      const { vars } = useCwaFormInput(iri, 'contact_form[name]')
      expect(vars.value).toEqual(formData['contact_form[name]'].vars)
    })

    test('returns undefined when iri is undefined', () => {
      mockGetForm.mockReturnValue(computed(() => undefined))
      iri.value = undefined
      const { vars } = useCwaFormInput(iri, 'contact_form[name]')
      expect(vars.value).toBeUndefined()
    })

    test('returns undefined when the field key is not in the form', () => {
      const formData = makeFormData()
      mockGetForm.mockReturnValue(computed(() => formData))
      const { vars } = useCwaFormInput(iri, 'contact_form[missing]')
      expect(vars.value).toBeUndefined()
    })

    test('updates reactively when store form data changes', async () => {
      const formData = makeFormData()
      mockGetForm.mockReturnValue(computed(() => formData))
      const { vars } = useCwaFormInput(iri, 'contact_form[name]')
      expect(vars.value?.label).toBe('Name')
      formData['contact_form[name]'].vars.label = 'Full name'
      expect(vars.value?.label).toBe('Full name')
    })
  })

  describe('value', () => {
    test('is initialised from vars.value at creation', () => {
      const formData = makeFormData({ value: 'Alice' })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { value } = useCwaFormInput(iri, 'contact_form[name]')
      expect(value.value).toBe('Alice')
    })

    test('is undefined when vars is undefined', () => {
      mockGetForm.mockReturnValue(computed(() => undefined))
      const { value } = useCwaFormInput(iri, 'contact_form[name]')
      expect(value.value).toBeUndefined()
    })

    test('is writable independently of the store', () => {
      const formData = makeFormData({ value: 'Alice' })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { value } = useCwaFormInput(iri, 'contact_form[name]')
      value.value = 'Bob'
      expect(value.value).toBe('Bob')
      expect(formData['contact_form[name]'].vars.value).toBe('Alice')
    })

    test('resets to new vars.value when iri changes', async () => {
      const formData = makeFormData({ value: 'Alice' })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { value } = useCwaFormInput(iri, 'contact_form[name]')
      value.value = 'Bob'
      expect(value.value).toBe('Bob')

      const newFormData = makeFormData({ value: 'Carol' })
      mockGetForm.mockReturnValue(computed(() => newFormData))
      iri.value = '/_/form_components/456'
      await new Promise(r => setTimeout(r, 0))
      expect(value.value).toBe('Carol')
    })
  })

  describe('errors', () => {
    test('returns vars.errors', () => {
      const formData = makeFormData({ errors: ['Required'] })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { errors } = useCwaFormInput(iri, 'contact_form[name]')
      expect(errors.value).toEqual(['Required'])
    })

    test('returns empty array when vars has no errors', () => {
      const formData = makeFormData({ errors: [] })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { errors } = useCwaFormInput(iri, 'contact_form[name]')
      expect(errors.value).toEqual([])
    })

    test('updates reactively when store errors change', () => {
      const formData = makeFormData({ errors: [] })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { errors } = useCwaFormInput(iri, 'contact_form[name]')
      expect(errors.value).toEqual([])
      formData['contact_form[name]'].vars.errors = ['Too short']
      expect(errors.value).toEqual(['Too short'])
    })
  })

  describe('valid', () => {
    test('is null when vars.valid is null', () => {
      const formData = makeFormData({ valid: null, submitted: true })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { valid, onBlur } = useCwaFormInput(iri, 'contact_form[name]')
      onBlur()
      expect(valid.value).toBeNull()
    })

    test('is true when vars.valid is true and submitted is true', () => {
      const formData = makeFormData({ valid: true, submitted: true })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { valid, onBlur } = useCwaFormInput(iri, 'contact_form[name]')
      onBlur()
      expect(valid.value).toBe(true)
    })

    test('is false when vars.valid is false and submitted is true', () => {
      const formData = makeFormData({ valid: false, submitted: true })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { valid, onBlur } = useCwaFormInput(iri, 'contact_form[name]')
      onBlur()
      expect(valid.value).toBe(false)
    })

    test('is null when submitted is false even if vars.valid is true (Symfony untouched state)', () => {
      const formData = makeFormData({ valid: true, submitted: false })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { valid } = useCwaFormInput(iri, 'contact_form[name]')
      expect(valid.value).toBeNull()
    })

    test('is null when submitted is undefined', () => {
      const formData = makeFormData({ valid: true, submitted: undefined })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { valid } = useCwaFormInput(iri, 'contact_form[name]')
      expect(valid.value).toBeNull()
    })

    test('updates reactively when submitted transitions to true', async () => {
      const formData = makeFormData({ valid: null, submitted: false })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { valid, onBlur } = useCwaFormInput(iri, 'contact_form[name]')
      onBlur()
      expect(valid.value).toBeNull()
      formData['contact_form[name]'].vars.submitted = true
      formData['contact_form[name]'].vars.valid = true
      await new Promise(r => setTimeout(r, 0))
      expect(valid.value).toBe(true)
    })

    test('is null for untouched field even when API says submitted and valid', () => {
      const formData = makeFormData({ valid: true, submitted: true, errors: [] })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { valid } = useCwaFormInput(iri, 'contact_form[name]')
      expect(valid.value).toBeNull()
    })

    test('returns true after blur when API says submitted and valid', () => {
      const formData = makeFormData({ valid: true, submitted: true, errors: [] })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { valid, onBlur } = useCwaFormInput(iri, 'contact_form[name]')
      onBlur()
      expect(valid.value).toBe(true)
    })

    test('returns true after submitAttempted even without blur', () => {
      const formData = makeFormData({ valid: true, submitted: true, errors: [] })
      mockGetForm.mockReturnValue(computed(() => formData))
      mockIsSubmitAttempted.mockReturnValue(true)
      const { valid } = useCwaFormInput(iri, 'contact_form[name]')
      expect(valid.value).toBe(true)
    })

    test('returns true after validate() call without blur (fixes collection entry validation)', async () => {
      const formData = makeFormData({ valid: true, submitted: true, errors: [] })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { valid, validate } = useCwaFormInput(iri, 'contact_form[name]')
      await validate()
      expect(valid.value).toBe(true)
    })
  })

  describe('displayErrors', () => {
    test('is false initially', () => {
      const formData = makeFormData({ errors: ['Required'], valid: false })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { displayErrors } = useCwaFormInput(iri, 'contact_form[name]')
      expect(displayErrors.value).toBe(false)
    })

    test('becomes true after onBlur()', () => {
      const formData = makeFormData()
      mockGetForm.mockReturnValue(computed(() => formData))
      const { displayErrors, onBlur } = useCwaFormInput(iri, 'contact_form[name]')
      expect(displayErrors.value).toBe(false)
      onBlur()
      expect(displayErrors.value).toBe(true)
    })

    test('becomes true when field was previously valid then becomes invalid, without blur', async () => {
      mockValidateField.mockResolvedValue(undefined)
      const formData = makeFormData({ valid: null, submitted: false })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { displayErrors, validate } = useCwaFormInput(iri, 'contact_form[name]')
      expect(displayErrors.value).toBe(false)

      await validate()

      formData['contact_form[name]'].vars.submitted = true
      formData['contact_form[name]'].vars.valid = true
      await new Promise(r => setTimeout(r, 0))

      formData['contact_form[name]'].vars.valid = false
      await new Promise(r => setTimeout(r, 0))
      expect(displayErrors.value).toBe(true)
    })

    test('stays false when invalid but never blurred and never previously valid', () => {
      const formData = makeFormData({ valid: false, errors: ['Bad'] })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { displayErrors } = useCwaFormInput(iri, 'contact_form[name]')
      expect(displayErrors.value).toBe(false)
    })

    test('becomes true when isSubmitAttempted(iri) returns true', () => {
      const formData = makeFormData({ errors: ['Required'], valid: false })
      mockGetForm.mockReturnValue(computed(() => formData))
      mockIsSubmitAttempted.mockReturnValue(true)
      const { displayErrors } = useCwaFormInput(iri, 'contact_form[name]')
      expect(displayErrors.value).toBe(true)
    })

    test('is suppressed while validating is in progress and restored after', async () => {
      let resolveValidate!: () => void
      mockValidateField.mockReturnValueOnce(new Promise<void>((r) => {
        resolveValidate = r
      }))

      const formData = makeFormData({ value: 'Alice', submitted: true, valid: false, errors: ['error'] })
      mockGetForm.mockReturnValue(computed(() => formData))

      const { validate, displayErrors, onBlur } = useCwaFormInput(iri, 'contact_form[name]')
      onBlur()
      expect(displayErrors.value).toBe(true)

      const validatePromise = validate()
      expect(displayErrors.value).toBe(false)

      resolveValidate()
      await validatePromise
      expect(displayErrors.value).toBe(true)
    })
    test('#310 guard: a field without blurTrigger still shows errors immediately when it goes from valid to invalid', async () => {
      mockValidateField.mockResolvedValue(undefined)
      const formData = makeFormData({ valid: true, submitted: true, errors: [] })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { displayErrors, validate } = useCwaFormInput(iri, 'contact_form[name]')
      await validate()
      await nextTick()

      formData['contact_form[name]'].vars.valid = false
      formData['contact_form[name]'].vars.errors = ['Bad']
      await nextTick()
      expect(displayErrors.value).toBe(true)
    })

    test('#310: a field with blurTrigger does not show errors when it goes from valid to invalid until the trigger is true', async () => {
      mockValidateField.mockResolvedValue(undefined)
      const formData = makeFormData({ valid: true, submitted: true, errors: [] })
      mockGetForm.mockReturnValue(computed(() => formData))
      const blurTrigger = ref(false)
      const { displayErrors, validate } = useCwaFormInput(iri, 'contact_form[name]', { blurTrigger })
      await validate()
      await nextTick()

      formData['contact_form[name]'].vars.valid = false
      formData['contact_form[name]'].vars.errors = ['Bad']
      await nextTick()
      expect(displayErrors.value).toBe(false)

      blurTrigger.value = true
      await nextTick()
      expect(displayErrors.value).toBe(true)
    })
  })

  describe('blurTrigger option', () => {
    test('uses blurTrigger instead of own hasBlurred when provided', async () => {
      const formData = makeFormData({ errors: ['Required'], valid: false })
      mockGetForm.mockReturnValue(computed(() => formData))
      const blurTrigger = ref(false)
      const { displayErrors, onBlur } = useCwaFormInput(iri, 'contact_form[name]', { blurTrigger })
      onBlur()
      expect(displayErrors.value).toBe(false)
      blurTrigger.value = true
      await nextTick()
      expect(displayErrors.value).toBe(true)
    })
  })

  describe('onBlur with a pending debounced validation', () => {
    test('#311: blurring while a debounced validation is pending starts it immediately and hides the previous response errors until the new one arrives', async () => {
      vi.useFakeTimers()
      let resolveValidate!: () => void
      mockValidateField.mockReturnValueOnce(new Promise<void>((r) => {
        resolveValidate = r
      }))
      const formData = makeFormData({ value: '', submitted: true, valid: false, errors: ['Required'] })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { value, onInput, onBlur, displayErrors, errors } = useCwaFormInput(iri, 'contact_form[name]')

      value.value = 'Bob'
      onInput()
      vi.advanceTimersByTime(50)
      onBlur()

      expect(mockValidateField).toHaveBeenCalledTimes(1)
      expect(mockValidateField).toHaveBeenCalledWith('/_/form_components/123/submit', { 'contact_form[name]': 'Bob' })
      expect(displayErrors.value).toBe(false)

      formData['contact_form[name]'].vars.valid = true
      formData['contact_form[name]'].vars.errors = []
      resolveValidate()
      await Promise.resolve()
      await Promise.resolve()

      expect(displayErrors.value).toBe(true)
      expect(errors.value).toEqual([])

      vi.advanceTimersByTime(300)
      expect(mockValidateField).toHaveBeenCalledTimes(1)
    })

    test('#311 guard: blurring with nothing pending does not start a validation', () => {
      vi.useFakeTimers()
      const formData = makeFormData()
      mockGetForm.mockReturnValue(computed(() => formData))
      const { onBlur, displayErrors } = useCwaFormInput(iri, 'contact_form[name]')

      onBlur()
      vi.advanceTimersByTime(300)

      expect(mockValidateField).not.toHaveBeenCalled()
      expect(displayErrors.value).toBe(true)
    })

    test('#311 guard: with realtime_validate_disabled, blur while input is pending still does not validate', () => {
      vi.useFakeTimers()
      const formData = makeFormData()
      formData['contact_form'].vars.realtime_validate_disabled = true
      mockGetForm.mockReturnValue(computed(() => formData))
      const { onInput, onBlur, displayErrors } = useCwaFormInput(iri, 'contact_form[name]')

      onInput()
      vi.advanceTimersByTime(50)
      onBlur()
      vi.advanceTimersByTime(300)

      expect(mockValidateField).not.toHaveBeenCalled()
      expect(displayErrors.value).toBe(true)
    })
  })

  describe('onInput and validate', () => {
    test('validate is exported as a function', () => {
      const formData = makeFormData()
      mockGetForm.mockReturnValue(computed(() => formData))
      const { validate } = useCwaFormInput(iri, 'contact_form[name]')
      expect(typeof validate).toBe('function')
    })

    test('onInput is exported as a function', () => {
      const formData = makeFormData()
      mockGetForm.mockReturnValue(computed(() => formData))
      const { onInput } = useCwaFormInput(iri, 'contact_form[name]')
      expect(typeof onInput).toBe('function')
    })

    test('onInput calls validate after 300ms debounce', async () => {
      vi.useFakeTimers()
      const formData = makeFormData()
      mockGetForm.mockReturnValue(computed(() => formData))
      const result = useCwaFormInput(iri, 'contact_form[name]')
      const validateSpy = vi.fn()
      result.validate = validateSpy

      result.onInput()
      expect(validateSpy).not.toHaveBeenCalled()
      vi.advanceTimersByTime(299)
      expect(validateSpy).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(validateSpy).toHaveBeenCalledTimes(1)
      vi.useRealTimers()
    })

    test('rapid onInput calls are debounced to a single validate call', async () => {
      vi.useFakeTimers()
      const formData = makeFormData()
      mockGetForm.mockReturnValue(computed(() => formData))
      const result = useCwaFormInput(iri, 'contact_form[name]')
      const validateSpy = vi.fn()
      result.validate = validateSpy

      result.onInput()
      vi.advanceTimersByTime(100)
      result.onInput()
      vi.advanceTimersByTime(100)
      result.onInput()
      vi.advanceTimersByTime(300)
      expect(validateSpy).toHaveBeenCalledTimes(1)
      vi.useRealTimers()
    })

    test('validate calls forms.validateField with the /submit endpoint and {[fullName]: value}', async () => {
      const formData = makeFormData({ value: 'Alice' })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { validate } = useCwaFormInput(iri, 'contact_form[name]')
      await validate()
      expect(mockValidateField).toHaveBeenCalledWith('/_/form_components/123/submit', { 'contact_form[name]': 'Alice' })
    })

    test('validate fires for POST forms (no method guard)', async () => {
      const formData = makeFormData({ value: 'Alice' }, 'POST')
      mockGetForm.mockReturnValue(computed(() => formData))
      const { validate } = useCwaFormInput(iri, 'contact_form[name]')
      await validate()
      expect(mockValidateField).toHaveBeenCalledWith('/_/form_components/123/submit', { 'contact_form[name]': 'Alice' })
    })

    test('validating is true during validateField and false after', async () => {
      let seenDuringCall = false
      mockValidateField.mockImplementation(async () => {
        seenDuringCall = true
      })
      const formData = makeFormData({ value: 'Alice' })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { validate, validating } = useCwaFormInput(iri, 'contact_form[name]')
      expect(validating.value).toBe(false)
      const validatePromise = validate()
      expect(validating.value).toBe(true)
      await validatePromise
      expect(seenDuringCall).toBe(true)
      expect(validating.value).toBe(false)
    })

    test('validate includes all registered field values so API has full context', async () => {
      mockGetFieldValues.mockReturnValue({
        'contact_form[name]': 'Alice',
        'contact_form[email]': 'alice@example.com',
      })
      const formData = makeFormData({ value: 'Alice' })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { validate } = useCwaFormInput(iri, 'contact_form[name]')
      await validate()
      expect(mockValidateField).toHaveBeenCalledWith('/_/form_components/123/submit', {
        'contact_form[name]': 'Alice',
        'contact_form[email]': 'alice@example.com',
      })
    })

    test('current field value overrides stale getFieldValues entry', async () => {
      mockGetFieldValues.mockReturnValue({ 'contact_form[name]': 'stale' })
      const formData = makeFormData({ value: 'fresh' })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { validate } = useCwaFormInput(iri, 'contact_form[name]')
      await validate()
      expect(mockValidateField).toHaveBeenCalledWith('/_/form_components/123/submit', {
        'contact_form[name]': 'fresh',
      })
    })

    test('validate merges extraData into the body', async () => {
      const formData = makeFormData({ value: 'abc' })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { validate } = useCwaFormInput(iri, 'contact_form[name]')
      await validate({ 'contact_form[confirm]': 'abc' })
      expect(mockValidateField).toHaveBeenCalledWith('/_/form_components/123/submit', {
        'contact_form[name]': 'abc',
        'contact_form[confirm]': 'abc',
      })
    })

    test('validate is a no-op when iri is undefined', async () => {
      iri.value = undefined
      mockGetForm.mockReturnValue(computed(() => undefined))
      const { validate } = useCwaFormInput(iri, 'contact_form[name]')
      await validate()
      expect(mockValidateField).not.toHaveBeenCalled()
    })
  })

  describe('realtime_validate_disabled', () => {
    test('onInput does not validate when the root form sets realtime_validate_disabled: true', () => {
      vi.useFakeTimers()
      const formData = makeFormData()
      formData['contact_form'].vars.realtime_validate_disabled = true
      mockGetForm.mockReturnValue(computed(() => formData))
      const result = useCwaFormInput(iri, 'contact_form[name]')
      const validateSpy = vi.fn()
      result.validate = validateSpy

      result.onInput()
      vi.advanceTimersByTime(300)
      expect(validateSpy).not.toHaveBeenCalled()
      expect(mockValidateField).not.toHaveBeenCalled()
      vi.useRealTimers()
    })

    test('onInput still validates when realtime_validate_disabled is explicitly false', () => {
      vi.useFakeTimers()
      const formData = makeFormData()
      formData['contact_form'].vars.realtime_validate_disabled = false
      mockGetForm.mockReturnValue(computed(() => formData))
      const result = useCwaFormInput(iri, 'contact_form[name]')
      const validateSpy = vi.fn()
      result.validate = validateSpy

      result.onInput()
      vi.advanceTimersByTime(300)
      expect(validateSpy).toHaveBeenCalledTimes(1)
      vi.useRealTimers()
    })

    test('the flag is read from the root form entry, not the field entry', () => {
      vi.useFakeTimers()
      const formData = makeFormData({ realtime_validate_disabled: true })
      mockGetForm.mockReturnValue(computed(() => formData))
      const result = useCwaFormInput(iri, 'contact_form[name]')
      const validateSpy = vi.fn()
      result.validate = validateSpy

      result.onInput()
      vi.advanceTimersByTime(300)
      expect(validateSpy).toHaveBeenCalledTimes(1)
      vi.useRealTimers()
    })

    test('the flag is re-read when the form data changes, not captured at setup', () => {
      vi.useFakeTimers()
      const formData = makeFormData()
      mockGetForm.mockReturnValue(computed(() => formData))
      const result = useCwaFormInput(iri, 'contact_form[name]')
      const validateSpy = vi.fn()
      result.validate = validateSpy

      formData['contact_form'].vars.realtime_validate_disabled = true
      result.onInput()
      vi.advanceTimersByTime(300)
      expect(validateSpy).not.toHaveBeenCalled()
      vi.useRealTimers()
    })

    test('an explicit validate() call is not gated by realtime_validate_disabled', async () => {
      const formData = makeFormData({ value: 'Alice' })
      formData['contact_form'].vars.realtime_validate_disabled = true
      mockGetForm.mockReturnValue(computed(() => formData))
      const { validate } = useCwaFormInput(iri, 'contact_form[name]')
      await validate()
      expect(mockValidateField).toHaveBeenCalledWith('/_/form_components/123/submit', { 'contact_form[name]': 'Alice' })
    })
  })

  describe('checkbox initialization', () => {
    test('value is null for unchecked checkbox (block_prefixes includes checkbox)', () => {
      const formData = makeFormData({ value: '1', checked: false, block_prefixes: ['checkbox', 'form'] })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { value } = useCwaFormInput(iri, 'contact_form[name]')
      expect(value.value).toBeNull()
    })

    test('value is the submit-value for a checked checkbox', () => {
      const formData = makeFormData({ value: '1', checked: true, block_prefixes: ['checkbox', 'form'] })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { value } = useCwaFormInput(iri, 'contact_form[name]')
      expect(value.value).toBe('1')
    })

    test('non-checkbox field still initializes from vars.value regardless of checked', () => {
      const formData = makeFormData({ value: 'Alice', checked: false, block_prefixes: ['text', 'form'] })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { value } = useCwaFormInput(iri, 'contact_form[name]')
      expect(value.value).toBe('Alice')
    })

    test('resets to null when iri changes and new field is an unchecked checkbox', async () => {
      const formData = makeFormData({ value: 'Alice', block_prefixes: ['text', 'form'] })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { value } = useCwaFormInput(iri, 'contact_form[name]')
      value.value = 'Bob'

      const checkboxData = makeFormData({ value: '1', checked: false, block_prefixes: ['checkbox', 'form'] })
      mockGetForm.mockReturnValue(computed(() => checkboxData))
      iri.value = '/_/form_components/456'
      await new Promise(r => setTimeout(r, 0))
      expect(value.value).toBeNull()
    })
  })

  describe('fieldValues sync', () => {
    test('registers initial value with setFieldValue on creation', () => {
      const formData = makeFormData({ value: 'Alice' })
      mockGetForm.mockReturnValue(computed(() => formData))
      useCwaFormInput(iri, 'contact_form[name]')
      expect(mockSetFieldValue).toHaveBeenCalledWith('/_/form_components/123', 'contact_form[name]', 'Alice')
    })

    test('calls setFieldValue when value is updated', async () => {
      const formData = makeFormData({ value: 'Alice' })
      mockGetForm.mockReturnValue(computed(() => formData))
      const { value } = useCwaFormInput(iri, 'contact_form[name]')
      mockSetFieldValue.mockClear()
      value.value = 'Bob'
      await new Promise(r => setTimeout(r, 0))
      expect(mockSetFieldValue).toHaveBeenCalledWith('/_/form_components/123', 'contact_form[name]', 'Bob')
    })

    test('calls clearFieldValue for old iri and setFieldValue for new iri when iri changes', async () => {
      const formData = makeFormData({ value: 'Alice' })
      mockGetForm.mockReturnValue(computed(() => formData))
      useCwaFormInput(iri, 'contact_form[name]')
      mockSetFieldValue.mockClear()
      iri.value = '/_/form_components/456'
      await new Promise(r => setTimeout(r, 0))
      expect(mockClearFieldValue).toHaveBeenCalledWith('/_/form_components/123', 'contact_form[name]')
      expect(mockSetFieldValue).toHaveBeenCalledWith('/_/form_components/456', 'contact_form[name]', expect.anything())
    })
  })
})
