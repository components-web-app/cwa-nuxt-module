# Deprecations and temporary code

Things that exist only to support an older API, or to work around a bug someone
else will fix. Each entry says what to delete, and what has to be true first.

Add an entry whenever you leave code in place for one of those two reasons. An
entry with no precondition is not a deprecation, it is a todo.

---

## Remove at the first 2.0.0 release

### The old event entry points

The build hook `cwa:extend` (forwarded after `cwa:build:extend` in `collectExtensions`, `src/build/cwa-routes.ts`), `nuxtApp.hook('cwa:auth:signed-in' | 'cwa:auth:signed-out')`, `$cwa.admin.eventBus`
(its `selectResource`, `redrawFocus`, `reorder`, `manageableComponentMounted`,
`componentMounted` and `componentUpdated`) and `admin.emitRedraw` still work and warn
once per name in development, through `CwaEvents.deprecated`.

**Delete:** the `cwa:extend` call and its `NuxtHooks` entry (`src/module.ts`), `Auth.announce`'s `callHook` forwarding, `Admin`'s `eventBus` getter,
`LEGACY_EVENTS` and `emitRedraw`, their tests, and the `cwa:auth:*` entries in
`RuntimeNuxtHooks` (`src/build/cwa-templates.ts`).

**First:** the first 2.0.0 release (not a pre-release).

### Receiving `cwa:deleting` from older windows

The real-time message a deleting window sends is now `cwa:resource:removing
{ recoverable, ended? }`. `Presence.receive` still takes `cwa:deleting`, so a
window still running the older version holds the component's fields here too.

**Delete:** `LEGACY_DELETING_EVENT` (`admin/realtime/remote-deleting.ts`), its check in
`Presence.receive`, and the test of a window on the older version.

**First:** the first 2.0.0 release (not a pre-release).

---

## Remove when Nuxt keeps the old page until a new layout has loaded

### Loading a route rule's layout before navigating

In Nuxt 4.7.1 `NuxtLayoutProvider` provides `isCurrent: (route) => name === false || …`
(`nuxt/dist/app/components/nuxt-layout.js`), so a page with `layout: false` treats every
route as its own. Navigating from one (`/_cwa/connect`) to a page whose layout has not
loaded mounts that page with no layout, then again inside the layout, and anything
typed or autofilled in between is lost. Nuxt's prefetch plugin loads the layout first
only when page meta names it, and the module's default layout is the `appLayout` route
rule, so `plugins/route-layout.client.ts` loads that layout in a `beforeEach`.

**Delete:** `src/runtime/plugins/route-layout.client.ts`, its spec, its `addPlugin` in
`module.ts` and the test in `module.spec.ts`.

**First:** a Nuxt release that keeps the old page on screen until a new layout's code
has loaded, or that loads a route rule's `appLayout` before the navigation as it does
page meta's (check that scenario 126 still passes with the plugin removed).

---

## Remove when the bundle clears stored `'Unnamed Page'` titles

### Skipping the `'Unnamed Page'` title

`AbstractPage::$title` used to default to `'Unnamed Page'`, so a page or page
data made before it defaulted to `null` may still store that string.
`cwa-page.vue` treats it as no title when it builds `<title>`, so it is not joined into nested titles and page data falls back to its
page's title ([#388](https://github.com/components-web-app/cwa-nuxt-module/issues/388)).

**Delete:** `API_DEFAULT_PAGE_TITLE` and `ownTitle` in `cwa-page.vue`, and the
three `API default title` tests in `cwa-page.spec.ts`.

**First:** an api-components-bundle migration clearing stored `'Unnamed Page'`
titles ([api-components-bundle#439](https://github.com/components-web-app/api-components-bundle/issues/439)).
The bundle already defaults a new page's title to `null`; only that migration is
outstanding.

---

## Remove when applications declare a `search` parameter

### The per-field search parameters on admin lists

API Platform 4.4 deprecated `#[ApiFilter]`, `SearchFilter`, `OrderFilter` and
`AbstractFilter`, and 6.0 removes them. The bundle moved its own resources to
`QueryParameter` filters ([api-components-bundle#289](https://github.com/components-web-app/api-components-bundle/issues/289),
merged `ab76fc8b`), where search is a **single `search` parameter** ORed across
whichever fields each resource declares.

The admin's search box binds to `search` alone, but `ListContent` still adds the
old per-field names, passed in through `CwaAdminList`'s `searchFields` prop, to
the request so a list keeps working against an API that has not migrated ([#328](https://github.com/components-web-app/cwa-nuxt-module/issues/328)).

**Delete:**

- `searchFields` from `ListContent.vue`, and the `buildRequestQuery` branch that
  expands `search` into those names
- the `searchFields` prop of `CwaAdminList` (`src/runtime/templates/components/main/admin/List.vue`)
  and its pass-through to `ListContent`
- `:search-fields` from the five list pages — `layouts.vue`, `pages.vue`,
  `routes.vue`, `users.vue`, `data/[type].vue`
- the transition notes in the CLAUDE.md section for #328

**Precondition:** every application entity an admin list shows declares a
`search` parameter. This does not depend on the API Platform version: the
bundle's filters work on 4.4 and 5, so an application can migrate while still on
4.4. The template has migrated its `User` and `BlogArticleData` (components-web-app
`cc8f57c`, [#89](https://github.com/components-web-app/components-web-app/issues/89)).
Applications generated before that still need the same change for their `User`
and their own page data, and until they make it `users.vue` and
`data/[type].vue` depend on the old names.

The hard deadline is API Platform 6.0, which removes `#[ApiFilter]` and
`SearchFilter`. An application still using them cannot upgrade to 6.0, so an
application has to migrate by then at the latest.

---

## Remove when no application sets the public API URL

### `runtimeConfig.public.cwa.apiUrl` as the server's API URL

The URL the server renders from is `runtimeConfig.cwa.apiUrl`
(`NUXT_CWA_API_URL`), which is private and never reaches the browser. It used to
be `runtimeConfig.public.cwa.apiUrl` (`NUXT_PUBLIC_CWA_API_URL`), which put the
internal API URL in the HTML of every page — `apiUrl:"https://php.local/_api"`
on the template ([#345](https://github.com/components-web-app/cwa-nuxt-module/issues/345)).

The public key is still read, after the private one and before
`apiUrlBrowser`, so an application that has not moved its environment variable
keeps working. `site-config-plugin.ts` warns once per server process when it is the
key that supplied the server's URL.

**Delete:**

- the `publicApiUrl` branch of the server half of `resolveApiUrl`
  (`src/runtime/api/api-url.ts`), leaving private then browser
- the `'public'` member of `ApiUrlSource`, if nothing else reports it
- the `source === 'public'` warning in `src/runtime/server/site-config-plugin.ts`,
  and the `the deprecated public API URL` describe in `site-config-plugin.spec.ts`
- the `falls back to the deprecated public URL` cases in
  `src/runtime/api/api-url.spec.ts` and `src/runtime/cwa.spec.ts`

**Precondition:** every supported application sets `NUXT_CWA_API_URL` rather
than `NUXT_PUBLIC_CWA_API_URL`. The browser key `NUXT_PUBLIC_CWA_API_URL_BROWSER`
is not deprecated and stays: the browser has to be told where the API is.

Removing it early does not break a deployment loudly. An application that still
sets only the public key would fall back to `apiUrlBrowser`, which is usually the
public URL of the same API — so the server would start routing its own requests
back out through the edge instead of reaching the API directly, and only the
latency and the cache behaviour would say so.

---

## Remove when `js-beautify` takes glob 14

### The `js-beautify>glob` override in `pnpm-workspace.yaml`

`js-beautify` 2.0.3 (through `@vue/test-utils`) requires glob `^13.0.6`, which
`GHSA-3g3m-2fjr-6pw4` (moderate, AbortSignal bypass) covers; only glob 14 is
patched. js-beautify uses glob only in its CLI (`globSync`, `hasMagic`), which
glob 14 keeps, and the specs never run that CLI.

**Delete:** the override.

**When:** a js-beautify release requires glob 14 or later.

---

## Remove when `@tailwindcss/typography` takes the fixed major

### The `@tailwindcss/typography>postcss-selector-parser` override in `pnpm-workspace.yaml`

`@tailwindcss/typography` 0.5.20 (the playground's dependency, the latest
release) pins postcss-selector-parser 6.0.10 exactly, which has
`GHSA-rj75-hqrm-r3gf`. The fix is only in 7.1.6, so the override moves
typography's copy to `^7.1.6`. The playground's compiled CSS was byte-identical
with the override.

**Delete:** the override, once `@tailwindcss/typography` depends on
postcss-selector-parser ≥ 7.1.6; check with `pnpm audit` after removing it.

