<!---
This file is auto-generate by a github hook please modify template.README.md if you don't want to lose your work
-->
# CWA Nuxt Module

[![codecov](https://codecov.io/github/components-web-app/cwa-nuxt-module/branch/main/graph/badge.svg?token=Z6GQJN413O)](https://app.codecov.io/gh/components-web-app/cwa-nuxt-module/tree/main)

The Nuxt module for [Components Web App](https://cwa.rocks/). It works with the [API Components Bundle](https://github.com/components-web-app/api-components-bundle) and provides the full user interface and utilities to build component-driven web apps with an advanced in-line content management system.

Documentation: [Components Web App](https://cwa.rocks/)

## Install

For a new site, scaffold the API, the Nuxt app and Docker together ([installation guide](https://cwa.rocks/getting-started/installation)):

```bash
pnpm create cwa my-project
```

To add the module to a Nuxt app (4.6 or later) that has an API running the API Components Bundle:

```bash
pnpm add @cwa/nuxt
```

Extend the layer, which registers the module, and set the API's URLs in `nuxt.config.ts`:

```ts
export default defineNuxtConfig({
  extends: ['@cwa/nuxt/layer'],
  runtimeConfig: {
    cwa: { apiUrl: 'http://api-internal' }, // used by the Nuxt server
    public: {
      cwa: { apiUrlBrowser: 'https://api.example.com' }, // used by the browser
    },
  },
})
```

## CWA Module in Action

### Template using this module for front-end and API Components Bundle for back-end
https://github.com/components-web-app/components-web-app

## Upgrading

### To a working “Allow your website to be indexed” ([#584](https://github.com/components-web-app/cwa-nuxt-module/pull/584))

This site setting did nothing from July 2025 until this version. **If it is off on a live site, the site will drop out of search results after upgrading.** Before you upgrade, open Site settings → SEO and make sure it is on. An app that sets `cwa.siteConfig.indexable: false` is affected too, unless the stored setting is on.

### To page data config files ([#455](https://github.com/components-web-app/cwa-nuxt-module/issues/455))

`cwa.pageData` in `nuxt.config.ts` is no longer read. Give each page data class its own file, named after the class: `app/cwa/page-data/<Class>/<Class>.ts`.

```ts
// before, in nuxt.config.ts
cwa: {
  pageData: {
    WineData: {
      name: 'Wines',
      properties: { htmlContent: 'Description' },
      metaFields: [{ field: 'isHidden', type: 'select', label: 'Show in collections?', options: [{ label: 'Yes', value: false }, { label: 'No', value: true }] }],
      hideExtensionTabs: ['formats'],
    },
  },
}

// after, in app/cwa/page-data/WineData/WineData.ts
import { WINE_STYLES } from '../options'

export default defineCwaPageData({
  name: 'Wines',
  properties: { htmlContent: { label: 'Description' } },
  tabs: [
    { label: 'Wine', fields: [
      { field: 'style', kind: 'segmented', options: WINE_STYLES, requiredOnCreate: true },
      { field: 'vintage', kind: 'number', min: 1900 },
    ] },
    { label: 'Listing', fields: [
      { field: 'isHidden', kind: 'select', label: 'Show in collections?', options: [{ label: 'Yes', value: false }, { label: 'No', value: true }] },
    ] },
  ],
  hideExtensionTabs: ['formats'],
})
```

- A property's label is now `{ label }`.
- `metaFields` becomes `tabs`: each is a tab in the page data's settings, after Details, saved by the same Save. `type` becomes `kind`: `input`, `textarea`, `number` (`min`, `max`, `step`), `toggle`, `date`, `select`, `segmented` or `multiSelect`. The last three take `options`, whose `icon` can be `lucide:<name>`. `label` defaults to the property's name, `info` is the help behind the ⓘ, and `requiredOnCreate` stops Create while the field is empty.
- The file runs when the app builds, so it can import a shared list, relatively or through `~`. Keep shared lists in `app/cwa/page-data/`, where an edit is picked up in development. Only `defineCwaPageData` is available from `#imports` there.
- Nuxt layers can have these files too: the highest layer wins key by key, `properties` merge by name, and `tabs` are replaced as a whole.
- `$cwa.pageDataConfig` is gone. In an admin tab, use `import { pageDataConfig } from '#build/cwa-page-data'`; never in a component visitors see, or they download it.

### To `defineCwaConfig` and keyed styles ([#453](https://github.com/components-web-app/cwa-nuxt-module/issues/453))

Components, UI variants, layouts and pages now declare their own config in the SFC with the `defineCwaConfig` macro. `cwa.resources`, `cwa.layouts` and `cwa.pages` are no longer read from `nuxt.config.ts`, and the `styles` option of `useCwaResource` / `useCwaComponent` is gone.

1. **Move each config entry into its SFC.** `cwa.resources.<Type>` goes into `app/cwa/components/<Type>/<Type>.vue`, `cwa.layouts.<Name>` into `app/cwa/layouts/<Name>.vue` and `cwa.pages.<Name>` into `app/cwa/pages/<Name>.vue`:

   ```vue
   <script setup lang="ts">
   defineCwaConfig({
     name: 'Body Text',
     description: 'Rich text for the page body',
     icon: 'rich-text',
     group: 'Text',
     instantAdd: true,
     defaultData: { html: '<p>New text</p>' },
   })
   </script>
   ```

   Components take `name`, `description`, `instantAdd`, `defaultData`, `styles` and `allowMultiple`, and, for the add component dialog, `icon`, `group` and `image`. The `description` is inline Markdown: `**bold**`, `*italic*` or `_italic_`, `` `code` ``, `[text](url)` links, line breaks and blank-line paragraphs (no headings, lists, images, tables or HTML; HTML tags are removed with a build warning, and `\` keeps a Markdown character literal). The add component dialog shows it as plain text in the list and formatted in the detail view. It is converted when the app builds and written only to admin code, so visitors never load it. A link may be `http(s):`, `mailto:`, relative or `#…`; any other URL (such as `javascript:`) shows only its text, and `http(s):` links open in a new tab. The icon is shown in the component's list row and beside its name in the detail view: a component kind such as `'rich-text'`, `'lucide:<name>'`, or, when no built-in icon fits, a path to an SVG in the component's folder such as `'./icon.svg'` (a `<Type>/icon.svg` is used when there is no `icon`; with neither, the generic component icon is shown). A custom SVG is inlined at build time into admin-only code, so visitors never load it; scripts, event handlers, `foreignObject`, styles, animations and links outside the file are removed, and only its `viewBox` and root `fill`/`stroke` attributes are kept, so draw it with `currentColor` to match the built-in icons. The `image` (a `<Type>/preview.webp` beside the SFC is used when there is no `image`) is an extra preview shown in the detail view only; it never replaces the icon. Layouts and pages take `name` and `styles`. A `ui/<Variant>.vue` takes `name` (shown in the Ui tab), `styles` and `allowMultiple`: a variant declaring `styles` offers only its own, and one that does not inherits the primary component's. Any other key is reported when the app builds and ignored. A resource type is configured only by `<Type>/<Type>.vue`; other SFCs in its folder (helpers in `_parts/`, say) are neither resource types nor variants. Manager tabs and UI variants are still found from the `admin/` and `ui/` folders. The argument must be a single object literal: a variable, spread, function call, computed key or interpolated template literal, or a second call in the same file, is reported when the app builds and that file's config is ignored. Called in any other file it has no effect, and the build warns once for that file. With implicit auto-imports off, import it: `import { defineCwaConfig } from '#imports'`.

2. **Convert each style to a key with a label and classes.** The key is what content stores, so pick one you will not need to rename; the label can change freely.

   ```ts
   // before: useCwaComponent(props, [], { styles: { multiple: true, classes: { 'Black Background': ['bg-black', 'text-white'] } } })
   defineCwaConfig({
     allowMultiple: true,
     styles: {
       'black-bg': { label: 'Black Background', classes: 'bg-black text-white' },
     },
   })
   ```

   Layout and page `classes: { 'Label': '…' }` become `styles: { key: { label: 'Label', classes: '…' } }` in the same way. A style's classes are resolved when the page renders (on the server too), against the styles of the SFC that renders the resource: the component, or the UI variant it uses, the layout, the page. Changing a style's classes in code changes every component using it on the next deploy. Switching a component's UI variant in the admin keeps only the stored keys the new variant's styles define.

3. **Update the content that already has a style.** `uiClassNames` now stores `style:<key>`, and anything else in it renders nothing. Either re-select the styles in the admin, or rewrite the stored values once, for example:

   ```js
   const keys = { HtmlContent: { 'bg-black text-white': 'black-bg' } }
   const migrated = resource.uiClassNames.map(entry => keys[resource['@type']]?.[entry] ? `style:${keys[resource['@type']][entry]}` : entry)
   ```

   and `PATCH` `{ uiClassNames: migrated }` to each resource, adding `?published=true` for a live publishable component so no draft is created.

4. **Forms become UI variants of `Form`.** The module ships the bundle's `Form` type: its config and a default renderer that lists a form's text fields. Delete any copy of a Form renderer from your app and keep only your forms, each as `app/cwa/components/Form/ui/<Name>.vue` with its helper SFCs in `Form/_parts/`; they are found as Form variants without an app `Form/Form.vue`. Stored `uiComponent` values change to the variant's full global name (`ExampleForm` becomes `CwaComponentFormUiExampleForm`). An app that adds its own `Form/Form.vue` replaces both the module's renderer and its config.

5. **`getCurrentStyleName` is replaced by `styleKeys`**, a computed from `useCwaResource` / `useCwaComponent` listing every stored style key, in stored order:

   ```ts
   // before: const filled = computed(() => getCurrentStyleName(resource.value.data) === 'Filled')
   const { styleKeys } = useCwaComponent(props)
   const filled = computed(() => styleKeys.value.includes('filled'))
   ```

6. **Removed with no replacement:** `useCwaAutoClass` and the `autoClass` option (the root layout and `ResourceLoader` apply the classes), and `$cwa.resourcesConfig`, `$cwa.setResourceMeta`, `$cwa.layoutsConfig` and `$cwa.pagesConfig`.

## Development

- Run `pnpm run dev:prepare` to generate type stubs.
- Use `pnpm run dev` to start [playground](./playground) in development mode.

### Linting

- Run `pnpm run lint` or `pnpm run lint:fix`

### Testing

The module is tested in four layers. Each feature is proven here, in this module. The template's own e2e suite is for projects built from the template, not for module features.

#### 1. Unit and component tests (Vitest)

- `pnpm run test`: a single run. Specs sit next to the code they cover (`*.spec.ts`).
- `pnpm run test:coverage`: the same, with coverage.
- `pnpm run test:watch` (or `pnpm run test:watch:coverage`): watch mode during development.
- `pnpm vitest run --reporter=verbose path/to/file.spec.ts`: one file.

#### 2. Build-output guards

`pnpm run test:e2e` builds the playground and runs `pnpm run test:e2e:guards` against that build:

- **Bundle budgets:** the entry chunk and an anonymous visitor's page preloads hold no admin or on-demand code, and stay within their gzip budgets (`test/e2e/entry-bundle-markers.mjs`, `test/e2e/visitor-page-preloads.mjs`). Lower a budget when the bundle shrinks. Never raise it just to pass.
- **Prefetching:** admin chunks are never prefetched (`test/e2e/prefetch-hints.mjs`).
- **Server responses:** status codes, page-cache headers on errors, sitemap cache headers, and that the server's API URL is never published to the browser.

`pnpm run test:types` type-checks the module and the playground. `pnpm run test:fresh-install` packs the package and installs it into a throwaway app.

#### 3. Admin browser tests: rehearsed against the real API, replayed in CI

The admin features (selecting, adding, ordering, publishing, Clone, Move, the shared-component badge and so on) are tested in a real browser with Playwright Test (`test/browser/admin.spec.mjs`).

CI never talks to a live API. Each scenario is **rehearsed** once against a real API, and the rehearsal (every request and response) is committed. CI **replays** it: the recorded responses play the part of the API, and any request missing from the rehearsal fails the scenario. This tests the module against what the real bundle actually answers, with no Docker or registry in CI.

**Replay** (what CI runs on the lts leg):

```bash
pnpm run dev:build
pnpm run test:browser                        # all scenarios
pnpm run test:browser --grep " 23\. "        # one scenario
```

**Rehearse** (record against the real API) whenever a scenario, its seed data or the module's requests change:

1. Run the template application locally at `https://localhost` with the API Components Bundle version you are testing against, and an `admin`/`admin` user.
2. `pnpm run dev:build`
3. `pnpm run test:browser:rehearse` (or `--grep " 23\. "` for one scenario).
4. Commit the changed files in `test/browser/rehearsals/`.

Rules:

- **Seed your own data.** Each scenario creates the layout, pages, routes and components it needs through the API (`test/browser/seed.mjs`), and never relies on the template's fixtures.
- **The bundle version is recorded.** It goes into every rehearsal file. A feature that needs a newer bundle is rehearsed against that bundle, and the changelog names it as the minimum version.
- **One proxy sees everything.** The proxy (`test/browser/rehearsal.mjs`) sits between the playground and the API, so it sees server-side and browser requests alike. It serves Mercure itself as a silent stream, so recordings are deterministic.
- **Defaults:** the template's Caddy root CA and the bundle version are read from the `components-web-app-php-1` container. Override them with `REHEARSAL_CA`, `REHEARSAL_BUNDLE`, `REHEARSAL_PHP_CONTAINER` or `REHEARSAL_API`.
- **No sleeps.** A console error or page error fails a scenario unless the scenario allows it. Wait for a positive signal, never a fixed delay.
- **The recorder is tested too.** `test/browser/rehearsal.spec.ts` (part of `pnpm run test`) records against a fake API and replays with it stopped. It covers: the answer after a write, unrecorded requests failing, the `path` fallback, origin and Mercure rewriting, cookie redaction, and CORS.

#### 4. Before you push

`pnpm run lint:fix`, `pnpm run test`, and `pnpm run dev:build && pnpm run test:e2e:guards && pnpm run test:browser`.

## Test coverage for branch `main`

![Codecov sunburst image](https://codecov.io/github/components-web-app/cwa-nuxt-module/branch/main/graphs/sunburst.svg?token=Z6GQJN413O)
