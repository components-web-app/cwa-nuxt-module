import { createConfigForNuxt } from '@nuxt/eslint-config/flat'

const flatConfigComposer = createConfigForNuxt({
  features: {
    stylistic: true,
  },
})

// flatConfigComposer.then((config) => {
//   console.error(config)
// })

flatConfigComposer.prepend({
  ignores: ['.claude/**', 'coverage/**', 'playground/.output/**', 'test/fixtures/**/.output/**'],
}, {
  ignores: ['dist', 'node_modules', '**/*.spec.ts'],
  files: [
    'src/runtime/templates/components/**/*.vue',
    'playground/cwa/**/*.vue',
    'src/layer/**/*.vue',
    '**/*.ts',
    '**/*.js',
    '**/*.vue',
  ],
})

flatConfigComposer.override('nuxt/vue/rules', {
  rules: {
    'vue/multi-word-component-names': 'off',
    'vue/no-multiple-template-root': 'off',
    'vue/no-v-html': 'error',
    'vue/html-comment-content-spacing': [
      'error',
      'always',
      { exceptions: ['cwa-start', 'cwa-end'] },
    ],
  },
})

flatConfigComposer.override('nuxt/typescript/rules', {
  rules: {
    '@typescript-eslint/no-unused-vars': ['error', {
      argsIgnorePattern: '^_',
      ignoreRestSiblings: true,
      varsIgnorePattern: '^_',
      caughtErrors: 'none',
    }],
    '@typescript-eslint/no-unused-expressions': ['error', { allowShortCircuit: true, allowTernary: true }],
    '@typescript-eslint/ban-ts-comment': 'off',
    '@typescript-eslint/no-dynamic-delete': 'off',
    '@typescript-eslint/no-explicit-any': 'off',
  },
})

flatConfigComposer.append({
  files: ['src/runtime/**/*.ts', 'src/runtime/**/*.vue', 'src/layer/**/*.ts', 'src/layer/**/*.vue'],
  rules: {
    'no-restricted-imports': ['error', {
      patterns: [{
        regex: '^(?:\\.\\./)+(?:src/)?build(?:/|$)',
        message: 'src/build runs only while Nuxt builds the app. Put a value the app also needs in src/runtime/build-shared.',
      }],
    }],
  },
})

flatConfigComposer.append({
  files: ['src/runtime/build-shared/**/*.ts'],
  ignores: ['**/*.spec.ts'],
  rules: {
    '@typescript-eslint/no-restricted-imports': ['error', {
      patterns: [{
        regex: '^(?:#|vue$|vue/|vue-router$|nuxt$|nuxt/|pinia$|@vue/|\\.\\./)',
        allowTypeImports: true,
        message: 'src/runtime/build-shared is loaded by module.ts in Node at build time: import only from this folder or a plain package, or use a type import.',
      }],
    }],
  },
})

// Their HTML comes from the app's own code at build time, never from stored content, which goes through v-cwa-html.
flatConfigComposer.append({
  files: [
    'src/runtime/templates/components/core/ui/OptionIcon.vue',
    'src/runtime/templates/components/core/admin/AreaIcon.vue',
    'src/runtime/templates/components/main/admin/resource-manager/_parts/AddComponentDialog.vue',
    'src/runtime/templates/components/main/admin/resource-manager/_parts/AddComponentLead.vue',
    'playground/app/cwa/components/Form/ui/ExampleForm.vue',
  ],
  rules: {
    'vue/no-v-html': 'off',
  },
})

export default flatConfigComposer
