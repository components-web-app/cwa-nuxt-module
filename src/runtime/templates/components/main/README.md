Components in this directory are available to the application automatically with the 'Cwa' prefix.
N.b directories starting with an underscore will not be available as an auto-import or from the #components alias

For example:
```vue
<CwaComponentGroup reference="primary" :location="props.iri" />
```

## `<CwaRootPage />`

The page a CWA route renders: the page tree from depth 0, with the page's title, description and og image. Every generated CWA route uses it. An app's own Nuxt page that loads a CWA page by IRI renders it too:

```vue
<script setup lang="ts">
definePageMeta({
  cwa: { fetch: { iri: '/_/pages/<id>', manifestPath: '/_/resource_manifest/<id>' } },
})
</script>

<template>
  <CwaRootPage />
</template>
```

Without `manifestPath` no manifest is read, so only the page named renders: none of its parent or child pages. `<CwaPage />` is the next depth inside a page template; it sets no head.

## `<CwaSignIn />`

The whole sign-in in one component: username and password, the two-factor code (authenticator, passkey, recovery code, trust this browser), the required two-factor setup, the sign-in provider buttons, and the landings back from a provider. Put it on the page at `cwa.auth.loginPath`.

```vue
<CwaSignIn redirect="/account" forgot-password-path="/account/forgot-password" :home-path="false" @signed-in="onSignedIn">
  <template #header>
    <img src="/logo.svg" alt="" width="36" height="36">
  </template>
</CwaSignIn>
```

| Prop | Default | |
|---|---|---|
| `redirect` | the `?redirect=` query, else `/` | Where to go once signed in. Only an internal path is followed. |
| `home-path` | `'/'` | "Back to home" link; `false` hides it. |
| `forgot-password-path` | `'/forgot-password'` | "Forgot your password?" link; `false` hides it. |
| `sso` | `true` | The sign-in provider buttons. |

- Slot `header`: shown at the top of the card on every step, for the site's logo or name.
- Event `signed-in`: a sign-in finished on this page, just before it leaves for `redirect`. A provider sign-in that needs no code returns straight to `redirect` already signed in and never comes back to this page, so this event never hears it. To react to every sign-in, use the `cwa:auth:signed-in` runtime hook, which fires once for each, there too, with `{ user, method }`: `method` is `'password'`, or `{ provider, name }` (the provider's id and label) for a provider sign-in, a code step included.
- The layer's auth pages keep their card 1rem from the screen's edges on a phone. On a site's own page the card has no margin of its own: the site's layout places it, or `class` sets one.
- `class` and `style` go on the card, for its width and margins.

### Styling

Set these CSS custom properties on the component or any element around it (`:root` restyles the module's other auth pages too). Each one left unset keeps the default look.

| Property | Styles | Default |
|---|---|---|
| `--cwa-sign-in-surface` | the card's background | `#1c1917` |
| `--cwa-sign-in-text` | headings, labels and values | `#f5f5f4` |
| `--cwa-sign-in-text-muted` | links, helper text and placeholders | `#a8a29e` |
| `--cwa-sign-in-field` | input fill | `#383430` |
| `--cwa-sign-in-field-hover` | input fill on hover | `#2f2b28` |
| `--cwa-sign-in-accent` | the submit button, switches, links' focus ring | `#2563eb` (focus ring `#60a5fa`) |
| `--cwa-sign-in-accent-hover` | the submit button on hover | `#1d4ed8` |
| `--cwa-sign-in-on-accent` | the submit button's text | `#fff` |
| `--cwa-sign-in-border` | dividers | `#44403c` |
| `--cwa-sign-in-radius` | the card's corners | `0` |
| `--cwa-sign-in-shadow` | the card's shadow | `0 8px 24px rgb(0 0 0 / 0.28)` |
| `--cwa-sign-in-font` | the card's font | the site's |

```css
.sign-in-page {
  --cwa-sign-in-surface: #fff;
  --cwa-sign-in-text: #2b1d12;
  --cwa-sign-in-text-muted: #6b5443;
  --cwa-sign-in-field: #f1e9df;
  --cwa-sign-in-field-hover: #e8ddd0;
  --cwa-sign-in-accent: #7a1f2b;
  --cwa-sign-in-accent-hover: #5e1721;
  --cwa-sign-in-border: #e4d8c9;
  --cwa-sign-in-radius: 14px;
  --cwa-sign-in-shadow: 0 12px 32px rgb(43 29 18 / 0.1);
}
```

Only these properties are supported: the admin kit's own variables may change without notice and no longer reach the card. The site chooses its colours, so it checks their contrast; the provider buttons keep each provider's own colours.
