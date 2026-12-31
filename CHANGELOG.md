# Changelog

Changes to `@cwa/nuxt`, newest first. Add a line under **Unreleased** with every change that affects the published package, linking the PR or commit. When tagging, rename **Unreleased** to the version: the release job publishes that section as the GitHub release notes, and refuses to publish without it.

## [Unreleased]

### Fixed

- Clicking a component in a page data slot whose page template a nested page also uses selects the component again, not its position, after someone else's save makes a new draft of it ([#877](https://github.com/components-web-app/cwa-nuxt-module/pull/877))
- Publish now on a component in a page data slot no longer unmounts it for a moment, which lost the caret and selection of everyone editing it ([#875](https://github.com/components-web-app/cwa-nuxt-module/pull/875))

### Changed

- Dependencies updated: markdown-it 15.3, fast-xml-parser 5.12.2 and the Lucide icons; `ws`, `js-yaml` and `glob` raised past new advisories in development tooling ([#878](https://github.com/components-web-app/cwa-nuxt-module/pull/878))
- Publish now pressed while typing in the component's text gives the focus back to that text, so typing straight on reaches it instead of pressing the bar's menu ([#873](https://github.com/components-web-app/cwa-nuxt-module/pull/873))
- Text being edited on the page is visibly read-only while someone else's change to it waits for Use theirs or Keep mine: it shows no caret, and keeps the focus so the choice can still be made ([#872](https://github.com/components-web-app/cwa-nuxt-module/pull/872))

## [2.0.0-beta.3] - 2026-12-30

Works with api-components-bundle 2.0.0-beta.1 or later; no bundle change is needed.

### Changed

- The page every CWA route renders is the global `<CwaRootPage />` (it was `cwa-page.vue`; the `#cwa/templates/cwa-page.vue` path is gone), which an app's own page loading a CWA page by IRI renders too ([009cc2ab](https://github.com/components-web-app/cwa-nuxt-module/commit/009cc2ab))
- Publish now keeps the component selected, on its live version, so the manager bar stays open instead of closing ([d78f0f55](https://github.com/components-web-app/cwa-nuxt-module/commit/d78f0f55), [97c33b25](https://github.com/components-web-app/cwa-nuxt-module/commit/97c33b25))
- Someone else deleting the draft you have selected moves the selection to its live version instead of deselecting it, so typing straight through the delete is no longer lost, with an info toast saying so ([#871](https://github.com/components-web-app/cwa-nuxt-module/pull/871))

## [2.0.0-beta.2] - 2026-12-26

Pairs with api-components-bundle 2.0.0-beta.2, which `@cwa/nuxt-tiptap` needs; the module itself also works with bundle 2.0.0-beta.1.

### Added

- One event system for apps, packages and extensions: `useCwaEvents()` (auto-imported, removed with its component) and `$cwa.events` (for plugins) give `on(name, handler, { priority })` and `wrap(action, wrapper, { priority })`, with every name, its mode and its payload in `CWA_EVENTS` and the priorities in `CWA_PRIORITY`. Told events never wait for a listener; handled ones (`cwa:api:request:failed`, `cwa:mercure:received`) take the first answer within 2 s. Events: `cwa:auth:signed-in`, `:signed-out`, `:session:ended`, `:session:unauthorized`, `:2fa:setup-required`; `cwa:api:request:failed` (answer `{ response }` to resolve the request with it; `handledByCaller` skips it) and `:succeeded`; `cwa:admin:component:mounted` and `:updated`; `cwa:mercure:discovered` and `:received` (answer `true` to take the message); `cwa:resource:added`, `:published`, `:deleted`, `:restored`, told once the answer is stored and every wrapper has returned ([227e00e9](https://github.com/components-web-app/cwa-nuxt-module/commit/227e00e9), [3af34f23](https://github.com/components-web-app/cwa-nuxt-module/commit/3af34f23), [9c0d3d6c](https://github.com/components-web-app/cwa-nuxt-module/commit/9c0d3d6c), [6489a453](https://github.com/components-web-app/cwa-nuxt-module/commit/6489a453))
- `cwa:api:request:succeeded` carries no body for `/login`, `/2fa/…`, `/sso/…`, an assistant authorization request or an `/export`, and a server render whose failed request a listener answered is never stored ([b59fc2f2](https://github.com/components-web-app/cwa-nuxt-module/commit/b59fc2f2), [60fd976f](https://github.com/components-web-app/cwa-nuxt-module/commit/60fd976f))
- A wrapper's `next()` rejects with `CwaActionRefused` (auto-imported) when the module refuses a publish, add or delete, as a failed save or a refused request does, so a wrapper can tell it from a success ([ea1d178a](https://github.com/components-web-app/cwa-nuxt-module/commit/ea1d178a))
- `cwa:form:submitted { iri, formName, success, status? }` once a form's final submit has answered; validation on blur tells nothing ([bfb54d84](https://github.com/components-web-app/cwa-nuxt-module/commit/bfb54d84))
- `cwa:remote:changed` when another admin's change is stored, which `onRemoteChange` is now built on ([7ce65ca8](https://github.com/components-web-app/cwa-nuxt-module/commit/7ce65ca8))
- `cwa:remote:removed`, asked when another admin removes a draft or component while the draft is still stored: an answer is a function run once it is dropped, in place of the module's deselect and notice ([ba041a37](https://github.com/components-web-app/cwa-nuxt-module/commit/ba041a37))
- The real-time message a deleting window sends is `cwa:resource:removing { recoverable, ended? }`, saying whether the component goes to Trash; `cwa:deleting` from a window on an older version is still received until 2.0.0 ([f31b8146](https://github.com/components-web-app/cwa-nuxt-module/commit/f31b8146))
- Add, publish, delete and restore (Trash or history) run through `wrap` wrappers, inside the action's edit hold and before its saves are flushed, so a package can save what it holds first or refuse the action; a wrapper that does not call `next()` stops it as a cancel would, and Cancel in a confirm runs none ([6489a453](https://github.com/components-web-app/cwa-nuxt-module/commit/6489a453))

- Editors see who is in the other version of a component: the Publish tab names who has the draft or published version open or is editing it, the selected component's flag says which version they are in, and `useCwaRealtime` peers carry `version` ([23effd1f](https://github.com/components-web-app/cwa-nuxt-module/commit/23effd1f), [#855](https://github.com/components-web-app/cwa-nuxt-module/issues/855))
- Publish now and Schedule ask first while another person has the component's live version open or is editing it, naming them, and Cancel publishes nothing ([c0a36a66](https://github.com/components-web-app/cwa-nuxt-module/commit/c0a36a66), [549ebf6b](https://github.com/components-web-app/cwa-nuxt-module/commit/549ebf6b), [#855](https://github.com/components-web-app/cwa-nuxt-module/issues/855))
- `@cwa/nuxt/test-utils`, a test kit for package authors' Vitest specs, which may change in a minor release: the manager bar's panel area (`CwaManagerPanelArea`), field saver and field model doubles typed by `useCwaFieldSaver` and `useCwaResourceModel`, and edit holds that treat a draft and its live version as one, as the module does (`createCwaEditHolds($cwa)`) ([7520bd9c](https://github.com/components-web-app/cwa-nuxt-module/commit/7520bd9c))

### Changed

- **Upgrade:** listen to the auth events with `useCwaEvents().on('cwa:auth:signed-in')` instead of `nuxtApp.hook(...)`, and call `$cwa.admin.selectResource()`, `.redrawFocus()` and `.reorder()` instead of emitting on `$cwa.admin.eventBus`; the old ways still work and warn once in development until 2.0.0 ([227e00e9](https://github.com/components-web-app/cwa-nuxt-module/commit/227e00e9), [3af34f23](https://github.com/components-web-app/cwa-nuxt-module/commit/3af34f23))
- **Upgrade:** an extension registers with `nuxt.hook('cwa:build:extend', …)`; `cwa:extend` is still collected, with a development warning naming each extension that uses it, until 2.0.0 ([1610075f](https://github.com/components-web-app/cwa-nuxt-module/commit/1610075f), [9260872f](https://github.com/components-web-app/cwa-nuxt-module/commit/9260872f))
- `useCwaFieldSaver()` no longer returns `busy`: an editor the server saves wraps `publish` and `delete` to hold its typing ([837db96e](https://github.com/components-web-app/cwa-nuxt-module/commit/837db96e))
- The test kit's `createCwaFieldSaverDouble` no longer takes `{ holds }` or returns `busy` ([837db96e](https://github.com/components-web-app/cwa-nuxt-module/commit/837db96e))

- The admin calls a component's published version the live version: Edit live version, "Sam is editing the live version", the bar status ("This is live, so visitors can see it") and the refusal for someone who can't publish ([1c17de66](https://github.com/components-web-app/cwa-nuxt-module/commit/1c17de66), [6b337e1f](https://github.com/components-web-app/cwa-nuxt-module/commit/6b337e1f), [#855](https://github.com/components-web-app/cwa-nuxt-module/issues/855))
- Delete lets you keep typing while its question is open, and once you choose, it stays open with a loader until the component is deleted ("Still working…" after a few seconds); other editors see "This component is being deleted." on its fields meanwhile (`useCwaResourceModel().busy` can now be `'beingDeleted'`; `useCwaFieldSaver().busy` never is), and a draft someone made of it while it was deleted goes too ([8a88382d](https://github.com/components-web-app/cwa-nuxt-module/commit/8a88382d), [#858](https://github.com/components-web-app/cwa-nuxt-module/issues/858))

### Fixed

- Someone editing a field of a component's draft no longer shows as in that field of its published version, and the reverse ([23effd1f](https://github.com/components-web-app/cwa-nuxt-module/commit/23effd1f), [#855](https://github.com/components-web-app/cwa-nuxt-module/issues/855))
- A click straight after deleting a draft is no longer lost: Done leaves edit mode while the page is still updating, and a component selected again meanwhile stays selected ([121374a9](https://github.com/components-web-app/cwa-nuxt-module/commit/121374a9), [#857](https://github.com/components-web-app/cwa-nuxt-module/issues/857))
- Permanently delete draft keeps the component selected on its live version, so its fields stay editable with no extra click ([4137d974](https://github.com/components-web-app/cwa-nuxt-module/commit/4137d974), [#860](https://github.com/components-web-app/cwa-nuxt-module/issues/860))
- Admin lists load once when opened, already one page long, so a list no longer briefly shows more than a page of rows and the Pages and Data lists read their rows' routes once ([a09e6672](https://github.com/components-web-app/cwa-nuxt-module/commit/a09e6672), [#861](https://github.com/components-web-app/cwa-nuxt-module/issues/861))

## [2.0.0-beta.1] - 2026-12-23

### Changed

- The first beta: the same code as 2.0.0-alpha.89, which every downstream project has checked ([#856](https://github.com/components-web-app/cwa-nuxt-module/pull/856))

## [2.0.0-alpha.89] - 2026-12-23

### Changed

- Dependencies are at their latest versions, among them Vue 3.5.48, Pinia 4.1.1 and the Nuxt SEO modules ([bc7aaf85](https://github.com/components-web-app/cwa-nuxt-module/commit/bc7aaf85))
- `vue` is a peer dependency (`^3.5.22`), so the module always uses the app's own Vue and never installs a second copy beside it ([#854](https://github.com/components-web-app/cwa-nuxt-module/pull/854))

### Fixed

- A date or day range picker open when a conflict arrived, or pressed during one, no longer opens again once the conflict is resolved ([#852](https://github.com/components-web-app/cwa-nuxt-module/pull/852), [#850](https://github.com/components-web-app/cwa-nuxt-module/issues/850))
- An image from @nuxt/image no longer breaks the page's script policy in a production build, so its error handling works again ([#854](https://github.com/components-web-app/cwa-nuxt-module/pull/854))
- Publishing, deleting or adding a component holds new typing in its fields until it has finished, with the reason shown and announced, so nothing typed meanwhile is lost or goes live unseen ([#854](https://github.com/components-web-app/cwa-nuxt-module/pull/854))
- Deleting a component right after typing in it waits for the save first, so it offers to delete the draft that save made rather than treating the component as live ([#854](https://github.com/components-web-app/cwa-nuxt-module/pull/854))
- Signing out first sends what was just typed and waits for it, for up to 10 seconds, so the last edits are saved before the session ends ([#854](https://github.com/components-web-app/cwa-nuxt-module/pull/854))
- A failed save from an editor the site's server saves now raises the failed-save toast, with Retry and Reset, when the bar shows another component or edit mode ends ([#854](https://github.com/components-web-app/cwa-nuxt-module/pull/854))
- The script policy allows only the inline scripts Nuxt and its modules add to the page ([#854](https://github.com/components-web-app/cwa-nuxt-module/pull/854))

## [2.0.0-alpha.88] - 2026-12-22

### Fixed

- The visitor's cookie is sent only to the API's own origin, whatever form a request's address takes, from the server fetches of both `CwaFetch` and `createCwaServerFetch` ([#851](https://github.com/components-web-app/cwa-nuxt-module/pull/851))
- A field in a conflict also looks read-only and refuses changes through its other controls: Number's step buttons and keys, Segmented, the secret's Replace, Remove and Keep current, and both date pickers' calendars ([#851](https://github.com/components-web-app/cwa-nuxt-module/pull/851), [#850](https://github.com/components-web-app/cwa-nuxt-module/issues/850))
- A Publish whose draft another admin's publish removed while it was being sent still compares the current draft with what the admin had ([#851](https://github.com/components-web-app/cwa-nuxt-module/pull/851))
- A hook a request passes as `undefined` no longer replaces the fetch's own ([#851](https://github.com/components-web-app/cwa-nuxt-module/pull/851))
- A failed Keep mine of a field saver says "Your version could not be saved." instead of the request's error ([#851](https://github.com/components-web-app/cwa-nuxt-module/pull/851))

## [2.0.0-alpha.87] - 2026-12-22

### Changed

- A field holding a conflict is read-only until Use theirs or Keep mine is chosen, so nothing typed is lost or saved unread ([#848](https://github.com/components-web-app/cwa-nuxt-module/pull/848)).

### Fixed

- When another admin publishes a draft you have selected, your selection follows to the live component even if you saved after the version they published, and that newer save goes to a new draft ([#849](https://github.com/components-web-app/cwa-nuxt-module/pull/849)).

## [2.0.0-alpha.86] - 2026-12-22

### Fixed

- History: when a component's oldest kept entry is a publish, its oldest step is the version that went live, marked Published, instead of the content from before the publish ([#844](https://github.com/components-web-app/cwa-nuxt-module/pull/844), [#842](https://github.com/components-web-app/cwa-nuxt-module/issues/842))
- A hook passed with one request to `$cwa.cwaFetch.fetch` or `createCwaServerFetch` runs beside the module's own instead of replacing it, so an IRI under a prefixed API no longer has its prefix doubled, and `createCwaServerFetch` sends its cookie only to the API's own origin [#845](https://github.com/components-web-app/cwa-nuxt-module/pull/845) ([#843](https://github.com/components-web-app/cwa-nuxt-module/issues/843))
- A Publish sent to a draft someone else published no longer publishes their newer draft unseen: each field they changed shows Use theirs / Keep mine, and the next Publish publishes what you chose [#846](https://github.com/components-web-app/cwa-nuxt-module/pull/846)
- Keep mine on an editor whose server save fails shows the field as not saved with Retry, instead of an unhandled rejection [#846](https://github.com/components-web-app/cwa-nuxt-module/pull/846)

## [2.0.0-alpha.85] - 2026-12-22

### Fixed

- Republishes 2.0.0-alpha.84, whose release was stopped by a browser test recorded before publishes stopped being History steps ([b49f0090](https://github.com/components-web-app/cwa-nuxt-module/commit/b49f0090cc0b5d4dbe012887ce34fbc0fab8b619))

## [2.0.0-alpha.84] - 2026-12-22

### Fixed

- `runtimeConfig.cwa` in `nuxt.config` again takes only the keys an app sets, which the named `CwaRuntimeConfig` of 2.0.0-alpha.83 (never published) refused ([d2e440d7](https://github.com/components-web-app/cwa-nuxt-module/commit/d2e440d7c60910d68c58a66e312e37336b29c8b0))

## [2.0.0-alpha.83] - 2026-12-22

### Added

- A component's History tab and Site settings' History can restore the version from before a change, so content whose history starts with an edit (fixtures, or older than the history keeps) can be put back; publishes are a Published marker, not versions of their own, and a restore of the earlier version reads "Restored from before <date>"; needs api-components-bundle 2.0.0-alpha.82 [#840](https://github.com/components-web-app/cwa-nuxt-module/pull/840)
- `CwaRuntimeConfig` names the type of the private `runtimeConfig.cwa`, so another package can add its own keys to it with `declare module '@cwa/nuxt'` ([#841](https://github.com/components-web-app/cwa-nuxt-module/pull/841))

### Changed

- Pressing Publish while a field holds a failed save or an unanswered conflict opens that field's Use theirs / Keep mine or Retry / Reset, as clicking the bar status does, instead of doing nothing [#839](https://github.com/components-web-app/cwa-nuxt-module/pull/839)

### Fixed

- A Publish or field save to a draft someone else published or deleted before your page's live updates connected is sent to the component's current draft instead of failing with a 404 [#837](https://github.com/components-web-app/cwa-nuxt-module/pull/837)

## [2.0.0-alpha.82] - 2026-12-22

### Added

- A field saved by the site's server (`useCwaFieldSaver`) gets the module's own Use theirs / Keep mine prompt when its stored version changes from outside while you have typing not saved yet, through `conflict()`, `resolved()` and `remoteChange` [#838](https://github.com/components-web-app/cwa-nuxt-module/pull/838)

## [2.0.0-alpha.81] - 2026-12-22

### Fixed

- After you publish, a field saved by the site's server (`useCwaFieldSaver`) can be edited again once someone else's typing makes a new draft: the selection moves to that draft, as it does after your own save [#835](https://github.com/components-web-app/cwa-nuxt-module/pull/835)

## [2.0.0-alpha.80] - 2026-12-22

### Fixed

- When another admin publishes the draft you are typing in, it stays selected as the live component, so your editor keeps its focus and what you type next is kept [#834](https://github.com/components-web-app/cwa-nuxt-module/pull/834)

## [2.0.0-alpha.79] - 2026-12-22

### Fixed

- A field saved by the site's server (`useCwaFieldSaver`) no longer shows Saving… for good when its editor has no IRI for a moment, as when the server's first save makes the draft [#833](https://github.com/components-web-app/cwa-nuxt-module/pull/833)

## [2.0.0-alpha.78] - 2026-12-22

### Added

- `@cwa/nuxt/server`, a typed import of `createCwaServerFetch` for server code, so a package needs no `@ts-expect-error` [#832](https://github.com/components-web-app/cwa-nuxt-module/pull/832)

### Fixed

- `createCwaServerFetch` no longer sends the API's path prefix twice when it fetches an IRI from an API with a path, such as `/_api` [#832](https://github.com/components-web-app/cwa-nuxt-module/pull/832)

## [2.0.0-alpha.77] - 2026-12-21

### Added

- `useCwaFieldSaver`, for an editor whose text the site's server saves: Publish and leaving the page ask that server to save first, and the bar shows the save; and `createCwaServerFetch` for server code to call the API [#831](https://github.com/components-web-app/cwa-nuxt-module/pull/831)

## [2.0.0-alpha.76] - 2026-12-21

### Fixed

- Publish no longer goes ahead when a save of the component fails or a field holds a conflict, so an older version never goes live while the newest typing is unsaved [#830](https://github.com/components-web-app/cwa-nuxt-module/pull/830)
- Letters typed while your own Publish is answered stay on screen and go to a new draft [#829](https://github.com/components-web-app/cwa-nuxt-module/pull/829)
- Letters typed in a live title on the page while its first save makes the draft stay where they were typed; they could jump to the end of the title [#829](https://github.com/components-web-app/cwa-nuxt-module/pull/829)
- Text being typed on a draft is kept, and saved as a new draft, when that draft goes live on schedule or someone else publishes or deletes it [#829](https://github.com/components-web-app/cwa-nuxt-module/pull/829)
- In Firefox, Enter on a link in edit mode opens its menu [#828](https://github.com/components-web-app/cwa-nuxt-module/pull/828)
- In Safari and Firefox, a field partly out of view in the manager bar scrolls into view when it takes the focus [#828](https://github.com/components-web-app/cwa-nuxt-module/pull/828)
- A field keeps what was typed on a draft when the save that made the draft is answered later; a precaution, as nothing was lost in a browser [#827](https://github.com/components-web-app/cwa-nuxt-module/pull/827)

## [2.0.0-alpha.75] - 2026-12-21

### Fixed

- In Safari, placing a clone of a link no longer opens that link [#825](https://github.com/components-web-app/cwa-nuxt-module/pull/825)
- The admin menu opens at once, with a skeleton in place of Data until the API answers, so a slow API no longer hides Sign out [#824](https://github.com/components-web-app/cwa-nuxt-module/pull/824)
- The admin menu's Site and Account headings are readable on a phone, whatever the site's text colour [#824](https://github.com/components-web-app/cwa-nuxt-module/pull/824)

## [2.0.0-alpha.74] - 2026-12-21

### Fixed

- Text typed just before pressing Add, + Draft or Add and publish is no longer lost [#823](https://github.com/components-web-app/cwa-nuxt-module/pull/823)

## [2.0.0-alpha.73] - 2026-12-21

### Added

- `cwa make:component` runs without prompts when given the name and `--type`, with flags for each behaviour, `--json`, `--help` and exit code 2 for a usage error; the API command it prints ends `--no-interaction` [#816](https://github.com/components-web-app/cwa-nuxt-module/pull/816)

### Changed

- Delete confirms: the button says "Permanently delete", or "Move to Trash" when that is where the component goes; "This can't be undone." is bold and red; and text shows under a typed name only when it cannot match [#817](https://github.com/components-web-app/cwa-nuxt-module/pull/817)
- A Copy button's icon becomes a tick once it has copied, or an error sign when it could not [#818](https://github.com/components-web-app/cwa-nuxt-module/pull/818)

### Fixed

- Component groups can be selected in production on a site that doesn't set `vue.compilerOptions.comments`, so components can be added, cloned and moved there; the setting is no longer needed [#819](https://github.com/components-web-app/cwa-nuxt-module/pull/819)
- The History tab no longer says no changes have been kept when the selection moves away and back while an edit creates its draft [#820](https://github.com/components-web-app/cwa-nuxt-module/pull/820)
- Text the API stores in its own form, such as a line break, counts as saved: History shows earlier versions after it, and another admin's later change no longer raises a false conflict [#821](https://github.com/components-web-app/cwa-nuxt-module/pull/821)
- Choosing a draft that was never published in the "Unpublished on this page" list selects it from outside edit mode too, and drafts in the layout say so [#822](https://github.com/components-web-app/cwa-nuxt-module/pull/822)
- On a wide screen Edit and Done sit at the far left of the top bar, with the count of unpublished drafts to their right [#822](https://github.com/components-web-app/cwa-nuxt-module/pull/822)

## [2.0.0-alpha.72] - 2026-12-20

### Added

- The Security log's pages keep their place while new events arrive, and a button above it says how many are new, at once over Mercure or within a minute without it. It needs the API bundle 2.0.0-alpha.79 [#811](https://github.com/components-web-app/cwa-nuxt-module/pull/811)
- The Security log has an Export button, which downloads the events its filters show as a CSV file after your password and code. It needs the API bundle 2.0.0-alpha.79 [#811](https://github.com/components-web-app/cwa-nuxt-module/pull/811)

### Changed

- Site settings' History shows one line per version under its day, as the Security log does, and opens each one, its preview and Restore in place [#811](https://github.com/components-web-app/cwa-nuxt-module/pull/811)

## [2.0.0-alpha.71] - 2026-12-20

### Added

- The Security log has a search, a chart of events and failures over time, lists of each filter's values with how many events they have, and Only this and Hide on an entry's details. It needs the API bundle 2.0.0-alpha.78 [#809](https://github.com/components-web-app/cwa-nuxt-module/pull/809)

### Changed

- The Security log shows one line per event that opens in place, folds repeated failures, has a Raw view, periods and shortcuts, and shows what else happened around an event [#808](https://github.com/components-web-app/cwa-nuxt-module/pull/808)

## [2.0.0-alpha.70] - 2026-12-20

### Added

- Deleting a component moves it to Trash, with Undo; Site settings' Trash tab restores it, puts it in a new place or deletes it for good. Needs bundle 2.0.0-alpha.77 [#807](https://github.com/components-web-app/cwa-nuxt-module/pull/807)

## [2.0.0-alpha.69] - 2026-12-20

### Added

- The manager bar's History tab steps through a component's earlier versions, shows each one on the page and in its tabs without changing anything, and restores the one you choose [#646](https://github.com/components-web-app/cwa-nuxt-module/issues/646) [#805](https://github.com/components-web-app/cwa-nuxt-module/pull/805)
- `useCwaResourceModel` and `useCwaResourceUpload` return `readOnly`, true while an earlier version of the component is shown, so an editor can show plain text instead [#805](https://github.com/components-web-app/cwa-nuxt-module/pull/805)

### Changed

- Restoring a component from Site settings' History says how many places use it [#805](https://github.com/components-web-app/cwa-nuxt-module/pull/805)

## [2.0.0-alpha.68] - 2026-12-20

### Added

- A 404 page opens by itself for an editor when a page is created at, or moved to, its address, and shows a visitor the outdated notice once that page is live [#801](https://github.com/components-web-app/cwa-nuxt-module/pull/801)

### Fixed

- Adding or removing a draft on a live page no longer tells visitors that their content is outdated [#802](https://github.com/components-web-app/cwa-nuxt-module/pull/802)
- Change history says earlier files aren't kept when a version's file can't be restored, not that it was too large, and three more refusals for an editor who can't publish are said in plain words [#803](https://github.com/components-web-app/cwa-nuxt-module/pull/803)
- Components another editor or an assistant adds to the page on screen appear without a reload, with the groups inside them, and a visitor's Update shows them [#801](https://github.com/components-web-app/cwa-nuxt-module/pull/801)
- A new page no longer tells visitors on every other page of its layout that their content is outdated [#801](https://github.com/components-web-app/cwa-nuxt-module/pull/801)
- Rich text with badly nested tags is cleaned faster [#800](https://github.com/components-web-app/cwa-nuxt-module/pull/800)
- The readiness check and the page cache warm answer `private, no-store`, so a shared cache never hands one request's answer to another [#799](https://github.com/components-web-app/cwa-nuxt-module/pull/799)
- The error page shows a development error's message as text, never as HTML [#799](https://github.com/components-web-app/cwa-nuxt-module/pull/799)
- Site settings and the Dashboard's "Needs attention" load on a site that refuses requests without its own cookie: reading the settings now sends cookies, as saving them does [#798](https://github.com/components-web-app/cwa-nuxt-module/pull/798)

## [2.0.0-alpha.67] - 2026-12-19

### Fixed

- Two pages rendered on the server at the same moment no longer mix up their scheduled go-live dates or fail with an error [#797](https://github.com/components-web-app/cwa-nuxt-module/pull/797)

## [2.0.0-alpha.66] - 2026-12-19

### Added

- An extension's admin pages and page-data lists take an optional `position`, a whole number, to set their order in its area's menu and tabs, so a page-data list can sit before an admin page [#792](https://github.com/components-web-app/cwa-nuxt-module/pull/792)

### Changed

- `CwaUiDataTable` centres every cell in its row, so text lines up with a button or select beside it; `align-top` keeps cells at the top, for a table whose text wraps [#794](https://github.com/components-web-app/cwa-nuxt-module/pull/794)

### Fixed

- A message shown while a dialog is open, such as a refused action's error, is no longer hidden behind the dialog, and pressing it no longer closes the dialog [#793](https://github.com/components-web-app/cwa-nuxt-module/pull/793)

## [2.0.0-alpha.65] - 2026-12-19

### Fixed

- On a phone, pressing a button that moves from a manager bar field to other text, such as Apply in a link form, Edit on page or a searchable select's arrow, no longer closes the keyboard and opens it again [#789](https://github.com/components-web-app/cwa-nuxt-module/pull/789)
- On a phone, Edit on page brings the cursor into view above the manager bar, instead of leaving it behind the bar in a long text [#789](https://github.com/components-web-app/cwa-nuxt-module/pull/789)
- With no on-screen keyboard, as on a desktop or a tablet, clicking text near the bottom of the page no longer leaves its cursor behind the manager bar, or without a cursor when the bar came up first [#790](https://github.com/components-web-app/cwa-nuxt-module/pull/790)

## [2.0.0-alpha.63] - 2026-12-19

The status and role filters need api-components-bundle 2.0.0-alpha.73.

### Added

- An extension's admin pages and page-data lists can share a `group`: each group is a link in a menu down the left, or in a section picker on a narrow screen, with its pages as tabs [#786](https://github.com/components-web-app/cwa-nuxt-module/pull/786)
- An extension's `counts` file returns a live number for each of its admin pages, shown on the page's tab and added up on its group's link [#786](https://github.com/components-web-app/cwa-nuxt-module/pull/786)
- Pages and page data filter by status, and Users by status and role, with Clear filters beside them; each shows only when the API supports it [#787](https://github.com/components-web-app/cwa-nuxt-module/pull/787)
- `CwaAdminList` has `choices` for single-choice filters kept in the address, and `CwaUiSelect` has `highlight-chosen`, which turns it blue while something is chosen [#787](https://github.com/components-web-app/cwa-nuxt-module/pull/787)
- In edit mode with nothing selected, the top bar says "Select a component to edit" [#784](https://github.com/components-web-app/cwa-nuxt-module/pull/784)

### Fixed

- On a phone, tapping text in the component already selected no longer scrolls the page, and Edit in a link's menu no longer jumps to the top of the text and back [#788](https://github.com/components-web-app/cwa-nuxt-module/pull/788)
- On a phone, tapping text near the bottom of the page puts the cursor in it even when its editor is slow to load [#788](https://github.com/components-web-app/cwa-nuxt-module/pull/788)
- Clicking or tapping a link in text you are editing puts the cursor in it, instead of opening the Edit / Visit menu and closing the editor [#785](https://github.com/components-web-app/cwa-nuxt-module/pull/785)

## [2.0.0-alpha.62] - 2026-12-18

Use this release in place of 2.0.0-alpha.61, whose phone editing could scroll tapped text off the screen.

### Fixed

- On a phone, tapping a title or other single-line text no longer scrolls it off the top of the screen with no keyboard, as it did in 2.0.0-alpha.61 [#782](https://github.com/components-web-app/cwa-nuxt-module/pull/782)
- On a phone, Publish and the manager bar's other buttons work on the first press while you are typing [#783](https://github.com/components-web-app/cwa-nuxt-module/pull/783)

## [2.0.0-alpha.61] - 2026-12-18

Needs api-components-bundle 2.0.0-alpha.72 for sorting by updated date, route and page count: with an older one those column headers can't be clicked.

### Added

- `CwaUiPeriodPicker` chooses the dates a report covers: a day, week, month, quarter or year, the one before or after, a quick choice or any range [#780](https://github.com/components-web-app/cwa-nuxt-module/pull/780)
- `useCwaPeriods()` gives the period around a day, the one before or after it, and its name, as the picker works them out [#780](https://github.com/components-web-app/cwa-nuxt-module/pull/780)
- `CwaUiDatePicker` has a `clearable` option, a Clear button beside an optional date [#780](https://github.com/components-web-app/cwa-nuxt-module/pull/780)
- `CwaUiItemStepper` moves an open item to the one before or after it (‹ 3 of 24 ›), asking first when it has unsaved changes [#780](https://github.com/components-web-app/cwa-nuxt-module/pull/780)
- `CwaUiStat` has a `trend` slot for an app's own small chart [#780](https://github.com/components-web-app/cwa-nuxt-module/pull/780)
- `CwaUiSectionGrid` lays `CwaUiFormSection`s out in up to three columns, each spanning as many columns or rows as it asks [#780](https://github.com/components-web-app/cwa-nuxt-module/pull/780)
- `useCwaManagerPanel(shown, { title, component, props })` lets a component cover the manager bar's tabs with its own controls while its ref is true; the bar keeps its height, status and Publish, and the panel closes when another component is selected or its opener unmounts. `useCwaManagerPanelView(shown, title)` opens a view inside it, with Back [#781](https://github.com/components-web-app/cwa-nuxt-module/pull/781)
- `useCwaScreen()` gives reactive, mobile-first flags, `mobile`, `tablet`, `desktop`, `widescreen` and `touch`, which never cause a hydration mismatch [#781](https://github.com/components-web-app/cwa-nuxt-module/pull/781)
- `CwaUiButton` takes `pressed` for a toggle button such as Bold, and there is a `CwaUiIconArrowLeftIcon` [#781](https://github.com/components-web-app/cwa-nuxt-module/pull/781)

### Changed

- On a phone, one tap on a page's text opens the keyboard with the cursor where you tapped, and moving to another component scrolls smoothly when no keyboard opens [#781](https://github.com/components-web-app/cwa-nuxt-module/pull/781)
- A draft's status in the manager bar is orange, as its dot on the page is, not grey [#781](https://github.com/components-web-app/cwa-nuxt-module/pull/781)
- **Breaking:** `CwaAdminList` sorts by its column headers: `order-options` is gone; name a column's API field with `sort` and the list's opening order with `default-order`, which is sent to the API [#780](https://github.com/components-web-app/cwa-nuxt-module/pull/780)
- **Breaking:** `CwaUiFormSection` on a page puts its title above a dark container whose rows are divided by lines, padding each row itself; mark a list or table inside it `data-cwa-flush` [#780](https://github.com/components-web-app/cwa-nuxt-module/pull/780)
- Admin tables have a header bar, dark rows and columns as wide as their content, and a row that only opens ends with a chevron; "Dynamic" pages are now called "Template" [#780](https://github.com/components-web-app/cwa-nuxt-module/pull/780)
- Site settings and My profile have their menu down the left, Cancel and Save are always shown, and the Dashboard has new cards [#780](https://github.com/components-web-app/cwa-nuxt-module/pull/780)
- The calendar's chosen days are blue and square, as every other choice in the admin [#780](https://github.com/components-web-app/cwa-nuxt-module/pull/780)

### Fixed

- A manager bar row whose contents change shows or hides its scroll arrows at once, not only when the bar is resized [#781](https://github.com/components-web-app/cwa-nuxt-module/pull/781)

## [2.0.0-alpha.60] - 2026-12-18

### Added

- `$cwa.resources.isNewResource(iri)` is true for the component being added, and `$cwa.resources.getResourceTypeFromIri(iri)` gives an IRI's type to compare with `CwaResourceTypes`, now an auto-import, so an app or package needs no internal import for either [#779](https://github.com/components-web-app/cwa-nuxt-module/pull/779)

## [2.0.0-alpha.59] - 2026-12-18

### Changed

- On a phone in edit mode, iOS now scrolls the page to the caret itself: the manager bar fades out while the keyboard and page move and comes back once they settle, the page is scrolled once beforehand so the text lands where iOS centres it, the strip between the bar and Safari's keyboard bar takes the bar's colour, the bar appears without sliding so Safari's toolbar tint arrives with it, and a component selected by a tap no longer scrolls itself into view [#778](https://github.com/components-web-app/cwa-nuxt-module/pull/778)
- On a phone the admin header slides away while the manager bar is open, leaving the page where it is, and the bar has a handle across its top to drag it down, which clears the selection; the bar fades out while the keyboard closes [#778](https://github.com/components-web-app/cwa-nuxt-module/pull/778)
- On a phone, edit slide-overs (page, page data, layout, user) slide in from the right and out again, as they do on a wider screen, instead of appearing and vanishing [#778](https://github.com/components-web-app/cwa-nuxt-module/pull/778)
- On a phone the top bar reads menu, page settings, status icons, then Edit or Done flush to the right edge, with an orange count of the page's unpublished drafts (and a component not added yet) beside it, which lists them and selects the one chosen; the menu opens as a slide-over from the left; in edit mode the page-type colour tints the top bar [#778](https://github.com/components-web-app/cwa-nuxt-module/pull/778)

### Fixed

- A scheduled draft whose go-live is more than about 25 days away no longer makes the page re-check it every few milliseconds: a browser timer cannot wait longer, so it now waits the longest it can and checks again [#776](https://github.com/components-web-app/cwa-nuxt-module/pull/776)
- A page rendered on the server times its scheduled drafts by the server's clock: it re-reads them once in the background after loading to learn that clock, where before it used the device's clock until another request answered [#776](https://github.com/components-web-app/cwa-nuxt-module/pull/776)
- Corrected in the 2.0.0-alpha.57 and 2.0.0-alpha.58 notes: the bundle command is `cwa:api:prefix-page-ui-components`, and the composable file renames, the `CwaResourceUploadOptions` rename, the stored `uiComponent` prefix and the dropped `defineOgImage` stand-in are marked breaking [#776](https://github.com/components-web-app/cwa-nuxt-module/pull/776)

## [2.0.0-alpha.58] - 2026-12-17

Needs api-components-bundle 2.0.0-alpha.69. Use this release in place of 2.0.0-alpha.57, whose moved composable paths broke apps and themes.

### Breaking

- **Breaking:** composable files renamed since 2.0.0-alpha.56, for an app importing them by path rather than through auto-imports: `login` → `cwa-login`, `forgot-password` → `cwa-forgot-password`, `reset-password` → `cwa-reset-password`, `useCwaAccount` → `cwa-account`, `useCwaChangeEmail` → `cwa-change-email`, `useCwaChangePassword` → `cwa-change-password`, `useCwaResendVerifyEmail` → `cwa-resend-verify-email`, `useCwaVerifyEmail` → `cwa-verify-email`, `useCwaResourceRoute` → `cwa-resource-route`, `useCwaSiteConfig` → `cwa-site-config`, and `cwa-file`'s types are in `cwa-file-types` [#775](https://github.com/components-web-app/cwa-nuxt-module/pull/775)

### Fixed

- The public composables are at `#cwa/composables/<name>` again (`#cwa/composables/cwa-resource` for `IriProp`, `cwa-collection-pagination`, `cwa-query-bound-model`): 2.0.0-alpha.57 moved them into `composables/public/` without saying so, which broke every app and theme importing them. Internal composables are in `composables/internal/` [#775](https://github.com/components-web-app/cwa-nuxt-module/pull/775)

## [2.0.0-alpha.57] - 2026-12-17

Needs api-components-bundle 2.0.0-alpha.69. A site whose API is on another origin needs the template release after 2.0.0-alpha.68 (its CORS exposes `Date` and `Age`) for scheduled drafts to go live on screen.

### Breaking

- `$cwa.siteConfig.purgeHttpCache` must be given a body: `{ all: true }` purges everything, as Purge all cached data now sends, else paths or tags (needs api-components-bundle 2.0.0-alpha.69) [#760](https://github.com/components-web-app/cwa-nuxt-module/pull/760)
- The orphan reports read the bundle's health check endpoints (`/_/content_health`, `/_/uploadable_health`), and the unknown files hint names `health_check.uploadable.excluded_paths` (needs api-components-bundle 2.0.0-alpha.69) [#760](https://github.com/components-web-app/cwa-nuxt-module/pull/760)

### Added

- A scheduled draft goes live on screen at its time, without a reload: visitors get the update notice and editors see it in place, timed by the server's clock; a cross-origin API must expose `Date` and `Age` in CORS (template release after 2.0.0-alpha.68) [#774](https://github.com/components-web-app/cwa-nuxt-module/pull/774)
- `CwaAdminList` takes `searchFields`, `headTitle` and a `fetchUrl` that may come later, emits `loaded`, announces one item with `singularNoun`, and shows its `back` slot above its own heading outside an area; the built-in Layouts, Pages, Users and Data lists are built on it (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))

### Changed

- Schedule closes the manager bar and puts focus on the component, as Publish now does [#767](https://github.com/components-web-app/cwa-nuxt-module/pull/767)
- In edit mode a scheduled draft's dot is blue, like the clock icon, where an unscheduled draft's stays orange [#768](https://github.com/components-web-app/cwa-nuxt-module/pull/768)
- Dependencies move to their latest versions, including `nuxt-og-image` `^7.4.1` (needed with satori 0.65) and the newer Nuxt SEO modules, and `semver` 6 is raised to 6.3.2 for GHSA-rfgr-cjwv-66j6; reka-ui stays `~2.11.0` [#761](https://github.com/components-web-app/cwa-nuxt-module/pull/761)
- reka-ui moves to `^2.12.0`, which loads popover, tooltip and hover-card content on first open; the resource stack's opening fade stays on its panel [#762](https://github.com/components-web-app/cwa-nuxt-module/pull/762)
- **Breaking:** `useCwaResourceUpload(iri, { field, label, imageDownscale })` takes an options object in place of its positional filename and label, and its options type `CwaResourceUploadOps` is now `CwaResourceUploadOptions` (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- **Breaking:** without nuxt-og-image, apps no longer get an empty `defineOgImage` auto-import, so an app calling it must install nuxt-og-image or drop the call; the module's page uses its own private stand-in (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- Component descriptions' Markdown is read with `markdown-it`, a new dependency, at build time only; nothing reaches the browser (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- Every admin control's keyboard focus ring comes from one shared look (`core/ui/focus-ring.ts`); the error page, presence, usage badge and menu button rings now match the kit, and a ring with no offset now sits inside its control (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- Tab strips share one arrow, Home and End key handler (`core/ui/tab-keys.ts`), and the admin's screen reader announcements one hidden live region (`core/ui/LiveRegion.vue`); the manager bar's region is now a `status` like the others (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- Every kit popover is one `PopoverSurface` (its gap, edge padding, look, motion and staying open beside its trigger), and menus and selects share one placement; the presence list and the language popover now have the kit's panel look, and the presence list keeps 8px from the window's edges (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- Only the module options the app reads at runtime reach the browser: `sitemapCache`, the page cache's timings and other server or build settings no longer ship in the visitor entry, and `sitemapCache` is private runtime config, so `NUXT_CWA_SITEMAP_CACHE_SHARED_MAX_AGE` and `NUXT_CWA_SITEMAP_CACHE_STALE_WHILE_REVALIDATE` override it (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- `useCwaAdminItem` takes the typed `CwaAdminItemOptions` (`createEndpoint`, `emit`, `resourceType`, `defaultResource`, `endpoint`) and no longer accepts the internal item page options; its `actionRunning` is read-only (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- `$cwa.auth.onSessionEnd` keeps every handler and returns a function that removes it, and `$cwa.cwaFetch.writeHeaders` and an assignable `$cwa.admin.visitPath` are gone (`cwaFetch.setWriteHeader`, `admin.allowVisit`) (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- `useCwaResourceModel` no longer returns `localValueWithIri`; read a field through `model` (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- `CwaUiSelect`, `CwaUiMultiSelect`, `CwaUiResourceSearch` and `CwaUiMenu` open 5px from their trigger, as every other popover does (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- The module's setup is split by feature into `src/build/` (routes, components, templates, server, bundle), each part specced on its own; nothing an app sees changes (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))

### Fixed

- A Link URL that fails its check shows as an error on its field, bar status, tab and outline after blur or Enter, and Publish is disabled until it is fixed, a press going to the field [#765](https://github.com/components-web-app/cwa-nuxt-module/pull/765)
- In edit mode, links on an app page with no CWA page or layout work as on an admin page, instead of opening the link menu [#766](https://github.com/components-web-app/cwa-nuxt-module/pull/766), [#537](https://github.com/components-web-app/cwa-nuxt-module/issues/537)
- The date picker's calendar button is a full hit target on a touch screen [#769](https://github.com/components-web-app/cwa-nuxt-module/pull/769)
- The security log reads a username as a deleted user only for the API's own pseudonym (`deleted-user-` and 16 hex digits, or `forgotten-user`), as the change history already did (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- The development error for a kit control given `field` outside a tab names what to use instead, `CwaUiManagerTab`, `CwaUiDialog`, `:model` or `v-model`, not a `CwaUiFormGroup` that does not exist (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- `CwaResource`'s `_metadata.publishable.publishedAt` is typed `string | null` and optional, as the API sends a draft's (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- `cwa.pagesDepth` is honoured again: it was dropped before the CWA page routes were generated, so every app got 4 (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- The manager bar's ⋮ is a full tap target on a touch screen, reaching the bar's edges [#771](https://github.com/components-web-app/cwa-nuxt-module/pull/771)
- The Link field's error lists every address it accepts: a page address starting /, https://, #section, mailto: or tel: [#759](https://github.com/components-web-app/cwa-nuxt-module/pull/759)
- Two-factor setup's Remind button is described by "You can only do this once", so someone who tabs straight to it hears it [#758](https://github.com/components-web-app/cwa-nuxt-module/pull/758)
- A typed link may be a `#section`, `mailto:` or `tel:` address, up to 2048 characters, as the bundle's link field accepts; `CwaLink` with no address shows its content with no link, and `mailto:` and `tel:` links open in place, never a blank tab (needs api-components-bundle 2.0.0-alpha.68) [#757](https://github.com/components-web-app/cwa-nuxt-module/pull/757)

### Removed

- `CwaUiKitLooks`, `CwaComponentGroupUtilEvents`, `CwaComponentGroupUtilPositions` and `CwaComponentGroupUtilSynchronizer`, TypeScript helpers that were registered as global components by mistake; only `.vue` files in the module's component folders are registered now (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- The resource manager's internal parts are no longer global components: `CwaAdminResourceManagerCloneHighlight`, `…ComponentFocus`, `…DraftMarkers`, `…HoverOutline`, `…MoveHandle`, `…PageFieldSettings`, `…PeerOutlines`, `…SharedInstancesHighlight`, `…CtaComponentUsageBadge`, `…CtaCurrentResourceCta`, `…CtaNewResourceCta` and `…CtaButton` (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- **Breaking:** `CwaAuthLoginPage` is no longer a global component. Use `<CwaSignIn />` for the whole sign-in, or your own form with `useCwaLogin`; `CwaAuthTwoFactorPage` and `CwaAuthTwoFactorSetupPage` stay public for its code and setup steps (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- `CwaUiAlertInfo`, `CwaUiAlertWarning` and `CwaUiIconArrowIcon`; use `<CwaUiAlert tone="info">` or `<CwaUiAlert tone="warning">` (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- **Breaking:** a page `uiComponent` stored without the `CwaPage` prefix no longer selects its option in the page dialog: run the bundle's `bin/console cwa:api:prefix-page-ui-components` once to store every page's full name (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))
- `/_cwa/readiness` no longer names a 404 from the API's `/_/health` as an API without a health endpoint: it is ready like any other 4xx (architecture review, [#773](https://github.com/components-web-app/cwa-nuxt-module/pull/773))

## [2.0.0-alpha.56] - 2026-12-14

Needs api-components-bundle 2.0.0-alpha.67.

### Added

- The script policy adds a random nonce to its header, never to the page, so a script an edge adds later (Cloudflare's JavaScript Detections) can run; on by default, `cwa.csp.edgeNonce: false` turns it off. `cwa.csp.reportOnly: true` sends the policy as `Content-Security-Policy-Report-Only`, to see what it would block without blocking it [#756](https://github.com/components-web-app/cwa-nuxt-module/pull/756), [#755](https://github.com/components-web-app/cwa-nuxt-module/issues/755)
- Two-factor setup's skip reads "Remind me in 7 days", and when the API allows only one skip it says "You can only do this once" under it (needs api-components-bundle's `setupSkipDeadlineEnforced`, #733) [#754](https://github.com/components-web-app/cwa-nuxt-module/pull/754)

### Changed

- The script policy counts only the script elements a browser runs, read with an HTML tokenizer, and also sends `object-src 'none'` and `base-uri 'self'` [#749](https://github.com/components-web-app/cwa-nuxt-module/pull/749)

### Removed

- `CwaUiInlineEdit`, deprecated in 2.0.0-alpha.55: use `CwaUiInlineText` [#752](https://github.com/components-web-app/cwa-nuxt-module/pull/752)

### Fixed

- In edit mode a component whose root element is a paragraph is now a named group, so screen readers read its name, and a list that has loaded one item announces it in the singular ("1 user", not "1 users") [#753](https://github.com/components-web-app/cwa-nuxt-module/pull/753), [#751](https://github.com/components-web-app/cwa-nuxt-module/issues/751)
- Keyboard focus no longer falls to the top of the page when Cancel closes the authenticator app's QR code form in My profile (it goes back to the button that opened it) or when a two-factor code step locks, at sign-in or in a step-up (it goes to the message that replaces the code field) [#748](https://github.com/components-web-app/cwa-nuxt-module/pull/748), [#746](https://github.com/components-web-app/cwa-nuxt-module/issues/746)
- The login page reached from the page that allows an assistant no longer mounts twice, which lost anything typed, or filled in by a password manager, before the site's layout had loaded: a layout given by a route rule now loads before the navigation, as one named in page meta does [#750](https://github.com/components-web-app/cwa-nuxt-module/pull/750)

## [2.0.0-alpha.55] - 2026-12-14

Needs api-components-bundle 2.0.0-alpha.66.

### Added

- A session the API ends for its maximum length locks with its own words and keeps the page; the admin is warned ten minutes before `/me`'s `sessionEndsAt` and can sign in again early to start a new session (needs api-components-bundle's `sessionEndsAt`), and the security log words `access_denied` under a new Access group [#733](https://github.com/components-web-app/cwa-nuxt-module/pull/733)
- Production pages send a strict `Content-Security-Policy: script-src 'self'` with a SHA-256 hash of each inline script they run, so a cached page's policy still matches it; `cwa.csp.scriptSrc` adds a site's own script sources and `cwa.csp: false` turns it off [#734](https://github.com/components-web-app/cwa-nuxt-module/pull/734), [#732](https://github.com/components-web-app/cwa-nuxt-module/issues/732)
- `CwaUiLanguagePopover` lets an author mark a passage's language and direction in rich text, searching common languages by name or code or typing any language tag; the playground's reference editor has a Language button that uses it [#729](https://github.com/components-web-app/cwa-nuxt-module/pull/729), [#728](https://github.com/components-web-app/cwa-nuxt-module/issues/728)

### Changed

- `CwaUiBackgroundParticles` and `CwaUiImageSlots` are internal and no longer global components: the first is only the error page's background, the second only the kit's image row [#731](https://github.com/components-web-app/cwa-nuxt-module/pull/731)
- Rich text keeps `lang` and `dir` on any allowed tag, so text in another language or writing direction is announced and laid out correctly; a value that isn't a language tag or `ltr`, `rtl` or `auto` is dropped, as api-components-bundle#721 does [#727](https://github.com/components-web-app/cwa-nuxt-module/pull/727), [#726](https://github.com/components-web-app/cwa-nuxt-module/issues/726)
- The rich-text allow-list matches api-components-bundle's: `title` on every allowed tag, `ol type` (1, a, A, i or I), `colgroup`/`col` with a numeric `span`, and base64 PNG, JPEG, GIF, WebP or AVIF `data:` images in `img src` (never SVG, never in a link) [#723](https://github.com/components-web-app/cwa-nuxt-module/pull/723)

### Deprecated

- `CwaUiInlineEdit`: use `CwaUiInlineText`, which renders the editor in edit mode. It warns once in development and will be removed in the next alpha without further warning [#731](https://github.com/components-web-app/cwa-nuxt-module/pull/731)

### Fixed

- Restoring a version from the change history updates the page in the tab that restored it, positions, page data and routes included: the restore is sent without this tab's client id, so its live updates are applied here as they arrive [#736](https://github.com/components-web-app/cwa-nuxt-module/pull/736)
- In edit mode, **Skip to content** moves focus to the page again, instead of opening the link menu off screen [#725](https://github.com/components-web-app/cwa-nuxt-module/pull/725), [#714](https://github.com/components-web-app/cwa-nuxt-module/issues/714)
- Focus follows each two-factor step, in My profile and when signing in, instead of falling to the top of the page [#725](https://github.com/components-web-app/cwa-nuxt-module/pull/725), [#715](https://github.com/components-web-app/cwa-nuxt-module/issues/715)
- The date range field's name includes the dates it shows, so a screen reader reads "Dates, Any dates" [#725](https://github.com/components-web-app/cwa-nuxt-module/pull/725), [#716](https://github.com/components-web-app/cwa-nuxt-module/issues/716)

## [2.0.0-alpha.54] - 2026-12-11

Needs api-components-bundle 2.0.0-alpha.63.

### Added

- Site settings › Idle sign-out: **Applies to**, the roles the idle timeout covers (`idleTimeoutRoles`), set by user admins; needs api-components-bundle 2.0.0-alpha.63 [#718](https://github.com/components-web-app/cwa-nuxt-module/pull/718)
- `CwaUiInlineText`: text edited on the page, shown as plain text outside edit mode and kept on screen until its editor has loaded, so pressing Edit never empties a component; it replaces the `LazyCwaUiInlineEdit` `v-if`/`v-else` pattern, and the editor now loads in the background for anyone who can edit [#717](https://github.com/components-web-app/cwa-nuxt-module/pull/717), [#713](https://github.com/components-web-app/cwa-nuxt-module/issues/713)

### Changed

- Skipping two-factor setup is set by user admins, not super admins, and hidden from anyone else, as api-components-bundle 2.0.0-alpha.63 requires [#718](https://github.com/components-web-app/cwa-nuxt-module/pull/718)

### Fixed

- Signing out first cancels the page reads the tab still has waiting, which the API would otherwise run before it; a busy sign-out (a 502, 503 or 504, or no answer) is tried twice more, 1 s and then 2 s later; if it still fails, an error toast says you're still signed in, with Try again [#721](https://github.com/components-web-app/cwa-nuxt-module/pull/721), [#706](https://github.com/components-web-app/cwa-nuxt-module/issues/706)
- With the on-screen keyboard up (iOS 26's floating keyboard bar), the manager bar and phone sheets run down behind the keyboard so the whole bar shows above it, and text typed into on the page in edit mode moves up from the keyboard's edge [#712](https://github.com/components-web-app/cwa-nuxt-module/pull/712)

## [2.0.0-alpha.53] - 2026-12-11

Needs api-components-bundle 2.0.0-alpha.62, and its migration (one user column).

### Added

- Setting up two-factor sign-in, on the sign-in page, in a session that must set it up and in My profile, opens on "Protect your account" naming the site and, when the site and browser offer both, a choice of cards with the passkey first and recommended, or an authenticator app; either ends on the recovery codes; someone with only a passkey can add an authenticator app in My profile, and can't remove their only passkey. Needs api-components-bundle 2.0.0-alpha.62 ([705b15a1](https://github.com/components-web-app/cwa-nuxt-module/commit/705b15a1158334da7228a27a4b39198905b2c9ba), [265ee34d](https://github.com/components-web-app/cwa-nuxt-module/commit/265ee34d1d65f44e14afb61ec674fa04f76c2bb1), [4ca4286f](https://github.com/components-web-app/cwa-nuxt-module/commit/4ca4286f9edd90ad7e174d5abb6d998febf3dc49)).
- Someone who must set up two-factor sign-in can skip it for now when the site allows, and is told in My profile while a skip lasts; a super admin sets how long a skip lasts, or turns skipping off, in Site settings. Needs api-components-bundle 2.0.0-alpha.62 ([37e08c7e](https://github.com/components-web-app/cwa-nuxt-module/commit/37e08c7eea71330967d7f9bbab97ed8879f9e831), [#703](https://github.com/components-web-app/cwa-nuxt-module/pull/703))
- `cwa.admin.startInEditMode`: a signed-in editor opens site pages in edit mode, until they turn it off ([a45e15ad](https://github.com/components-web-app/cwa-nuxt-module/commit/a45e15ad05677025bf0094876873d2b7d03be1d3)).

### Changed

- "Still there?" no longer says nothing is saved: it says, as the sign-in cover does, that the page stays and changes not saved yet are saved once you sign in again ([b13c07aa](https://github.com/components-web-app/cwa-nuxt-module/commit/b13c07aa0987f5c547596da7c8aadd669f7122b3)).

### Fixed

- Add a component: picking a component shows its details at once, never an empty body while they slide in ([8f1f683c](https://github.com/components-web-app/cwa-nuxt-module/commit/8f1f683c8a43cb0edea0f9a6c1d0e527489aefd2), [#709](https://github.com/components-web-app/cwa-nuxt-module/issues/709)).
- An image uploaded before Add shows on the page as soon as it is ready, not only once the component is added; its preview is let go on Remove, Replace, Discard and once the uploaded file arrives ([0800b1ac](https://github.com/components-web-app/cwa-nuxt-module/commit/0800b1acba7d42a4e300c84c12af67291029be77), [#708](https://github.com/components-web-app/cwa-nuxt-module/issues/708)).

## [2.0.0-alpha.52] - 2026-12-11

Needs api-components-bundle 2.0.0-alpha.60.

### Changed

- The resource manager's UI tab is named Styles, the word editors look for ([#670](https://github.com/components-web-app/cwa-nuxt-module/issues/670), [591bbd39](https://github.com/components-web-app/cwa-nuxt-module/commit/591bbd393ff6df01911a3ba803ea630df8862629)).
- The playground's TipTap reference keeps a heading's `id` (the pattern rich text allows), so editing no longer drops the ids a page's links point to; apps and themes that ported it add its `HeadingId` extension ([#698](https://github.com/components-web-app/cwa-nuxt-module/pull/698), [d82433f1](https://github.com/components-web-app/cwa-nuxt-module/commit/d82433f162f426479ffb6f41699bffac195cad3e)).
- `v-cwa-html` keeps exactly what api-components-bundle stores: `title` only on links, abbreviations and images, no `type` on lists, no `colgroup` or `col`, and no `data:` images. HTML an app passes in itself loses those ([c9a73d98](https://github.com/components-web-app/cwa-nuxt-module/commit/c9a73d98f11bffb23ef38f06a832cded7e36f32f)).

### Fixed

- Setting up two-factor sign-in on a narrow screen, Copy key stays beside the key when the key wraps, no longer dropping onto a line of its own ([6821efc8](https://github.com/components-web-app/cwa-nuxt-module/commit/6821efc8b3b7d0f853aed4aca296b74e8ee7eb81)).

## [2.0.0-alpha.51] - 2026-12-10

Needs api-components-bundle 2.0.0-alpha.59.

### Changed

- Rich text keeps an `id` on h1–h6 (a letter, then up to 63 letters, digits, `-` or `_`), so a page can link to its headings; needs api-components-bundle 2.0.0-alpha.60 to store it ([2bf743f3](https://github.com/components-web-app/cwa-nuxt-module/commit/2bf743f38469b759621996be111c72222f33d299)).

### Fixed

- After Add or Add and publish the new component goes straight from what you typed to the saved one, with no loading spinner or gap in between ([d00abbb9](https://github.com/components-web-app/cwa-nuxt-module/commit/d00abbb9c21538ef9a56d416c05930a9fab8208e), [#643](https://github.com/components-web-app/cwa-nuxt-module/issues/643)).
- Typing into a component's text on the page shows in the manager bar's field for it as you type, no longer only once the save answers ([#644](https://github.com/components-web-app/cwa-nuxt-module/issues/644), [a3409a2d](https://github.com/components-web-app/cwa-nuxt-module/commit/a3409a2d0cb4f5f39f6a7ede582ffa563378e04f)).
- Entering edit mode on a phone no longer drops a component's text for a few frames: the playground's TipTap reference keeps the read-only HTML on screen until the editor is ready; apps that ported it need the same change, and must take the HTML component and the editor together: an editor that never emits `ready` stays hidden, so the text can't be edited on the page ([#647](https://github.com/components-web-app/cwa-nuxt-module/issues/647), [cff48589](https://github.com/components-web-app/cwa-nuxt-module/commit/cff48589c3819d72942091d8578b9af67166e3ce)).
- Screen readers no longer find an unnamed image beside Done in edit mode (saves are already announced), and a date field's calendar is named after the field, such as "Go live, December 2026", no longer "Event Date" ([#664](https://github.com/components-web-app/cwa-nuxt-module/issues/664), [84a2edff](https://github.com/components-web-app/cwa-nuxt-module/commit/84a2edffd03b78d0c978fc8c65dc501c9a183448)).
- Admin motion, timing and status messages: the Order tab's Move up and Move down say the new position, and only the limit reached is read as the reason; the empty group's + pulses three times, then rests; the move handle's tooltip stays while you hover it; the session warning tells a screen reader the time it really gives; warning toasts stay until closed ([#667](https://github.com/components-web-app/cwa-nuxt-module/issues/667), [fca49c33](https://github.com/components-web-app/cwa-nuxt-module/commit/fca49c33a27814e01cf29aad0bb1ef3b971549cd)).
- On site pages the admin header is a region named Site editor, the manager bar a region named for the selection ("<Name> settings"), and Skip to content moves focus past the header to the page ([#658](https://github.com/components-web-app/cwa-nuxt-module/issues/658), [1ed0772c](https://github.com/components-web-app/cwa-nuxt-module/commit/1ed0772c1ae3a776782c5b2667c6673295d54a03)).
- Confirming "Edit the shared layout?" or "Edit the page?" with nothing selected no longer shows the page undimmed for a moment before the selection is drawn ([#654](https://github.com/components-web-app/cwa-nuxt-module/issues/654), [fc27017d](https://github.com/components-web-app/cwa-nuxt-module/commit/fc27017d48cb0fe85c1b4fc20213bb429bce7393)).
- The add component dialog lists the components at once, no longer showing a spinner while it fetched the API docs again on every open ([#694](https://github.com/components-web-app/cwa-nuxt-module/issues/694), [05ed18ed](https://github.com/components-web-app/cwa-nuxt-module/commit/05ed18eddd8bd09a6dbeecdb56244a260c182277)).

## [2.0.0-alpha.49] - 2026-12-10

Needs api-components-bundle 2.0.0-alpha.59.

### Added

- `useCwaComponent<TData>(props)` types a component's data: `resource.value?.data` has your fields and the CWA fields, and a field your type lacks is an error; untyped calls are unchanged ([#669](https://github.com/components-web-app/cwa-nuxt-module/issues/669), [19b11fc7](https://github.com/components-web-app/cwa-nuxt-module/commit/19b11fc721db66dbe09a862c70991fa9173847f4)).

### Changed

- Clone mode ends on the API's 422 for a source that no longer exists (a violation with the unresolvable-relation code naming the source), no longer on the old 400 `Item not found`; needs api-components-bundle 2.0.0-alpha.59 ([#707](https://github.com/components-web-app/api-components-bundle/pull/707), [61cddc7a](https://github.com/components-web-app/cwa-nuxt-module/commit/61cddc7a2e63c414962fa2768c0b7e029079ee0c)).
- Another admin's delete is read from api-components-bundle's new writer echo as well as the bare delete, and removed once; your own comes back as yours. A peer stays as long as its real-time event says. Needs api-components-bundle 2.0.0-alpha.59 ([#706](https://github.com/components-web-app/api-components-bundle/pull/706), [d25e11e8](https://github.com/components-web-app/cwa-nuxt-module/commit/d25e11e84d25dde4e595963958bffeb8da1dc876)).
- In edit mode one click into on-page text that opts in (`data-cwa-edit-on-click`, as `CwaUiInlineEdit` and the TipTap reference do) selects its component and puts the cursor where you clicked, and a drag selects that text in the editor ([40015976](https://github.com/components-web-app/cwa-nuxt-module/commit/4001597642155de498e7258765a6773256d32d63), [#648](https://github.com/components-web-app/cwa-nuxt-module/issues/648)).
- A page data slot's tab is named Page data, no longer Data Placeholder ([1d880121](https://github.com/components-web-app/cwa-nuxt-module/commit/1d8801210f6df8be89f4772da46bb22fc3de6290)).
- Restoring an earlier version of something with files says first that its files aren't restored and keep their current files. Needs api-components-bundle 2.0.0-alpha.56 ([958c6870](https://github.com/components-web-app/cwa-nuxt-module/commit/958c687095a32d55dd3a06b81f5694a3151ba960)).

### Fixed

- While a date field holds a typed time before the earliest allowed one, it shows as invalid and says the earliest time it will take ([89882c95](https://github.com/components-web-app/cwa-nuxt-module/commit/89882c95c9cc5c462b0751e2114b30bb89e1319e), [#655](https://github.com/components-web-app/cwa-nuxt-module/issues/655)).
- A site's own Collection subclass now paginates and filters, on a direct load of the paged URL and after a live update too, and a collection receives only the query parameters it accepts. Needs api-components-bundle 2.0.0-alpha.57 ([#676](https://github.com/components-web-app/cwa-nuxt-module/pull/676), [2c906e4e](https://github.com/components-web-app/cwa-nuxt-module/commit/2c906e4ef9e5af819749c200a6d04977235dc947), [#596](https://github.com/components-web-app/cwa-nuxt-module/issues/596)).
- Labels in the admin's confirm dialogs, toasts and selection outline name their own field again: every Vue root the module mounts has its own id prefix, so the typed delete confirm's input is named ([#662](https://github.com/components-web-app/cwa-nuxt-module/issues/662), [f9fb95dc](https://github.com/components-web-app/cwa-nuxt-module/commit/f9fb95dc17737b3d08d6f17094877f2fdd9ba868)).
- On site pages the browser scrolls a focused element clear of the admin header and, in edit mode, the manager bar, or of their tabs while tucked ([04508d5c](https://github.com/components-web-app/cwa-nuxt-module/commit/04508d5c91823020227e24f2991aca9a59617e8b), [#657](https://github.com/components-web-app/cwa-nuxt-module/issues/657)).
- Keyboard focus no longer falls to the top of the page after editing steps: after Add it is on the new component ("<Name> added" is said), + Draft selects the added component and focuses Publish now, Publish now focuses what replaces it in the bar or the published component ("Published"), Move and Clone focus the mode bar's Cancel, Escape in the placement menu returns to the component, and from the keyboard that menu opens beside the component ([#656](https://github.com/components-web-app/cwa-nuxt-module/issues/656), [9fda9dc2](https://github.com/components-web-app/cwa-nuxt-module/commit/9fda9dc23c535ef8aad80de95b36c0a76ce8802f)).
- On short and narrow screens the manager bar's rows show that they scroll, with a fade and an arrow, and the selected tab scrolls into view; under about 400px tall only one admin bar shows at a time, the other tucked to a tab; admin list filters wrap, and a dialog's "N to fix" and kept-changes lines show on phones ([#659](https://github.com/components-web-app/cwa-nuxt-module/issues/659), [8e7687c7](https://github.com/components-web-app/cwa-nuxt-module/commit/8e7687c7f7f3e4153ebc2b9cefbb0e7d5a28580a)).
- In edit mode an empty group's dot draws a +, is named "Add a component to this group" and opens the Add dialog for that group; when the group can't be added to here it is disabled and its tooltip says why ([#663](https://github.com/components-web-app/cwa-nuxt-module/issues/663), [528d5ac6](https://github.com/components-web-app/cwa-nuxt-module/commit/528d5ac61bfe52f47bd71e31af54d57dfc709ee1)).
- In edit mode a component reached by Tab gets the dashed component outline in the colour that shows on its background, on every device, and loses it when focus leaves ([#665](https://github.com/components-web-app/cwa-nuxt-module/issues/665), [06ef4e19](https://github.com/components-web-app/cwa-nuxt-module/commit/06ef4e19f9f429964d28fafae03c89bca823a201)).
- A read-only in-page editor that calls itself a textbox, as TipTap always does, is named for its field and marked read-only, and the TipTap reference is no textbox while read-only ([#668](https://github.com/components-web-app/cwa-nuxt-module/issues/668), [f7c804f9](https://github.com/components-web-app/cwa-nuxt-module/commit/f7c804f92739f4547a39d6663dfc6e07742fbf7e)).
- A page opened by its resource link (`/_cwa/<encoded IRI>`, as View does) with no title is titled with its reference, or its page data's class, never the encoded IRI ([#666](https://github.com/components-web-app/cwa-nuxt-module/issues/666), [730c0847](https://github.com/components-web-app/cwa-nuxt-module/commit/730c0847d5bfd0eb3714badf2803684e543d352b)).
- The admin header menu's Site settings, My profile and Sign out links are at least 24px tall with a mouse too, no longer 20px and touching ([#661](https://github.com/components-web-app/cwa-nuxt-module/issues/661), [e6cd08dc](https://github.com/components-web-app/cwa-nuxt-module/commit/e6cd08dc6bc2ea7461a503c0bcc1d48bf2b37f30)).
- Descriptions, reasons, None and danger items stay at least 4.5:1 on a highlighted menu or option row, and the date picker's days outside the month are readable, its colours now kit tokens ([#660](https://github.com/components-web-app/cwa-nuxt-module/issues/660), [8dc92bfd](https://github.com/components-web-app/cwa-nuxt-module/commit/8dc92bfd850b745435a499f3ab1a754e1c5895e0)).
- The manager bar's tabs no longer blink when the selection is rebuilt (a second click on the selected component, or a new selection after "Edit the shared layout?"), and a second click keeps the tab you were on ([#642](https://github.com/components-web-app/cwa-nuxt-module/issues/642), [f2038ad0](https://github.com/components-web-app/cwa-nuxt-module/commit/f2038ad0ae78a6202768299a8187c66ed8ddc78d)).
- Typing a time into a date field with an earliest allowed time (a schedule's go-live date) is no longer rewritten mid-entry; a time before the earliest allowed one becomes it once you leave the field ([#649](https://github.com/components-web-app/cwa-nuxt-module/issues/649), [13263933](https://github.com/components-web-app/cwa-nuxt-module/commit/132639332da01211d90f4bab5fa8f24f2a611419)).
- The orphan report stops re-reading once you leave its page ([66db8fa7](https://github.com/components-web-app/cwa-nuxt-module/commit/66db8fa7ddaf35b398be0ef108b8b00d918a0287)).

## [2.0.0-alpha.48] - 2026-12-10

Needs api-components-bundle 2.0.0-alpha.54.

### Added

- A content editor (`ROLE_CMS_EDITOR`, the user dialog's **Content editor** and **Content editor and user admin** levels) can edit drafts on the page; what only a publisher can do is shown disabled with "Someone who can publish needs to do this.", and the API's publish refusals are worded plainly. Needs api-components-bundle 2.0.0-alpha.53 ([6a864adc](https://github.com/components-web-app/cwa-nuxt-module/commit/6a864adc279d5461e85b6299348b2ad5e48e96de), [1efb7c03](https://github.com/components-web-app/cwa-nuxt-module/commit/1efb7c0342cde644782b04e90a3044cb42856194), [73fcbac2](https://github.com/components-web-app/cwa-nuxt-module/commit/73fcbac2773bb4fdcc7b08b51b9bc394b881bace), [83f0a85d](https://github.com/components-web-app/cwa-nuxt-module/commit/83f0a85d6e2f90d09a10b4b3db0ae832cabc3e03), [#635](https://github.com/components-web-app/cwa-nuxt-module/pull/635), [#634](https://github.com/components-web-app/cwa-nuxt-module/issues/634)).
- Errors on a Symfony form (the reset password page, an app's own forms) are worded by their violation code, so a breached password says "This password has appeared in a data breach. Choose a different one." there too. Needs the bundle's form view `errorCodes` ([3c0a2f15](https://github.com/components-web-app/cwa-nuxt-module/commit/3c0a2f153aa9fd87d9256364a5bf09f41802f119), [#616](https://github.com/components-web-app/cwa-nuxt-module/issues/616)).
- Every field that sets a password (the reset password page, My profile and the user dialog) lists the API's password rules under it, ticked off as you type, and a password that has appeared in a data breach says so on the field; `CwaUiInput` takes `password-rules`, and `CwaUiPasswordRules` can be placed by an app. Needs the bundle's `GET /_/password_policy` ([27199062](https://github.com/components-web-app/cwa-nuxt-module/commit/27199062ea1bc8fe13e11517976a4cba16c7344e), [#616](https://github.com/components-web-app/cwa-nuxt-module/issues/616)).
- A route can stop being live at a date: the Routes tab's **Ends** toggle sets it, and route badges show "Live · ends", "Ended" or an end inherited from a parent route. The Routes tab also names an end a parent route sets. Needs the api-components-bundle release containing [api-components-bundle#659](https://github.com/components-web-app/api-components-bundle/pull/659). ([0717ebfd](https://github.com/components-web-app/cwa-nuxt-module/commit/0717ebfdf3612704922b2096fed05cfeafad540c), [fa3ae918](https://github.com/components-web-app/cwa-nuxt-module/commit/fa3ae91882e20e2460e6d0ff45a0bafac6f0e9cb))
- The admin (`/_cwa`), the sign-in path and the forgot password, reset password and email verification pages refuse framing by another site, with `Content-Security-Policy: frame-ancestors 'self'` and `X-Frame-Options: SAMEORIGIN` route rules; an app's own rule setting either header wins, and site pages are left alone ([59c18ec0](https://github.com/components-web-app/cwa-nuxt-module/commit/59c18ec043c9ce861c4bfee7ebaedfbb17154a53), [#619](https://github.com/components-web-app/cwa-nuxt-module/issues/619)).
- Delete my account in My profile, and Forget this user in the user dialog for a user admin, each after a typed confirm and the password or a sign-in again and the code; Delete my account is hidden when `/me` says the site has turned it off, and a change by a deleted user reads "a deleted user" in the History tab ([#620](https://github.com/components-web-app/cwa-nuxt-module/issues/620), [api-components-bundle#671](https://github.com/components-web-app/api-components-bundle/issues/671), [ebbfd984](https://github.com/components-web-app/cwa-nuxt-module/commit/ebbfd9843c8c2989a65f77b569edff422b5e5457), [823f1379](https://github.com/components-web-app/cwa-nuxt-module/commit/823f1379b0b7990333909046cd5671828d207989)).
- An admin can connect their own AI assistant (an MCP client) to the site: a page at `/_cwa/connect` where they allow or cancel it, and an Assistants tab in My profile with the address to connect to, the connected assistants and the hosts they may connect from. The tab shows only when the API supports it ([api-components-bundle#333](https://github.com/components-web-app/api-components-bundle/issues/333)). An extension's prefix can no longer be `Connect`. The Allow page shows the full address the answer goes to, and both it and each connected assistant have a Live changes switch, which asks for the admin's password before it turns on ([4eadf131](https://github.com/components-web-app/cwa-nuxt-module/commit/4eadf131ed247b060d77673198e8ad3e19e009f2)). An admin whose account can't publish is told so, and gets no Live changes switch ([919e13dd](https://github.com/components-web-app/cwa-nuxt-module/commit/919e13dda8e7a145fc18f21e1b899ff8e3a5ea38)).
- Two-factor sign-in ([api-components-bundle#657](https://github.com/components-web-app/api-components-bundle/issues/657)): after the password the login page asks for an authenticator code, a passkey or a recovery code, can trust the browser, and sets up an authenticator when the account must have one; My profile has a Sign-in security tab to turn it on and off, make new recovery codes and add or remove passkeys; turning on live changes and changing an email ask for the second factor when the account has one; and a user admin can reset a user's two-factor sign-in. An app with its own login page must render the code and setup steps from `useCwaLogin` (`step`), as the layer's page does. Adds the `uqr` dependency for the QR code, loaded only on those screens ([fd5dd37a](https://github.com/components-web-app/cwa-nuxt-module/commit/fd5dd37a8e5cb3bcff6386e1e1009a660cd08355)).
- Sign-in with Google, Microsoft and GitHub ([api-components-bundle#658](https://github.com/components-web-app/api-components-bundle/issues/658)): the login page offers the site's providers below the password form and says each refusal in plain words; My profile's Sign-in security lists, links and removes linked accounts; a user admin can make a user sign in with linked accounts only; someone who signs in only with linked accounts is never asked for a password. An app with its own login page renders `SsoSignIn` itself, as the layer's page does ([d15ef129](https://github.com/components-web-app/cwa-nuxt-module/commit/d15ef129eb8fd5c584817400345d23cbe02d0a2f)).
- Two-factor sign-in follows the API as pushed for review: the trust switch shows only for the days the API allows, the step-up offers the methods a refusal lists, a passkey included, and too many attempts says wrong passwords or wrong codes by what was sent ([49ae5d7c](https://github.com/components-web-app/cwa-nuxt-module/commit/49ae5d7c0f7eab2ca81446bc302d197d90549846), [api-components-bundle#657](https://github.com/components-web-app/api-components-bundle/issues/657)).
- Two-factor sign-in steps up where the API now does: a user admin with it confirms a reset with their password and a code, changing your own password or email asks for the second factor, and turning it on or off, or a reset, says connected assistants are disconnected ([51da4d15](https://github.com/components-web-app/cwa-nuxt-module/commit/51da4d1507b7b4ee9c4aab53a22b760093076db8), [api-components-bundle#657](https://github.com/components-web-app/api-components-bundle/issues/657)).
- Site settings has a History tab listing every version of the site's content, searchable and filtered by kind, dates, person and resource, which shows what each change did and restores a version after showing what would change. Needs the bundle's change history, turned on ([47df47da](https://github.com/components-web-app/cwa-nuxt-module/commit/47df47daea3a0bb574cdb4c90f38abf650dc3c99)).
- Idle sign-out and sign out everywhere ([#614](https://github.com/components-web-app/cwa-nuxt-module/issues/614), [#615](https://github.com/components-web-app/cwa-nuxt-module/issues/615)): an idle admin is asked "Still there?" two minutes before their limit, then a sign-in covers the page and keeps unsaved changes for when they are back; Site settings sets the site's idle time or puts it back to the default, My profile a shorter one and Sign out everywhere, and the user dialog both for a user. Requests nobody made carry `X-CWA-Background: 1`, which the API's CORS must allow ([0f7cb6b7](https://github.com/components-web-app/cwa-nuxt-module/commit/0f7cb6b7f39b236429debdae87c751b036fa3866), [be0acea4](https://github.com/components-web-app/cwa-nuxt-module/commit/be0acea4)).
- `<CwaSignIn />`, the whole sign-in in one component: password, two-factor code and setup, the sign-in providers and their landings, with a `header` slot, `redirect`, `home-path`, `forgot-password-path`, `sso` and `@signed-in`. A site restyles it with twelve `--cwa-sign-in-*` CSS custom properties (colours, radius, shadow, font). An app with its own login page needs it (or `useCwaLogin` with the step components) for two-factor sign-in and sign-in providers ([21314b2f](https://github.com/components-web-app/cwa-nuxt-module/commit/21314b2f99a31ce481952c0f082fd518c7338b00), [36f6ad80](https://github.com/components-web-app/cwa-nuxt-module/commit/36f6ad8053e868cd569723c33a4e9bed9a65410d))
- Site settings has a Security log tab for user admins, listing sign-ins, account changes, assistant connections and setting changes from the API's audit log, with failures marked, filters by event, result, dates, person and item, and each event's IP address, browser and item; the user dialog opens it for that user. A user admin who is not a content admin gets the log alone, from the Dashboard and the menu. Needs the bundle's audit log ([9fcd312c](https://github.com/components-web-app/cwa-nuxt-module/commit/9fcd312c8298f1ac27e3c29fdf0fb598a5474417), [6165ce47](https://github.com/components-web-app/cwa-nuxt-module/commit/6165ce478cace6823e71591cc80cea07dda9431f), [2e85e98c](https://github.com/components-web-app/cwa-nuxt-module/commit/2e85e98c932e9d1d1db7d955983b83a47c5891aa), [cdd90c6e](https://github.com/components-web-app/cwa-nuxt-module/commit/cdd90c6eb5180bb7f2e06c30aed06860ac30e419), [514885ac](https://github.com/components-web-app/cwa-nuxt-module/commit/514885ac070bae6c82da21a619c260cf83517f7d), [#612](https://github.com/components-web-app/cwa-nuxt-module/issues/612)).
- The Security log names the bundle's newer events (personal data downloaded, signed out everywhere, a session ended after inactivity, user forgotten, starting and stopping acting as another user; a session's end without a Failed flag), shows a deleted user as "Deleted user" with their pseudonym to match, and names the admin acting as someone on each event they did ([8560170e](https://github.com/components-web-app/cwa-nuxt-module/commit/8560170ee43e05a5723659432009a017cad4aa39), [35b77496](https://github.com/components-web-app/cwa-nuxt-module/commit/35b77496d11af2ca293ec1d11d1a4561611e329f), [#612](https://github.com/components-web-app/cwa-nuxt-module/issues/612)).
- `CwaUiDataTable` takes grouped column headers (`group`), row header columns (`rowHeader`) and summary rows such as a total (`summary`) ([d9f21a12](https://github.com/components-web-app/cwa-nuxt-module/commit/d9f21a123c514440b1f346ff318f4a979179a84d)).
- Download your data: My profile's Account settings has Download my data, and a user admin can download a user's data from the user dialog's Info tab, each after the password (or a sign-in again for someone who signs in only with linked accounts) and the code when two-factor sign-in is on; a toast says which lists were cut at 10,000 entries ([b6bcecca](https://github.com/components-web-app/cwa-nuxt-module/commit/b6bceccaec0cf6d5c4e7180933a84c6d54682b9b), [#613](https://github.com/components-web-app/cwa-nuxt-module/issues/613), [api-components-bundle#662](https://github.com/components-web-app/api-components-bundle/issues/662)).
- `CwaUiStat`, a figure tile for admin screens: a label, a value, an optional change with its direction and tone, a caption, an optional link and a loading state ([c9d494a6](https://github.com/components-web-app/cwa-nuxt-module/commit/c9d494a64a0b3c4010ebaf793db35d984ee1f38c)).
- Sign-in with a site's own OpenID Connect providers ([api-components-bundle#673](https://github.com/components-web-app/api-components-bundle/issues/673)): a provider that is not Google, Microsoft or GitHub is a neutral "Continue with <label>" button with a key, every provider is named by its configured label, and a link or sign-in again whose provider can't be reached says so in words ([fcf38634](https://github.com/components-web-app/cwa-nuxt-module/commit/fcf38634bee5e5e85a9b1fb5f2daf789d03a7c6b)).
- A signed-in session that must now have two-factor sign-in (api-components-bundle 2.0.0-alpha.54) is no longer just refused: the setup covers the page, asks for the current password, and then the admin signs in again with a code and carries on where they were, with unsaved changes kept; someone not yet known, or who signs in only with a linked account, goes on to the sign-in page ([api-components-bundle#657](https://github.com/components-web-app/api-components-bundle/issues/657), [68cd294c](https://github.com/components-web-app/cwa-nuxt-module/commit/68cd294caa825149a1ebf9b48c638e9ca34191ad), [b96d3588](https://github.com/components-web-app/cwa-nuxt-module/commit/b96d35885169e9b0e737c7afb2025baebba89f01)).

### Changed

- HTML rendered with `v-cwa-html`, and the text of the links `useCwaHtmlContent` makes from it, is sanitised to an allow-list of rich-text elements and attributes, the same on the server and in the browser: anything else, such as `id`, `style` and `data-*` attributes, is left out ([028dfcf6](https://github.com/components-web-app/cwa-nuxt-module/commit/028dfcf65c097f3d96ba243b3fe01963a722f5c1), [07da9bf0](https://github.com/components-web-app/cwa-nuxt-module/commit/07da9bf048a60afac421698f248856bb23497c4d)).
- `cwa:auth:signed-in` also fires, once, when a sign-in provider returns someone signed in to the page they asked for, and now carries `method`: `'password'`, or `{ provider, name }` for a provider sign-in, a code step included. `<CwaSignIn />`'s `@signed-in` never hears that return, so the hook is the one event for every sign-in ([8bf318fb](https://github.com/components-web-app/cwa-nuxt-module/commit/8bf318fba832663ffee1db2ec1da43340fca154a)).
- A disabled option in an admin menu, on desktop and in the phone sheet, is only greyed out: choosing it opens an alert that says why, in place of the reason or ⓘ beside it ([4033aee6](https://github.com/components-web-app/cwa-nuxt-module/commit/4033aee6059e0c4d19239cbf2731d54098e008cc)).
- Page data types have readable singular and plural names in the admin: set `pluralName` beside `name` (now the singular) in `defineCwaPageData`, an extension's page-data list can give `noun: { singular, plural }`, and otherwise the class name becomes words ("product page data"), so lists no longer read "Search productpagedata". An app whose `name` was a plural should make it singular and add `pluralName`. ([2bcc175d](https://github.com/components-web-app/cwa-nuxt-module/commit/2bcc175d4b1eb81d2b347cc264ef198684e57933))

### Fixed

- On a phone the sign-in card no longer touches the screen's edges: the module's login, forgot and reset password and verify email pages keep it 1rem in from each side ([afcdc6d7](https://github.com/components-web-app/cwa-nuxt-module/commit/afcdc6d7c9b33b78ce3098906a96dd615db1887d)).
- A click on a row of a phone bottom sheet made in the same millisecond the row appeared now reaches it; only a scripted click, such as a test's, could be that quick ([6d623e79](https://github.com/components-web-app/cwa-nuxt-module/commit/6d623e79e42b3306e07c840f9aac79553d8b88cd)).
- Playground rich-text editor (copied by apps): a second window joining a text someone has just typed in no longer doubles that typing when its first answer is slow, and can be typed into at once ([6bcf7390](https://github.com/components-web-app/cwa-nuxt-module/commit/6bcf7390), [#605](https://github.com/components-web-app/cwa-nuxt-module/issues/605)).
- Playground rich-text editor (copied by apps): when another admin's save turns the text you are editing into a draft, or their publish turns it back, it keeps your focus and caret and any conflict raised then ([6bcf7390](https://github.com/components-web-app/cwa-nuxt-module/commit/6bcf7390), [#606](https://github.com/components-web-app/cwa-nuxt-module/issues/606)).

## [2.0.0-alpha.47] - 2026-12-09

### Fixed

- Another admin in the component you are editing has one readable name tag, clear of your outline and not dimmed, and a dot in their colour once it fades, instead of two tags and a second outline. The name on their text cursor goes below it on the first line, and is hidden in a one-line text. ([#601](https://github.com/components-web-app/cwa-nuxt-module/pull/601))
- When another admin publishes a draft that was already there when you opened the page, the component no longer disappears from your page. ([#599](https://github.com/components-web-app/cwa-nuxt-module/pull/599))
- When another admin publishes the draft you have selected or are editing, a notice says "Draft published by someone else", instead of an error saying it was removed. ([#600](https://github.com/components-web-app/cwa-nuxt-module/pull/600))
- In edit mode, the menu on a link whose address is code (`javascript:`, `vbscript:`, `data:` or `blob:`) shows "Unsafe link" and never opens it. ([#602](https://github.com/components-web-app/cwa-nuxt-module/pull/602))

## [2.0.0-alpha.46] - 2026-12-08

### Fixed

- A link to the login page no longer blanks the page when you are signed in and are sent back to the page you were on; nor does any other middleware that sends you back or stops the navigation ([#597](https://github.com/components-web-app/cwa-nuxt-module/pull/597)).
- Editing a title on the page (`CwaUiInlineEdit`) no longer changes how it looks: it keeps its alignment, capitals and line breaks, and grows as you type. ([#598](https://github.com/components-web-app/cwa-nuxt-module/pull/598))

### Changed

- Dragging a component or an admin list row shows a copy of it at its own size, kept under the pointer where it was picked up, instead of a small box or its name. ([#595](https://github.com/components-web-app/cwa-nuxt-module/pull/595))

## [2.0.0-alpha.45] - 2026-12-08

### Added

- `CwaAdminList` takes `reorder`, a function that saves the items in their new order: each row gets a handle to drag, or to move with the arrow keys, with Undo. Handles are hidden while the list is searched, filtered, sorted another way or over one page, and the first `orderOptions` entry must be the API's default order ([#581](https://github.com/components-web-app/cwa-nuxt-module/pull/581), [#494](https://github.com/components-web-app/cwa-nuxt-module/issues/494)).
- `@import "#build/cwa-theme.css"` in an app's CSS brings in the `theme.css` at the root of every Nuxt layer, lowest layer first and the app's last. ([#578](https://github.com/components-web-app/cwa-nuxt-module/pull/578), [#563](https://github.com/components-web-app/cwa-nuxt-module/issues/563))
- Breaking: a page data class is configured in its own file, `app/cwa/page-data/<Class>/<Class>.ts`, with `export default defineCwaPageData({ … })`, and can declare tabs of fields for its settings. `cwa.pageData` is no longer read: move each class to its file, change `properties: { image: 'Hero Image' }` to `properties: { image: { label: 'Hero Image' } }` and `metaFields` to `tabs`, and replace `$cwa.pageDataConfig` with `import { pageDataConfig } from '#build/cwa-page-data'` in admin tabs ([upgrading](https://github.com/components-web-app/cwa-nuxt-module#upgrading)). ([#579](https://github.com/components-web-app/cwa-nuxt-module/pull/579), [#455](https://github.com/components-web-app/cwa-nuxt-module/issues/455))
- In edit mode, hovering a component with a mouse shows a handle to drag it to another place in its group, with Undo after the drop; this replaces the Group tab's Enable reordering. ([#558](https://github.com/components-web-app/cwa-nuxt-module/pull/558))
- `useCwaToast()`'s `show` takes a `duration`, after which a toast with actions goes by itself. ([#558](https://github.com/components-web-app/cwa-nuxt-module/pull/558))
- `cwa/components`, `cwa/layouts` and `cwa/pages` are read from every Nuxt layer, so a theme can be a layer: the highest layer's file wins, `defineCwaConfig` merges through the layers (styles by key), and `admin/` tabs, `ui/` variants, icons and previews are collected across them. A file with the same name in two layers is treated as the same component, so if your site has a different component of that name, delete the lower layer's folder or rename your own. A site whose layers already hold a `cwa/` folder now gets its components. With Tailwind, add an `@source` for a layer installed as a package ([#564](https://github.com/components-web-app/cwa-nuxt-module/pull/564), [#563](https://github.com/components-web-app/cwa-nuxt-module/issues/563)).
- A file field's name downloads the stored file; in a dialog or form it names the file while it uploads and has Retry. `useCwaResourceUpload` keeps a file chosen before its resource exists until `sendTo(iri)`. [#557](https://github.com/components-web-app/cwa-nuxt-module/pull/557), [#562](https://github.com/components-web-app/cwa-nuxt-module/pull/562)
- `CwaUiInput` has `prefix` and `suffix` text, such as a currency or a unit, read as part of the field's name; its unused `prefix` slot is gone. [#556](https://github.com/components-web-app/cwa-nuxt-module/pull/556)
- `CwaUiItemList` lists things an admin opens inside a form section: loading, empty and failed states, one action beside each row, and `focusItem` for after an add or a delete. [#556](https://github.com/components-web-app/cwa-nuxt-module/pull/556)
- `CwaUiDataTable` columns can be `nowrap`, a `note` slot adds a line under a row, and in a narrow box each row stacks. [#556](https://github.com/components-web-app/cwa-nuxt-module/pull/556)
- A site can give the admin its own font in its CSS: `:root { --cwa-admin-font: 'Inter', sans-serif; }`. Without it the admin keeps the site's font, and the sign-in pages always do. [#555](https://github.com/components-web-app/cwa-nuxt-module/pull/555)
- In edit mode an element marked `data-cwa-page-field="title"` or `data-cwa-page-tab="formats"` opens the page settings at that field or tab ([#550](https://github.com/components-web-app/cwa-nuxt-module/pull/550), [#559](https://github.com/components-web-app/cwa-nuxt-module/pull/559), [#560](https://github.com/components-web-app/cwa-nuxt-module/pull/560), [#540](https://github.com/components-web-app/cwa-nuxt-module/issues/540)):
  - With both, it opens that tab at that field. In an extension's tab, put `data-cwa-field="<name>"` on or around the control.
  - `data-cwa-page="<IRI>"` on it or around it names the page. Without it the settings are those of the page at the current URL, so in a parent page's template name the parent, or an editor changes the child page.
  - A field or tab the settings don't have is warned about in development.
- `<html>` has `data-cwa-editing` while edit mode is on, admin pages included, so an app's CSS can hide a chat widget: `[data-cwa-editing] #chat { display: none; }` ([#550](https://github.com/components-web-app/cwa-nuxt-module/pull/550), [#541](https://github.com/components-web-app/cwa-nuxt-module/issues/541)).
- `cwa.auth.loginPath` (default `/login`) moves the login page: the module's redirects, links, own login page and maintenance mode exception follow it. With a path other than `/login`, redirect `/login` to it (the API's account enabled email links there), and add it beside `/login` in the template's Caddyfile ([#553](https://github.com/components-web-app/cwa-nuxt-module/pull/553))
- In edit mode a component shown as a draft has an orange dot, with a tooltip saying it is a draft or when it is scheduled to go live ([#548](https://github.com/components-web-app/cwa-nuxt-module/pull/548), [#531](https://github.com/components-web-app/cwa-nuxt-module/issues/531)).
- `CwaComponentGroup`'s `hideComponentSearch` hides the search in the add component dialog for that group. Use it for a group that allows only a few components; with the list focused, typing a name still jumps to that component ([#544](https://github.com/components-web-app/cwa-nuxt-module/pull/544), [#535](https://github.com/components-web-app/cwa-nuxt-module/issues/535)).
- `CwaComponentNames.Form` names the module's own `Form` type, with an app's `Form/ui/` variants and styles in `CwaComponentUis`/`CwaComponentStyles`: use it in `allowedComponents` instead of `/component/forms` ([#521](https://github.com/components-web-app/cwa-nuxt-module/pull/521), [#520](https://github.com/components-web-app/cwa-nuxt-module/issues/520)).

### Fixed

- An API error that belongs to no field, such as a refused delete of the last super admin, shows its message without a stray colon ([#594](https://github.com/components-web-app/cwa-nuxt-module/pull/594)).
- On an iPhone or iPad, tapping an admin popover's, menu's or picker's button again closes it, such as an image's Alt text; in Safari it opened again ([#585](https://github.com/components-web-app/cwa-nuxt-module/pull/585)).
- **Check before upgrading:** the site setting “Allow your website to be indexed” works again. It has done nothing since July 2025, so a live site where it is off will drop out of search results: open Site settings → SEO and switch it on first. Off now blocks search engines in robots.txt, the `X-Robots-Tag` header and the robots meta tag ([#584](https://github.com/components-web-app/cwa-nuxt-module/pull/584)).
- An admin can no longer disable their own account in Users and lock themselves out ([#583](https://github.com/components-web-app/cwa-nuxt-module/pull/583)).
- Dashboard is the first link in the admin menu, as in the top bar ([#583](https://github.com/components-web-app/cwa-nuxt-module/pull/583)).
- A long address in an error no longer makes the error page wider than the screen ([#583](https://github.com/components-web-app/cwa-nuxt-module/pull/583)).
- Following a second link before the first page has loaded no longer briefly shows an earlier page's component in a page data slot ([d5924492](https://github.com/components-web-app/cwa-nuxt-module/commit/d5924492e13ec7fbbc94c1419e0833f6be3eeb21), [#446](https://github.com/components-web-app/cwa-nuxt-module/issues/446)).
- In maintenance mode an admin gets past the maintenance page again: on Nuxt 4.7 they got it too ([#575](https://github.com/components-web-app/cwa-nuxt-module/pull/575)).
- Pages with non-ASCII characters in their path, such as `/café` or `/łódź`, load, and their cached HTML is purged when they change ([#573](https://github.com/components-web-app/cwa-nuxt-module/pull/573), [#572](https://github.com/components-web-app/cwa-nuxt-module/issues/572)).
- An app's own `.circle`, `.tick` or `spin` CSS no longer changes the admin header's saving indicator, which could show a green arc or part of the tick ([#576](https://github.com/components-web-app/cwa-nuxt-module/pull/576), [#444](https://github.com/components-web-app/cwa-nuxt-module/issues/444)).
- Visitors no longer see a "cannot be resolved" message when the app or theme lacks what is stored: a missing UI variant shows the component's default UI, a missing layout the default layout, and a missing component or page template nothing. Content admins still get the warning, once the page has loaded, and the server logs it. ([#578](https://github.com/components-web-app/cwa-nuxt-module/pull/578), [#563](https://github.com/components-web-app/cwa-nuxt-module/issues/563))
- For an admin, a component group still loading with its page is no longer requested a second time by its reference ([#571](https://github.com/components-web-app/cwa-nuxt-module/pull/571)).
- Signing in and out no longer throws with `future.compatibilityVersion: 5`, or `asyncCallHook` off ([#560](https://github.com/components-web-app/cwa-nuxt-module/pull/560)).
- A visitor who scrolls before the page hydrates stays there instead of going back to the top, and so does one who reloads partway down ([#560](https://github.com/components-web-app/cwa-nuxt-module/pull/560)).
- npm shows the module's README, now with install steps, instead of its template ([#560](https://github.com/components-web-app/cwa-nuxt-module/pull/560)).
- An admin page is never wider than a phone's screen, whatever an app's `body` layout or an extension's filters hold. [#555](https://github.com/components-web-app/cwa-nuxt-module/pull/555)
- After Create, page data whose type has an extension tab opens that tab instead of Routes. [#555](https://github.com/components-web-app/cwa-nuxt-module/pull/555)
- On an admin page or an error page with edit mode on, the header has its menu, and an error page no longer refuses links or goes blank on Go back home ([#559](https://github.com/components-web-app/cwa-nuxt-module/pull/559)).
- Deleting another page from settings opened with `data-cwa-page` stays on the page you were editing, unless the page on screen needs the one deleted ([#559](https://github.com/components-web-app/cwa-nuxt-module/pull/559)).
- View site on an error page goes back to the last page that loaded, else the home page, instead of leaving a blank page; when the home page is the one that failed, it loads it again ([#552](https://github.com/components-web-app/cwa-nuxt-module/pull/552)).
- **If your app copied the playground's TipTap editor, update your copy.** With Edit published version on, typing saved the draft's text onto the live version, and a deleted draft could come back when its component was selected again. Merge the changes to `playground/app/components/TipTapHtmlEditor.vue` and `playground/app/tiptap/y-session.ts` into your files; don't replace a customised copy ([#549](https://github.com/components-web-app/cwa-nuxt-module/pull/549), [#532](https://github.com/components-web-app/cwa-nuxt-module/issues/532), [#542](https://github.com/components-web-app/cwa-nuxt-module/issues/542)).
- Someone already signed in who opens the login page goes to `?redirect=`, or home, and Back after signing in no longer lands on it, with an app's own `pages/login.vue` too. It follows only `?redirect=`, not a page's own `useLogin({ redirect })`. An app guard that sends a signed-in person without the right role to the login page would now loop, so send them somewhere else, or turn the redirect off with the route rule `'/login': { appMiddleware: { 'cwa-login': false } }` ([#551](https://github.com/components-web-app/cwa-nuxt-module/pull/551), [#539](https://github.com/components-web-app/cwa-nuxt-module/issues/539))
- Signing in with `useLogin` outside the login page, as in a header or modal form, keeps that page in the history ([#553](https://github.com/components-web-app/cwa-nuxt-module/pull/553), [#539](https://github.com/components-web-app/cwa-nuxt-module/issues/539))
- `ufo`, which the module already imported, is a declared dependency ([#553](https://github.com/components-web-app/cwa-nuxt-module/pull/553))
- Sign out on the Dashboard works while edit mode is on ([#551](https://github.com/components-web-app/cwa-nuxt-module/pull/551), [#539](https://github.com/components-web-app/cwa-nuxt-module/issues/539))
- Links on admin pages work as usual while edit mode is on, with no link menu ([#547](https://github.com/components-web-app/cwa-nuxt-module/pull/547), [#526](https://github.com/components-web-app/cwa-nuxt-module/issues/526)).
- The manager bar closes when you go from editing a page to an admin page ([#547](https://github.com/components-web-app/cwa-nuxt-module/pull/547), [#527](https://github.com/components-web-app/cwa-nuxt-module/issues/527)).
- Closing a list's slide-over goes back to its list, so Back never opens it again, and an admin page reached with Back from a page being edited no longer refuses its links and close buttons ([#545](https://github.com/components-web-app/cwa-nuxt-module/pull/545), [#528](https://github.com/components-web-app/cwa-nuxt-module/issues/528)).
- An empty component field typed in and cleared again before it saves no longer sends `''` in place of `null`, which made a draft ([#545](https://github.com/components-web-app/cwa-nuxt-module/pull/545), [#506](https://github.com/components-web-app/cwa-nuxt-module/issues/506)).

### Changed

- The Dashboard lists extensions in their own section, and its Account section shows only on phones, where admin pages have no menu. Site settings is back in the admin menu ([#583](https://github.com/components-web-app/cwa-nuxt-module/pull/583)).
- For content admins, the Dashboard says when maintenance mode is on, when search engines are blocked, and how many files the last file scan found missing, each with a link to where to fix it ([#583](https://github.com/components-web-app/cwa-nuxt-module/pull/583)).
- The Dashboard shows each area as a card, in line with its heading: three across on a wide screen, one on a phone ([#583](https://github.com/components-web-app/cwa-nuxt-module/pull/583)).
- The Dashboard's Pages, Data, Routes, Layouts and Users cards show how many items each holds, in a badge at the top right ([#589](https://github.com/components-web-app/cwa-nuxt-module/pull/589), [#588](https://github.com/components-web-app/cwa-nuxt-module/issues/588)).
- My account is now called My profile, with two tabs: Quick links and Account settings ([#583](https://github.com/components-web-app/cwa-nuxt-module/pull/583)).
- **Breaking:** every public composable starts `useCwa`; rename them in your app, imports from `#cwa/composables/…` included. [#568](https://github.com/components-web-app/cwa-nuxt-module/pull/568)

  | Old | New |
  | --- | --- |
  | `useLogin` | `useCwaLogin` |
  | `useForgotPassword` | `useCwaForgotPassword` |
  | `useResetPassword` | `useCwaResetPassword` |
  | `useVerifyEmail` | `useCwaVerifyEmail` |
  | `useResendVerifyEmail` | `useCwaResendVerifyEmail` |
  | `useHtmlContent` | `useCwaHtmlContent` |
  | `useQueryBoundModel` | `useCwaQueryBoundModel` |
  | `UseLoginOps` (type) | `UseCwaLoginOps` |

- **Breaking:** the module's internals are no longer auto-imported, such as `useProcess`, `useTransitions`, `useCwaSelect`, `useCwaResourceManageable` and `useCwaFile` (use `useCwaFileField` or `withFile`). [#568](https://github.com/components-web-app/cwa-nuxt-module/pull/568)
- **Breaking:** an app's own pages, and pages other modules add, no longer ask the API for a route: delete `cwa: { disabled: true }` from them (`cwa: { layout: 'main' }` stays). A page of your own that renders the CWA page at its path needs `definePageMeta({ cwa: { fetch: true } })`. [#565](https://github.com/components-web-app/cwa-nuxt-module/pull/565)
- **Breaking:** a layout an app's own page names in `definePageMeta` (or `false`), or an app's own `appLayout` route rule, is now used. To keep the CWA root layout, remove it. [#565](https://github.com/components-web-app/cwa-nuxt-module/pull/565)
- **Breaking:** `@nuxtjs/seo` is no longer installed with the module, which still installs each SEO module it uses. Only if your app lists `@nuxtjs/seo` in its `modules` without installing it, run `pnpm add @nuxtjs/seo`. `ofetch` and `scule` are now declared dependencies. [#569](https://github.com/components-web-app/cwa-nuxt-module/pull/569)
- **Breaking:** `allowedComponents` no longer takes collection IRIs. Change `'/component/images'` to `CwaComponentNames.Image`; until you do, that group's allowed components aren't synced (a new group isn't created) and the console warns ([#577](https://github.com/components-web-app/cwa-nuxt-module/pull/577)).
- **Breaking:** the `ui` of an `allowedComponents` rule no longer takes full UI names. Change `'CwaComponentImage'` to `CwaComponentUis.Image.default` and `'CwaComponentImageUiHero'` to `CwaComponentUis.Image.Hero`; until you do, that group's allowed components aren't synced (a new group isn't created) and the console warns ([#577](https://github.com/components-web-app/cwa-nuxt-module/pull/577)).
- **Breaking:** `useCwaResourceModel` no longer returns `states` or `resetValue`, or takes `longWaitThreshold`. Change `states.submitting.value` to `state.value.status === 'saving'`, `states.pendingSubmit.value` to `state.value.waiting`, `states.isBusy.value` to either of those, `states.isLongWait.value` to `state.value.slow` and `resetValue()` to `reset()`. **A copy of the playground's TipTap editor throws until you change it:** take `state` instead of `states` from `props.model`, and watch `() => state.value.status === 'saving'` instead of `() => states.submitting.value` ([#577](https://github.com/components-web-app/cwa-nuxt-module/pull/577)).
- **Breaking:** HTML tags in a component's `description` now show as text instead of being removed. Write it as Markdown: change `'<p>A <b>wide</b> banner</p>'` to `'A **wide** banner'`, with a blank line between paragraphs ([#577](https://github.com/components-web-app/cwa-nuxt-module/pull/577)).
- **Breaking: needs api-components-bundle 2.0.0-alpha.50, which needs this release.** With only one of them updated, password reset and resend verification emails fail with a 405 and the Routes tab can't load redirects or child routes. Site settings → About reads the bundle's version from `GET /_/version`, no longer from the API docs. `GET /_/routes/{id}/redirects` is now `GET /_/route_redirects/{id}`, `GET /_/routes/{id}/children` is now `GET /_/route_children/{id}`, and `/password/reset/request/{username}`, `/resend-verify-email/{username}` and `/resend-verify-new-email/{username}` are `POST` instead of `GET`. If your API's `access_control` requires a login for `POST`, allow those three first ([#570](https://github.com/components-web-app/cwa-nuxt-module/pull/570), [api-components-bundle#635](https://github.com/components-web-app/api-components-bundle/pull/635)).
- The build names the file, in the app or any layer, that replaces an extension's component, layout or page, and the `defineCwaConfig` "has no effect" warning names the layer's own `cwa` folder. ([#578](https://github.com/components-web-app/cwa-nuxt-module/pull/578), [#563](https://github.com/components-web-app/cwa-nuxt-module/issues/563))
- The outline on the component under the pointer is dashed and shows on dark and light pages, and dialogs dim the page behind them without blurring it. ([#558](https://github.com/components-web-app/cwa-nuxt-module/pull/558))
- **Breaking:** a page carries only the site config's `siteName`, `fallbackTitle` and `concatTitle`, not the custom sitemap or robots text. Before reading any other key of `$cwa.siteConfig.config`, `await $cwa.siteConfig.loadConfig()` in the browser; for `canonicalUrl` use `useSiteConfig().url`. `saveConfig()` loads it itself when needed ([#567](https://github.com/components-web-app/cwa-nuxt-module/pull/567)).
- **Breaking:** a visitor's first load no longer waits for `/me`: it is checked after hydration, and with the auth cookie the page waits 3 s at most. Middleware or setup code that reads `$cwa.auth.user`, `isAdmin`, `hasRole` or `signedIn` on a first load must `await $cwa.auth.init()` first, or react to the value ([#566](https://github.com/components-web-app/cwa-nuxt-module/pull/566)).
- My account's Admin top bar section is now called Quick links ([#552](https://github.com/components-web-app/cwa-nuxt-module/pull/552)).
- **Public without a route** says that anyone with a direct link can view the page, and, while a parent page isn't live, that visitors can't see it yet ([#545](https://github.com/components-web-app/cwa-nuxt-module/pull/545), [#552](https://github.com/components-web-app/cwa-nuxt-module/pull/552), [#529](https://github.com/components-web-app/cwa-nuxt-module/issues/529)).
- The add component dialog's detail screen quotes the component the new one goes next to, as in "Adding after Link “About”" ([#551](https://github.com/components-web-app/cwa-nuxt-module/pull/551), [#534](https://github.com/components-web-app/cwa-nuxt-module/issues/534))
- The add component dialog's search is a quieter row, marks the found text, and highlights no row while empty unless the arrow keys or the pointer are on it ([#551](https://github.com/components-web-app/cwa-nuxt-module/pull/551))
- A full component group's reason no longer shows its reference ([#551](https://github.com/components-web-app/cwa-nuxt-module/pull/551), [#533](https://github.com/components-web-app/cwa-nuxt-module/issues/533))
- **Breaking:** the unused `DEFAULT_LOGIN_REDIRECT` export is removed ([#551](https://github.com/components-web-app/cwa-nuxt-module/pull/551), [#539](https://github.com/components-web-app/cwa-nuxt-module/issues/539))
- The add component dialog never shows a component group's reference ([#544](https://github.com/components-web-app/cwa-nuxt-module/pull/544), [#533](https://github.com/components-web-app/cwa-nuxt-module/issues/533)).
- The add component dialog says which component the new one goes after or before only on the detail screen, just before Add ([#544](https://github.com/components-web-app/cwa-nuxt-module/pull/544), [#534](https://github.com/components-web-app/cwa-nuxt-module/issues/534)).
- The add component dialog opens straight on the detail screen when there is only one component to add ([#544](https://github.com/components-web-app/cwa-nuxt-module/pull/544), [#536](https://github.com/components-web-app/cwa-nuxt-module/issues/536)).
- Link URL fields suggest only `https://…`, and their error says to use a full address or choose a page; a `/path` is still accepted ([#552](https://github.com/components-web-app/cwa-nuxt-module/pull/552), [#544](https://github.com/components-web-app/cwa-nuxt-module/pull/544), [#538](https://github.com/components-web-app/cwa-nuxt-module/issues/538)).
- The admin has a Dashboard at `/_cwa` ([#519](https://github.com/components-web-app/cwa-nuxt-module/pull/519), [#522](https://github.com/components-web-app/cwa-nuxt-module/pull/522), [#523](https://github.com/components-web-app/cwa-nuxt-module/pull/523), [#524](https://github.com/components-web-app/cwa-nuxt-module/pull/524), [#543](https://github.com/components-web-app/cwa-nuxt-module/pull/543), [#518](https://github.com/components-web-app/cwa-nuxt-module/issues/518)):
  - It lists every area you can open, Site settings and your account. `/_cwa/extensions` is gone: installed extensions are listed in Site settings → About, which also links to the CWA's website.
  - The default quick links are now Pages, Data, extensions, Routes, Layouts, Users. An admin's saved list, and `cwa.admin.topBar`, keep their own order.
  - On admin pages Home opens the Dashboard and View site goes back to the site. Quick links that don't fit go in ⋯, and the menu lists them too; phones get a bottom bar.
  - Admin pages have a main landmark and Skip to content, and keep focus clear of the header and bottom bar.
  - "Collaborative editing unavailable" is one icon that explains itself on hover or a tap.
- Dependencies move to their latest versions, including Vue `^3.5.47`, `@nuxtjs/sitemap` `^9.3.0` and `nuxt-og-image` `^7.3.1`; developed and tested against Nuxt 4.7.1. reka-ui stays `^2.11.0`, and the Nuxt minimum stays 4.6.0. [#546](https://github.com/components-web-app/cwa-nuxt-module/pull/546)

## [2.0.0-alpha.44] - 2026-11-27

### Added

- The admin area's top bar starts with a house back to the site page you were on, then shortcuts each admin chooses and orders on their Account page (saved on their own user as `adminPreferences`, needs a bundle release with api-components-bundle#619), defaulting to `cwa.admin.topBar` in nuxt.config, else the built-in areas and extensions with `topBar: true`. [#517](https://github.com/components-web-app/cwa-nuxt-module/pull/517)

## [2.0.0-alpha.43] - 2026-11-27

### Fixed

- A file chosen for a component before Add is uploaded to it again once Add creates it: since alpha.36 the component was created without its file, the page showed an empty placeholder and no error said so. [#516](https://github.com/components-web-app/cwa-nuxt-module/pull/516)

## [2.0.0-alpha.42] - 2026-11-26

### Fixed

- `nuxt typecheck` passes in an app again: alpha.41's root layout failed with TS2769 in any app with `typescript.strict: false`, and a strict app failed on the missing `@types/lodash-es`, which is now a dependency. [#515](https://github.com/components-web-app/cwa-nuxt-module/pull/515)

## [2.0.0-alpha.41] - 2026-11-26

### Added

- Extension page-data tabs (`pageDataTabs: [{ key, label, file, role?, forTypesWithProperty }]`): a tab in the page-data dialog, after Details and before Routes, for each type whose API docs list the property. Its role defaults to `ROLE_CMS_ADMIN`, the role that opens the page-data dialog; it is hidden while adding and without its role, opens from its hash, and its component gets the page data's `iri` and `data`. Its own saves never count towards the dialog's Save. [#512](https://github.com/components-web-app/cwa-nuxt-module/pull/512)
- An app hides an extension's page-data tab for one type with `pageData: { <Class>: { hideExtensionTabs: ['<key>'] } }`. [#512](https://github.com/components-web-app/cwa-nuxt-module/pull/512)
- Extension page-data lists (`pageDataLists: [{ path, label, forTypesWithProperty, role?, columns? }]`): a tab of the extension's area (role `ROLE_ADMIN` by default, like admin pages) at `/_cwa/<segment>/<path>`, which lists the types with the property and opens each at `<path>/:type`, or goes straight to the list when only one type has it. A row opens that item's page-data dialog at `<path>/:type/:iri`, and `columns` adds components given the row's data. [#512](https://github.com/components-web-app/cwa-nuxt-module/pull/512)
- An extension page-data list of one type links back to its type list, above the list, when more than one type matches; `CwaAdminList` takes a `back` slot for it. [#513](https://github.com/components-web-app/cwa-nuxt-module/pull/513)
- Extension admin areas: an extension's admin pages are tabs of its own area at `/_cwa/<segment>`, under its label, showing only the pages the user's roles open; the area opens on the first of them. [#510](https://github.com/components-web-app/cwa-nuxt-module/pull/510)
- `/_cwa/extensions` lists the extensions the user can open, with their label, description and icon, and the header menu links to it. [#510](https://github.com/components-web-app/cwa-nuxt-module/pull/510)
- `cwaAdminRoute(segment, page, iri?)` links to an extension's admin page or its item, and throws in development for a page that does not exist. [#510](https://github.com/components-web-app/cwa-nuxt-module/pull/510)
- My account (`/_cwa/account`): anyone who can open the admin can change their own password and email, and resend or cancel a pending email change; the header menu's My account link opens it. [#505](https://github.com/components-web-app/cwa-nuxt-module/pull/505)
- `useCwaAccount`, `useCwaChangePassword` and `useCwaChangeEmail` read the signed-in user and change their password or email, so an app can build its own account page. [#505](https://github.com/components-web-app/cwa-nuxt-module/pull/505)
- `CwaUiSecretInput`'s Replace has a Show value button. [64fa7828](https://github.com/components-web-app/cwa-nuxt-module/commit/64fa7828ad3ddd907ddc42975fbb3c2b46441650) ([#494](https://github.com/components-web-app/cwa-nuxt-module/issues/494))
- `CwaUiNumber` takes `optional`: emptied, it saves `null` instead of going back to its value. [64fa7828](https://github.com/components-web-app/cwa-nuxt-module/commit/64fa7828ad3ddd907ddc42975fbb3c2b46441650) ([#494](https://github.com/components-web-app/cwa-nuxt-module/issues/494))
- `CwaUiDescriptorFields` takes `disabled`, and its optional `int` fields clear to `null`. [64fa7828](https://github.com/components-web-app/cwa-nuxt-module/commit/64fa7828ad3ddd907ddc42975fbb3c2b46441650) ([#494](https://github.com/components-web-app/cwa-nuxt-module/issues/494))
- `useItemPage` (and so `useCwaAdminItem`) takes dotted field paths, such as `field="gatewayConfig.vendor"`: a nested value is unsaved and sent on its own, nested under its parent, and a 422 on that path shows on its field. [62fef0c5](https://github.com/components-web-app/cwa-nuxt-module/commit/62fef0c5a8ebf6a08d24811d3d09bd86aaf7ee24) ([#494](https://github.com/components-web-app/cwa-nuxt-module/issues/494))
- `CwaUiDescriptorFields` renders a dialog or FormGroup's fields from descriptors (`{ name, label, type, required, secret }`, typed as `CwaFieldDescriptor`) under a path: `bool`, `int`, `text`, `string`, or a secret. [1055d152](https://github.com/components-web-app/cwa-nuxt-module/commit/1055d152466626581d49920a0a1d6040a18b975f) ([#494](https://github.com/components-web-app/cwa-nuxt-module/issues/494))
- `CwaUiSecretInput` edits a write-only value read back as `{ set }`: it shows Set or Not set, never the value, sends one only once it is typed, and offers Replace and Remove (which sends `null`; not for a required secret). [5bdef217](https://github.com/components-web-app/cwa-nuxt-module/commit/5bdef2176ad916b6b7591ee07e7edb43955e2962) ([#494](https://github.com/components-web-app/cwa-nuxt-module/issues/494))

### Changed

- Dependencies move to their latest versions: Vue `^3.5.46`, `@nuxtjs/seo` `^6.1.0`, `@nuxtjs/sitemap` `^9.2.0`, `nuxt-og-image` `^7.2.0`, `set-cookie-parser` `^4.0.0` and the other Nuxt SEO modules; developed and tested against Nuxt 4.7.0. reka-ui stays `^2.11.0`, and the Nuxt minimum stays 4.6.0. [#514](https://github.com/components-web-app/cwa-nuxt-module/pull/514)
- `CwaAdminList` shows no heading inside an extension area, so the area's heading is the page's only `h1`. [#512](https://github.com/components-web-app/cwa-nuxt-module/pull/512)
- An extension's admin pages move into its area: `/_cwa/<segment>/<path>`, named `_cwa-<segment>-<path>`, where the segment is the prefix in kebab-case (`SilverbackShop` → `silverback-shop`). An extension now needs a `label` (and may have `description` and `icon: 'lucide:<name>'`), and each admin page needs a `label`. **Upgrade:** remove the prefix from each page's `path` (`'shop-orders'` → `'orders'`), replace `menu: { label }` with `label`, and update links to the new route names, or use `cwaAdminRoute`. [#510](https://github.com/components-web-app/cwa-nuxt-module/pull/510)
- The header menu has one Extensions link instead of a link per extension page, and shows Data only when the API docs list page data classes. [#510](https://github.com/components-web-app/cwa-nuxt-module/pull/510)
- An `allowedComponents` rule's `ui` takes short UI names: `default` for the component itself and the file name for a UI (`{ component: 'Image', ui: ['default', 'Hero'] }`), from the new auto-imported `CwaComponentUis` constant, with `CwaComponentStyles` for style keys. It syncs the same values as before. A `ui/Default.vue` is warned about and left out of the UIs, since `default` names the component itself. [#509](https://github.com/components-web-app/cwa-nuxt-module/pull/509)

### Deprecated

- Full UI names in an `allowedComponents` rule's `ui` (`CwaComponentImageUiHero`): use the short name (`Hero`). They still sync and warn once per name, but no longer type-check, and stop working in the next alpha without further warning. [#509](https://github.com/components-web-app/cwa-nuxt-module/pull/509)

### Removed

- `cwa.staticLayout` is removed. Name the layout by its reference with `cwa.layout`. [#509](https://github.com/components-web-app/cwa-nuxt-module/pull/509)

### Fixed

- A menu's ⓘ for an unavailable option, such as in the clone placement menu, now shows that its reasons are open. [#514](https://github.com/components-web-app/cwa-nuxt-module/pull/514)
- A signed-in non-admin sent from a `/_cwa` page to a CWA page no longer gets a 500 in development ("defineOgImage() … client-only context"): the page's og image is defined on the server or after hydration. [ed94b138](https://github.com/components-web-app/cwa-nuxt-module/commit/ed94b138bc9a43987ac407cd3ed17417558cb8bb)
- The header's status for a lost real-time connection reads "Collaborative editing unavailable", not "Live editing paused", which read as editing being switched off; its ⓘ explains that editing carries on and saves as normal. [e8e12e24](https://github.com/components-web-app/cwa-nuxt-module/commit/e8e12e24b215eafec54d9cc16fe443a79f193abe)
- A user whose only admin role is one an extension's admin page needs now gets the admin header, so its menu reaches those pages. [64b1c858](https://github.com/components-web-app/cwa-nuxt-module/commit/64b1c85891d4efe86c587f04652ec6edf94b1e36)
- My account no longer sends a content admin, a user admin or a user with only an extension page's role to `/`: it opens for everyone who gets the admin header. [#511](https://github.com/components-web-app/cwa-nuxt-module/pull/511) ([#508](https://github.com/components-web-app/cwa-nuxt-module/issues/508))
- In a dialog, a field the API left out or sent as `null` that is typed in and cleared no longer counts as unsaved or is sent as `''`. [#507](https://github.com/components-web-app/cwa-nuxt-module/pull/507) ([#506](https://github.com/components-web-app/cwa-nuxt-module/issues/506))
- An empty optional `CwaUiNumber` whose value was never set no longer writes `null` when it is left or Enter is pressed, so it is not marked unsaved. [#507](https://github.com/components-web-app/cwa-nuxt-module/pull/507) ([#503](https://github.com/components-web-app/cwa-nuxt-module/issues/503))
- With a dotted field such as `gatewayConfig.vendor` edited, a re-fetch or a 412 that changes another key of the same object now shows that change, and the next Save sends only the edited key instead of reverting it. [#507](https://github.com/components-web-app/cwa-nuxt-module/pull/507) ([#502](https://github.com/components-web-app/cwa-nuxt-module/issues/502))

## [2.0.0-alpha.40] - 2026-11-25

### Added

- A page outside CWA names its CWA layout by reference with `definePageMeta({ cwa: { disabled: true, layout: '<reference>' } })`: the layout loads on the server render and after navigation, so its component groups render; a layout that fails to load shows the default layout. Needs bundle 2.0.0-alpha.47. [f8375dab](https://github.com/components-web-app/cwa-nuxt-module/commit/f8375daba3fedf6ace9b712defd31b0864ad65e7)
- Extension admin pages can name an `item` page, registered as the list's `:iri` dialog route. [6ca4e4cb](https://github.com/components-web-app/cwa-nuxt-module/commit/6ca4e4cb128f3106a9a5c5bd48db7cccfdf71ae9) ([#487](https://github.com/components-web-app/cwa-nuxt-module/issues/487))
- `CwaAdminList`, `CwaAdminListRow`, `CwaAdminListCell`, `CwaAdminResourceId` and `useCwaAdminItem` (with `runAction` for a confirmed action) build an extension's admin list and item dialog from the built-in parts. [a29c11cb](https://github.com/components-web-app/cwa-nuxt-module/commit/a29c11cb89e43d6b199ec2d063b3397f61c2ae84) [89c0c6a8](https://github.com/components-web-app/cwa-nuxt-module/commit/89c0c6a81f638f12441e081b15675582f214cc1b) [a0df5219](https://github.com/components-web-app/cwa-nuxt-module/commit/a0df52195ede7a29ab9482fcbd0fd5f0621bfdf9) ([#487](https://github.com/components-web-app/cwa-nuxt-module/issues/487))
- `CwaUiDetailList` and `CwaUiDataTable` show read-only details and tables in admin dialogs. [fc6040ee](https://github.com/components-web-app/cwa-nuxt-module/commit/fc6040eeb486bfd8f81d7da9a30827bf8646ef14) ([#487](https://github.com/components-web-app/cwa-nuxt-module/issues/487))
- Apps and extensions can hook `cwa:auth:signed-in`, which carries the user, and `cwa:auth:signed-out`, called when a session ends in the browser. [ec48b72b](https://github.com/components-web-app/cwa-nuxt-module/commit/ec48b72b804caaf1b919818567a7fa05e5a38dcd) [1aaafb2b](https://github.com/components-web-app/cwa-nuxt-module/commit/1aaafb2b716fc682594d3e5aa5b862a00c10f5d5) [0f25cf6f](https://github.com/components-web-app/cwa-nuxt-module/commit/0f25cf6fe9c215de511466781b0c325c98099de2) ([#487](https://github.com/components-web-app/cwa-nuxt-module/issues/487))
- Extensions: a Nuxt module can register with CWA through the `cwa:extend` hook, adding prefixed components, layouts and CWA page templates an app can override by name, admin pages under `/_cwa` with an optional role and a menu entry, and paths kept out of the page cache. Two extensions that clash fail the build. [2d8267ae](https://github.com/components-web-app/cwa-nuxt-module/commit/2d8267ae1f79b0e7b50ec1d851c1399b00f40087) [139e221f](https://github.com/components-web-app/cwa-nuxt-module/commit/139e221f10f20117f0cc7d37d1d5d7700e4b0736) ([#487](https://github.com/components-web-app/cwa-nuxt-module/issues/487))
- A route rule of `cwa: { pageCache: false }` keeps a page out of the shared page cache. [2d8267ae](https://github.com/components-web-app/cwa-nuxt-module/commit/2d8267ae1f79b0e7b50ec1d851c1399b00f40087) ([#487](https://github.com/components-web-app/cwa-nuxt-module/issues/487))
- A component group can restrict the UIs and styles a component uses in it: an `allowedComponents` entry can be `{ component, ui, styles }`, type-checked against the component's UI names and style keys. The admin's add dialog, UI tab, clone and move offer only what every group the component is in allows, and the bundle enforces it. Needs api-components-bundle 2.0.0-alpha.46. [bfc40c58](https://github.com/components-web-app/cwa-nuxt-module/commit/bfc40c5834286f6ed581e4ef0f77f016bcd2ad4a) [88fc5927](https://github.com/components-web-app/cwa-nuxt-module/commit/88fc5927c70b1f1c9b2bdb514a801e29687f456b) ([#488](https://github.com/components-web-app/cwa-nuxt-module/issues/488))

### Changed

- Admin access follows api-components-bundle 2.0.0-alpha.46's narrow roles: content admins are `ROLE_CMS_ADMIN` (editing, every admin page without its own role, the maintenance bypass, page cache warming), the users pages need `ROLE_USER_ADMIN`, and the user dialog's Role sets a level (User up to Super admin) plus any extension roles, saving only the roles it stands for. Needs bundle 2.0.0-alpha.46. [70d97487](https://github.com/components-web-app/cwa-nuxt-module/commit/70d9748721c837faca18cb6c3381e298ec69038b) ([api-components-bundle#611](https://github.com/components-web-app/api-components-bundle/issues/611))
- Cached page HTML is now tagged with every resource the page fetched, of any type, not only CWA's own, so a write to an extension's resource (a product) purges the pages showing it. Embedded objects are not tagged: reference them by IRI and fetch them. [d8c5aac6](https://github.com/components-web-app/cwa-nuxt-module/commit/d8c5aac6439f6d196b29f57d9403a9530cb03651) [472d4686](https://github.com/components-web-app/cwa-nuxt-module/commit/472d4686894207dbf829a318ecb8bfe43d069760)
- A redirect, or any other page response that is never stored, now sends `Cache-Control: private, no-store` instead of a bare `no-store`, so the template's Souin cache never coalesces concurrent visitors onto one response. [f54557d7](https://github.com/components-web-app/cwa-nuxt-module/commit/f54557d77ccf3c436a3838640b1ff0e4931ead4f)
- On a phone, the select, menu, picker and resource stack sheets slide up from below the screen and slide back down however they close, with the page behind fading in and out. The path selector now keeps its name in the header while its stack is open. [0468a0b2](https://github.com/components-web-app/cwa-nuxt-module/commit/0468a0b2706e779c8ad5f9d229dc91617cdf8d48) ([#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))

### Deprecated

- `cwa.staticLayout` in page meta: name the layout by reference with `cwa.layout`. It warns once and is removed in the next alpha without further warning. [f8375dab](https://github.com/components-web-app/cwa-nuxt-module/commit/f8375daba3fedf6ace9b712defd31b0864ad65e7)
- A collection IRI in `allowedComponents` (`'/component/images'`) now warns: use the component name. IRIs will stop working in the next alpha, without further warning. [bfc40c58](https://github.com/components-web-app/cwa-nuxt-module/commit/bfc40c5834286f6ed581e4ef0f77f016bcd2ad4a) ([#488](https://github.com/components-web-app/cwa-nuxt-module/issues/488))

### Fixed

- When the API's site config can't be fetched during a server render (a timeout, say), the page title uses the site name from `cwa.siteConfig` instead of showing `%siteName`, and that page is not stored in the page cache. [cc4e68a2](https://github.com/components-web-app/cwa-nuxt-module/commit/cc4e68a29d7827744f8166a41cdb2345835e88ed)

## [2.0.0-alpha.39] - 2026-11-20

### Fixed

- Opening a nested page's dialog while its parent page isn't loaded, as from the Pages list, no longer freezes the browser tab. This came in with alpha.38's route start. [8af54939](https://github.com/components-web-app/cwa-nuxt-module/commit/8af5493cefa26c1ef1f6a4b7c266e93208fc0d06)
- The loading shimmer repeats seamlessly, with no jump at the start of each sweep. [5daa5555](https://github.com/components-web-app/cwa-nuxt-module/commit/5daa55552d681e7903aa843a5873d363d566b563)

## [2.0.0-alpha.38] - 2026-11-20

### Changed

- **Breaking:** a route's path now starts with its nearest routed ancestor's path (unrouted parents are skipped), then its page data class's fixed `routePrefix` if it declares one (api-components-bundle#601), shown as a locked part in front of the path for new and existing routes alike; the Path prefix choice is gone, as the API now refuses a child path outside its parent's. It needs api-components-bundle 2.0.0-alpha.44 ([492247f7](https://github.com/components-web-app/cwa-nuxt-module/commit/492247f79fcd365c480ad18fad2349abf8724c12), [14e014bc](https://github.com/components-web-app/cwa-nuxt-module/commit/14e014bca05b56b26bf035bf0868a9b36610c89d), [api-components-bundle#601](https://github.com/components-web-app/api-components-bundle/issues/601)).

### Added

- Moving a page or page data to another parent (api-components-bundle#603, which rewrites its route and its descendants' routes) replaces the address bar with the new path when the page on screen moved with it, rather than leaving the old path, now a redirect. It needs api-components-bundle 2.0.0-alpha.44 ([7738f0e7](https://github.com/components-web-app/cwa-nuxt-module/commit/7738f0e702db2185c6daa2a82cad20458a53e992), [api-components-bundle#603](https://github.com/components-web-app/api-components-bundle/issues/603)).

### Fixed

- Going back to a window or tab whose size changed while you were away (DevTools closed, the window resized) puts the selection outline back around the component, instead of where it was ([8a2fc62a](https://github.com/components-web-app/cwa-nuxt-module/commit/8a2fc62ab908d04ebc785a81a9c13ce2df171f11), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).

## [2.0.0-alpha.37] - 2026-11-20

### Fixed

- Moving to another page while editing (a link's Visit, Back) no longer keeps a component selected from the page left behind: Remove from here on a component shown on both pages deleted its place on the old page, so nothing changed on screen until it was pressed again ([0cf8e898](https://github.com/components-web-app/cwa-nuxt-module/commit/0cf8e89883f23fb10c0d05d63b552218d94536e2), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- A second click on a popover's trigger closes it everywhere: the bar status's error popover (an on-page title that failed to save) no longer stays open, the header's path selector closes from anywhere on its button, its ▾ included, and the Link popover's button toggles it ([d8bf7d76](https://github.com/components-web-app/cwa-nuxt-module/commit/d8bf7d7654ca6683414c5b2a67db52a0ab63b16b), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- Clicking the manager bar's status (Draft, Live, …) again closes its explanation instead of opening it again ([6c12ee08](https://github.com/components-web-app/cwa-nuxt-module/commit/6c12ee089319c468e0b4cf7f847176db4bf6e64e), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- `cwa make:component` no longer ends by telling you to register the component under `cwa.resources` in `nuxt.config.ts`, which `defineCwaConfig` in the SFC replaced ([9db8f68a](https://github.com/components-web-app/cwa-nuxt-module/commit/9db8f68adade500d1fd7bcda070b31e471af5e8b), [#453](https://github.com/components-web-app/cwa-nuxt-module/issues/453)).

## [2.0.0-alpha.36] - 2026-11-19

### Added

- A component's `description` in `defineCwaConfig` can use inline Markdown (`**bold**`, `*italic*`, `` `code` ``, `[links](url)`, line breaks and paragraphs), shown formatted in the add component dialog's detail view and as plain text in its list; it is converted when the app builds and only admin code holds it ([0eaa68f4](https://github.com/components-web-app/cwa-nuxt-module/commit/0eaa68f469836055de6b986a041dfeb29c73d994))
- A component can have its own icon in the add component dialog when no built-in one fits: `icon: './icon.svg'` in `defineCwaConfig`, or an `icon.svg` beside the component, is inlined at build time into admin-only code, cleaned of scripts, event handlers and `foreignObject`, and drawn in the text colour like the built-in icons ([#454](https://github.com/components-web-app/cwa-nuxt-module/pull/454))
- Every read-only ID on the admin's info tabs (a component's Info tab, and the page, page data, layout and user Info tabs) has a Copy ID button beside it, for quoting the ID in a bug report; it looks and announces as Copy path does ([579dd4d8](https://github.com/components-web-app/cwa-nuxt-module/commit/579dd4d88fe58b0825753165dae8a4c22e8785f7), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- Every other ID and file path the admin shows can be copied too: each row of the orphaned resources and orphaned files reports, what a delete there kept, and the groups, components and positions in the stranded component groups modal ([723e0316](https://github.com/components-web-app/cwa-nuxt-module/commit/723e0316a51d529835b1ec8e4ba001b77b3df8e9), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- In edit and clone mode the cursor is a crosshair over the component the faint hover outline is drawn for, links included; buttons, fields and editable text inside keep their own cursor ([5c9d0591](https://github.com/components-web-app/cwa-nuxt-module/commit/5c9d0591a91943400464ded17ccfdbf0b3d5f47d), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- A field save that fails after you have selected another component, left edit mode or gone to another page raises a toast naming the component and its fields, which stays until you close it: Show me selects the component (going back to its page when it is not on screen), Retry sends the change again and Reset puts the stored value back. It hides while the component is selected, since the bar shows the error, and closes once the field saves ([40d7b6d1](https://github.com/components-web-app/cwa-nuxt-module/commit/40d7b6d14c69bb57a7dbbda072c718a91222c5c9), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- Components in a group can be reordered by dragging, with a mouse or a finger, while the group is selected and its Group tab's Enable reordering is on: the whole component is the handle, with a small grip in its corner, and a drag shows one line where the component will land and a faint outline of it following the pointer, with nothing on the page moving until the drop; the new order is saved in one request, as Move up and Move down do, and a click still selects ([d3d8829f](https://github.com/components-web-app/cwa-nuxt-module/commit/d3d8829f7b93181b06586d76704f0d834e23cd27), [08a3857d](https://github.com/components-web-app/cwa-nuxt-module/commit/08a3857d93ccf5c000d6d870b571b8b2ad24fc8e), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- On a phone, the admin's selects, multi-selects, resource searches and menus (the split button's ⋮, the clone placement menu) open as a bottom sheet with larger rows, and a scrim; a searchable sheet stays above the on-screen keyboard ([8ab9d7e6](https://github.com/components-web-app/cwa-nuxt-module/commit/8ab9d7e6cbb3635b6eb43181ae30b9875fdb372d), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- On a phone, a bottom sheet follows your finger when dragged down by its handle, and closes when let go far enough or flicked; menus close by choosing, swiping, tapping outside or Escape, and pickers stage their choices, applied with ✓ or a swipe and thrown away with ×, Escape or a tap outside ([63dc1aa7](https://github.com/components-web-app/cwa-nuxt-module/commit/63dc1aa751d3712f404500734c20f6983ae98b5c), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).

### Changed

- **Breaking:** components, UI variants, layouts and pages declare their config in the SFC with the `defineCwaConfig` macro, replacing `cwa.resources`, `cwa.layouts` and `cwa.pages` in `nuxt.config.ts` and the `styles` option of `useCwaResource` (a component's add dialog `icon`, `group` and `image` move into it too); styles are `{ key: { label, classes } }`, `uiClassNames` stores `style:<key>`, and the classes are resolved against the rendering SFC during the server render, so a style changed in code reaches every component on the next deploy. switching UI variant keeps only the stored keys the new variant defines; a variant declares only `name`, `styles` and `allowMultiple` and inherits the primary's styles when it declares none; a resource type is configured only by `<Type>/<Type>.vue`; the module ships the `Form` type's config and a default renderer, so sites keep only their forms as `Form/ui/` variants (an app `Form/Form.vue` overrides both); `getCurrentStyleName` is replaced by the `styleKeys` computed; a `defineCwaConfig` call in a file the module does not read is warned at build time; `useCwaAutoClass` and `$cwa.resourcesConfig`/`layoutsConfig`/`pagesConfig` are removed; see the README's upgrade section ([#454](https://github.com/components-web-app/cwa-nuxt-module/pull/454), [#453](https://github.com/components-web-app/cwa-nuxt-module/issues/453))
- **Needs api-components-bundle 2.0.0-alpha.43.** A new page or page data takes its route before Create: the Routes tab offers the path (under the parent's route, with the recommendation from the title) and when it goes live, and Create sends it with the page in one request. A refused path shows on the path field, and leaving it empty creates the page without a route ([cc11b059](https://github.com/components-web-app/cwa-nuxt-module/commit/cc11b059ef87b1120ccf92e58ecfc7c731e83d16), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461), [api-components-bundle#595](https://github.com/components-web-app/api-components-bundle/issues/595)).
- The add component dialog always shows a component's icon, in its row and beside its name in the detail view, and shows its `image` or `preview.webp` as an extra preview in the detail view only, instead of the image replacing the icon ([#454](https://github.com/components-web-app/cwa-nuxt-module/pull/454))
- The shared badge's list of places is now the standard information popover, as the ⓘ opens: the blue ⓘ title "Used in N places" with Close, the same padding and type, links in the popover's blue and the counts muted on it ([5fde402f](https://github.com/components-web-app/cwa-nuxt-module/commit/5fde402f5086ebda53c291d73a710f2b1e5137d4), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- The bar status's dot sits closer to its word (Draft, Live, Saved): half the gap it had ([fb88bac7](https://github.com/components-web-app/cwa-nuxt-module/commit/fb88bac74e61c117bda2d3563e14eac5963924ae), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- When the API refuses a publish, schedule or Add for the selected component (an image published before it has a file, say), each problem is shown on the field it is about, as a failed save is, with its tab's badge and the bar's status, and the bar switches to the tab holding the first; only problems with no field in the bar are listed in a toast. The error clears once that field is changed and saved, the write succeeds, or the field is reset, and Retry on the field runs the publish or Add again. A refused Add keeps the new component selected ([a164bccb](https://github.com/components-web-app/cwa-nuxt-module/commit/a164bccb14969fc642d80e148c83fe1fe56d2530), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- In edit mode a link in the other scope asks to switch first: a layout link while editing the page (or a page link while editing the layout) shows "Edit the shared layout?" or "Edit the page?" before any menu. Confirming switches and clears the selection, then the link menu opens at the click point, where Edit selects the clicked component with no second confirm. Cancel opens nothing and keeps the selection ([a841f366](https://github.com/components-web-app/cwa-nuxt-module/commit/a841f3662aa1b5db3ebb7e861381b50d298e2121), [245b60b6](https://github.com/components-web-app/cwa-nuxt-module/commit/245b60b6512a0577ef7d7765dfb65eb4112d549a), [#157](https://github.com/components-web-app/cwa-nuxt-module/issues/157)).
- The admin's popovers, menus and selects open with a short fade, moving in slightly from the side of the control that opened them, and centred dialogs and confirms rise into place over a backdrop that fades in; closing stays instant, and nothing moves when the system asks for reduced motion ([d263a514](https://github.com/components-web-app/cwa-nuxt-module/commit/d263a51447731c5c721e5e7b279319ca53f14751), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- In edit mode a click on a link opens a menu at the click point: Edit the component (as the click did before, asking about the layout or page only then) or Visit the page, Open in new tab or Go to section. Clone and move mode lose Enable Navigation: a click anywhere opens the placement menu, which offers Visit first on a link, and the page reached is placeable at once. A faint outline fades in on the component under a mouse pointer ([882a939b](https://github.com/components-web-app/cwa-nuxt-module/commit/882a939b497314e1d992c71d46a41d0e84ad495b), [08a909d7](https://github.com/components-web-app/cwa-nuxt-module/commit/08a909d7f29e1e37ec91bfa6f6fa9bdf2c4084ea), [#157](https://github.com/components-web-app/cwa-nuxt-module/issues/157)).
- The selected component's outline no longer pulses at rest: it stays steady, and only the save sweep, saved and error looks move ([24faa17d](https://github.com/components-web-app/cwa-nuxt-module/commit/24faa17d4b23981e9394bf8f2451fb73c78ee3ce), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- The selected tab's underline in the manager bar, dialogs and admin pages is one indicator that slides to a newly picked tab over 250 ms instead of snapping, and stays put under reduced motion ([e84f7d16](https://github.com/components-web-app/cwa-nuxt-module/commit/e84f7d16f895db79ecfbf62df725ff314258cc92), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- Information popovers (the ⓘ, a disabled control's reason, a menu item's reasons, the bar status and an empty placeholder's tooltip) are dark again, with white text and a faint white ring, keeping the blue ⓘ and title; the title and the bar status's glyphs use colours that stay readable on the dark panel ([29704608](https://github.com/components-web-app/cwa-nuxt-module/commit/2970460869ebb0c962ae32b8c078e2f6c5acb867), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- Deleting a draft component asks Delete draft (the live version stays) or Delete entire component, and a never-published draft offers Delete draft alone; the dialog says what each action destroys and that it can't be undone, and its buttons sit in one row with Cancel on its own side, which takes the focus unless a non-destructive Remove from here is offered ([a7d4abdf](https://github.com/components-web-app/cwa-nuxt-module/commit/a7d4abdfea5a5c368405160f2711f1f8f0e177bb), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- The manager bar's status reads only its word (Draft, Scheduled, Live, …) on every screen size, and clicking it opens a popover explaining that state, such as who can see a draft and when a scheduled one goes live ([58a2d20a](https://github.com/components-web-app/cwa-nuxt-module/commit/58a2d20a84d803f008709f31ed72e09f873e0a1a), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- The shared-usage badge is square, and the save outline around the selected component follows the selection's rounded corners, with a subtler glow that fades in and out over 0.7 s each way ([60f80d1b](https://github.com/components-web-app/cwa-nuxt-module/commit/60f80d1b0ad294d5476b6e0fda156ba20340a4d0), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- An icon-only trigger shows its popover or menu open by colour instead of a line under it: the ⓘ, a menu's ⓘ and the date picker's calendar button turn their glyph blue and lose the square hover fill (hover brightens the glyph), the split button's ⋮ takes a darker fill, and presence an accent tint. Triggers with a text label keep the line ([8a69bf52](https://github.com/components-web-app/cwa-nuxt-module/commit/8a69bf52ad1aac73e2370b67c45f769cd748a62a), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- Information boxes (`CwaUiAlert`'s `info` tone, such as the add component dialog's "Adding to" and an app's login notice) share the route recommendation's look: an accent edge, tint and info glyph ([6221261d](https://github.com/components-web-app/cwa-nuxt-module/commit/6221261daee4fdae608592d770e98f19f7f4753a), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- A component not added yet can be given its files: a chosen file is kept in the browser with a preview, and Add creates the component and then uploads each file in its own request, so a component with an image no longer needs `instantAdd`. Add and publish publishes only once every file has uploaded; if one fails, the component stays a draft and a toast and the field offer Retry ([7d64b84f](https://github.com/components-web-app/cwa-nuxt-module/commit/7d64b84f93b8e14d5edbf42906cf7206549abb99), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- The add component dialog's search no longer marks its first result as if chosen: no row is highlighted until you use the arrow keys or point at one, so Enter in the search opens nothing until then. A component with no icon configured shows the generic component icon beside its name in the detail too, as its row does ([6ac9cb95](https://github.com/components-web-app/cwa-nuxt-module/commit/6ac9cb957d9c18cce9c39511c0c8b5e1dc7f40eb), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- The add component dialog no longer shows how many of a component are already in the group, on its rows or its chips ([4d2f86bb](https://github.com/components-web-app/cwa-nuxt-module/commit/4d2f86bbb857043edd329d704c20e9ecb1e6c8b0), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).

### Removed

- Enable reordering is no longer in a component's Order tab, which keeps Move up and Move down, and components no longer wobble or show a magenta outline and number while reordering ([08a3857d](https://github.com/components-web-app/cwa-nuxt-module/commit/08a3857d93ccf5c000d6d870b571b8b2ad24fc8e), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).

### Fixed

- Selecting a component no longer shows whichever of its manager tabs loads first for a moment: the bar shows its tabs once all have loaded, so a navigation link's Link tab no longer looks up its route behind the Label tab, and a click on the component already selected leaves its tabs as they are ([d43b7b14](https://github.com/components-web-app/cwa-nuxt-module/commit/d43b7b144288e7f69ad251ca576d7219aef04d0b), [2c27d843](https://github.com/components-web-app/cwa-nuxt-module/commit/2c27d84303c5dd50224266d8c2a3f8d39d117f62), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- A segmented control (the parent type at the top of a page's slide-over, Page / URL on a link) no longer changes size when the choice changes: the pressed segment differs by fill and colour only ([1bfdb65a](https://github.com/components-web-app/cwa-nuxt-module/commit/1bfdb65a475b6ea516a6eb2a8d1196147a8ffa75), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- The playground's Collection tab (the reference the template ports) offers each page data collection by the IRI the API gives it, so its Data category shows the stored collection and saving it no longer fails with "/page_data/blog_article_datas is not a valid IRI" on an API with a path prefix ([bb2457a3](https://github.com/components-web-app/cwa-nuxt-module/commit/bb2457a35b3c5bf5110d7ae7e19e1af247df642f), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- Clicking from one selected component to another no longer flashes a light band of the page, outside both components, for a frame before the new selection is drawn ([ff633302](https://github.com/components-web-app/cwa-nuxt-module/commit/ff6333020d5191429d8965b9d0bad02696ba3fe3), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- Closing a dialog, confirm or bottom sheet soon after the page loaded no longer crashes the tab in Chromium 156: a field's saved line now plays once and keeps no finished animation holding its last frame ([fb7c7310](https://github.com/components-web-app/cwa-nuxt-module/commit/fb7c73106f0ab4f4cc00e1899f2c95494f5a3e07), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- Editing a title on the page (`CwaUiInlineEdit`) saves as you type, as the bar's input does, instead of only when you click off or press Enter, and Escape stops editing and keeps what was typed ([f79378d5](https://github.com/components-web-app/cwa-nuxt-module/commit/f79378d525effd047a10fecc4dd81dd1a1f4d618), [b5e482ad](https://github.com/components-web-app/cwa-nuxt-module/commit/b5e482ade98bcd4827dcd0215284dc54e3e38c73), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- Editing a component again right after publishing it no longer shows your own change as a conflict from someone else ([d084073d](https://github.com/components-web-app/cwa-nuxt-module/commit/d084073d8c8a5e29508443e5ad56400cf9edb675), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429)).
- Only one field status popover shows at a time: hovering another field in error or conflict, or opening the bar status, no longer leaves two open, and a field's Close no longer reopens its popover at once ([def56c08](https://github.com/components-web-app/cwa-nuxt-module/commit/def56c084a6be289f613db53217fd44cddd600c6), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).
- Passing the pointer over a field in error or conflict faster than its popover opens no longer throws an error ([8c4ecee8](https://github.com/components-web-app/cwa-nuxt-module/commit/8c4ecee8a329abf132f2bcb42f5fb3ca41a72348), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461)).

## [2.0.0-alpha.35] - 2026-11-18

### Changed

- The header menu's toggle closes the open menu (the click outside closed it and the toggle opened it again), and clicking the bar's status again closes its popover ([3d20810c](https://github.com/components-web-app/cwa-nuxt-module/commit/3d20810c15f41b4298072e33a25053fe65b1bffc), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- The layout, user, page and page data slide-overs close when a save of an existing resource succeeds, and a success toast says what was saved; a failed save keeps the slide-over open ([262c6dd9](https://github.com/components-web-app/cwa-nuxt-module/commit/262c6dd9d5b20f0f20b72fc75f13d0072f3abeaf), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- The add component dialog keeps the components already in the group in its full list as well as the chips, and its detail says where it adds in an info box again ([81e88c3a](https://github.com/components-web-app/cwa-nuxt-module/commit/81e88c3ab55f859198e24d0d367d8f9e77fb00bd), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))

## [2.0.0-alpha.34] - 2026-11-18

- Signing out while a page is still loading no longer throws "Failed to check if the token … is current": a fetch whose token sign-out cleared is treated as no longer current ([f29e7af7](https://github.com/components-web-app/cwa-nuxt-module/commit/f29e7af72deaf563d7c7eec122f8cec2367a2ebb))

## [2.0.0-alpha.33] - 2026-11-18

- `fast-xml-parser` ^5.12.1 for its 2026-11-18 advisory; the module is now built and tested on Nuxt 4.6.4, with `node-forge` ≥ 1.4.3 in its tooling, for that day's Nuxt and node-forge advisories ([6be45736](https://github.com/components-web-app/cwa-nuxt-module/commit/6be45736c06f06b8d3e9a17d30f21c4ffd6976c9))
- Admin UI kit, step 7e: content an admin's choice reveals (a nested page's parent, a schedule's date, a route's go-live date, crawler settings, the password for an email change, a dynamic slot's field, either/or options) scrolls into view by the least movement when it appears outside the scrolling area, clear of sticky rows; nothing moves when it is already in view, when a dialog opens or when data shows it, even data a click elsewhere loaded (switching the page dialog to a nested child page), and focus stays on the control. A field's fill is darker and its placeholder dimmer, so an empty field no longer looks filled in; the placeholder still passes 4.5:1 on the fill and on hover, and a disabled field's value and placeholder are dimmed but readable (3:1) instead of faded. `CwaUiTextarea` warns once in development when used in a manager tab, where it renders nothing, and names the inline editor for multi-line text; beside its label, the label lines up with its first line. Clicking an in-page editor (`CwaUiInlineEdit`) on a page starts the edit instead of asking "Edit the shared layout?": `CwaRootLayout` decides page or layout in the capture phase, before the editor's click swaps out the clicked element. A save that fails through a field (the bar, an in-page editor or a file upload) shows only in that field, the bar status and the selection's outline; the "Oops! There was a problem." toast stays for every other failed request. Every kit field (`CwaUiInput`, `CwaUiTextarea`, `CwaUiNumber`, `CwaUiToggle`, `CwaUiSegmented`, `CwaUiMultiSelect`, `CwaUiDatePicker`, `CwaUiResourceSearch`, `CwaUiFileUpload`) takes `disabledReason`: while disabled, it says why behind the field's ⓘ in the dark information popover; `CwaUiSelect`'s reason moves there too, from the line under the field. `CwaUiManagerTab` no longer widens the page on a narrow screen: its fields' status lines and screen-reader text were positioned against the tab rather than its scrolling row, so they escaped the row's clipping. A refused Save in the page dialog lists a field on a tab not yet opened by its label (Reference, Public without a route), not its property name, opens that tab and marks it; `CwaUiDialog`'s tabs take `fields`, the labels of the fields each holds. The selected component's outline shows its saves, as the bar does: a sweep while a field of the component (draft or live) saves, a short green after it saves, and a held red for a failed save or amber for a conflict until it is resolved, in colours chosen for a light or dark site behind it; with reduced motion only the colour changes ([#480](https://github.com/components-web-app/cwa-nuxt-module/pull/480), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- Admin UI kit, step 7g: site settings is in General, SEO, Maintenance and About tabs, with one Save across them. A page form's Cancel and Save sit at its top, in the tab row on site settings, instead of pinned to the bottom of the page. A tab with unsaved changes or errors shows the same badge as a dialog tab, a failed Save's field link opens that field's tab, and the URL hash (`#seo`) picks the tab and follows it, without a history entry per tab, so Back and reload return to the tab you were on. A switch never scrolls the page, Alt, Ctrl or Cmd with an arrow key is left to the browser (in dialogs too), and a change to a crawler setting hidden by turning indexing off is still counted and named. Canonical URL's fixed explanation is behind its ⓘ (lines that change with the setting stay under it). Site settings shows the API bundle's version (`2.0.0-alpha.42`) instead of the API's own `1.0.0`, with its commit short beside it, and no longer shortens the bundle or app version to `2.0..a.32` ([#484](https://github.com/components-web-app/cwa-nuxt-module/pull/484), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- Admin UI kit, step 7f: a text, number, date, search or style field's focus ring, and a calendar day's, no longer flashes white before turning blue. Buttons are as tall as the fields beside them on touch screens, and the header's path selector as tall as Done beside it, an image field's Replace and Remove match its thumbnail, and the image's Alt button lines up with the field rather than its label. `CwaUiSegmented` is only as wide as its options in dialogs and pages (the page modal's page type, the route options), scrolling sideways rather than overflowing a narrow column, instead of a full-width bar. A kit dialog opens with focus on its title, never on a header control such as the page modal's Static/Dynamic select, where a stray Enter or arrow key could change it. The right-click resource stack and the header's path selector no longer flash at the top left of the window before appearing, and open with a short fade and a 4px downward settle instead of growing from a corner. The sign-in, forgot and reset password pages' secondary links (Back to home, Forgot your password?) are muted grey and underlined, turning to the text colour on hover, so only Sign in is blue. Information popovers (the ⓘ, a disabled button's reason, a menu item's reasons) match the kit proposal's popover: the menu surface with its shadow, 1.5 line height, an accent ⓘ before the title and a larger caret, with a 1px line ring on the panel and the caret so both stand out on the dark admin surfaces. A tooltip's text sits as far from the top edge as from the bottom and the sides. The text is trimmed to its capitals and baseline (`text-box`, trimming the half-leading where that is not supported), and a title row with Close is one capital high rather than 32px, which left extra space above the text in the ⓘ, disabled-reason, field status and bar status popovers and a menu item's reasons. Popovers and tooltips (the ⓘ, field status and error popovers, disabled reasons, a menu item's reasons, the Alt text, link, date, usage and presence popovers) stand 5px from what opened them, measured from the ⓘ glyph rather than its larger hit area, and the ⓘ popover's title and Close sit inside its padding, which is now equal on all four sides. A trigger shows itself selected while its popover or menu is open (its hover fill and a 2px line in its text colour, from `aria-expanded`): the ⓘ, the Alt chip, the rich-text Link button, a split button's ⋮, the usage badge, the presence indicator, the bar status, the date picker's calendar button and the date range field ([#483](https://github.com/components-web-app/cwa-nuxt-module/pull/483), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- Admin UI kit, step 7c: the rest of the admin is on the kit. Every confirm is the kit confirm; deleting a component used in several places is one confirm with Remove from this location only as its second, focused action. The stranded groups modal is a kit dialog, the clone placement menu is the kit menu (a disabled option's reasons behind its ⓘ), and the header's Edit/Done, page settings and Enable Navigation, the Cloning bar and the outdated notice use kit buttons. List rows have Edit (a pencil) and View icon actions, 20px glyphs in 32px targets, and round type dots, and the kit has no dashed or dotted lines. The path selector's stack lists only the selection and its parents, and opens with the innermost name exactly over the selector's; its selected level is marked by an accent border on its box, never a heavier name, so the names line up. A field's conflict shows dates, toggles and selects as they read in the field, not raw values. The Order tab's Move up and Move down work without Enable reordering, which now only turns on dragging. The header keeps its loader that turns into a tick, the page-type strip is 3px in the kit's type colours, and the saving lines are painted again (the compiled CSS had dropped their colours). The development warning for a manager tab that does not render `CwaUiManagerTab` no longer fires, after switching tabs, for tabs that do, such as the module's own. On a phone the header's "Live editing paused" is a glyph named for it, whose tap shows the text, and the page settings button shortens its page name, so they no longer overlap; `CwaUiButton` takes `truncate`. Positions and groups are outlined magenta, not green, when the API has a path prefix. Every single-line field, grouped control, toggle row and button beside them shares the control height (the hit size on touch): `CwaUiButton`'s `size="sm"` keeps its smaller type at the control height, a small split button's ⋮ matches it, the manager bar's tabs and CTA match the fields in its panel, and the shared-usage badge is a control-height button around its pill, with the bar's height unchanged. The resource stack's names are centred in their boxes, the innermost still opening over the path selector's name. Toasts stack oldest on top; while more than 3 are waiting, "+N more" shows them all in a stack that scrolls within the window (Escape or a click away puts it back), beside Dismiss all, which closes every toast. The manager bar's tabs are exactly as tall as the CTA buttons beside it, at every width and pointer, both 44px on touch, with the selected tab's underline on the bar's line, and the bar keeps its height. The header menu's toggle is a button that says whether the menu is open: opening it moves focus into the menu, Escape closes it and returns focus to the toggle, and tabbing out closes it. The header's controls take focus in the order they are seen, Edit before the page settings. Done with a new component not yet added asks "Discard this new component?" first; Keep editing stays in edit mode with it selected. The add hot spot stops pulsing when the system asks for reduced motion and stays as a still mark. A failed sign-in never shows the server's text: wrong credentials read "Invalid credentials.", a sign-in whose cookie the browser did not keep says so, and anything else is a plain "We couldn't sign you in. Please try again." ([#481](https://github.com/components-web-app/cwa-nuxt-module/pull/481), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- **Breaking for apps:** `CwaUiFormButton`, `CwaUiFormSelect`, `CwaUiFormToggle`, `CwaUiFormSearchResource`, `CwaUiFormFile`, `CwaUiFormInput`, `CwaUiFormLabelWrapper`, `CwaUiFormButtonPopoverGroup` and `CwaUiFormButtonPopoverItem` are removed (use `CwaUiButton`, `CwaUiSelect`, `CwaUiToggle`, `CwaUiResourceSearch`, `CwaUiFileUpload` and `CwaUiInput`); `useCwaResourceUpload`'s `bind` and `filenameInputModel` (and `CwaResourceUploadBind`), `usePopper` and `useCwaSelectInput` are removed, with `SelectOption` and `ModelValue` now exported from `cwa-select`; `@headlessui/vue`, `@popperjs/core` and `vue-input-autowidth` are no longer dependencies ([#481](https://github.com/components-web-app/cwa-nuxt-module/pull/481), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- Admin UI kit, step 7d: features the old modals had. The page dialog's header has the Static/Dynamic select again, with its round dot, and every kit dialog's header has its solid line again: blue for a static page, yellow for a dynamic template, green for page data that has a route or is public without one and orange for page data that is not reachable (saying so beside the title), neutral otherwise; it follows the page type before Save. The depth chain is under the header on every tab, "Go to dynamic template" has its eye and page data with no template says so. **Public without a route moves from Details to the Routes tab**, shown only while the page has no route and saved with the page. A route a parent holds back reads Inherited scheduled or Inherited not live, and the lists' Status column is wide enough for it. Admin lists scroll to the top on a page change, the route recommendation names the page title it is based on, a layout delete names the admins editing it, the Redirect to search sends the legacy `path` filter again (#328), and the add component dialog's Field says Loading… while its options load. The admin's editing dialogs (page, page data, layout, user, with the Routes sub-views) are slide-overs from the right: full height, header and Save row fixed while the content changes height, sliding in, and out when closed (fading the page behind, `close` emitted once it has slid out), only when motion is allowed. Confirms and the add component dialog stay centred (`CwaUiDialog`'s `placement`). The dialog header's close × and View eye draw a 24px icon in their 44px buttons and sit together, apart from the Static/Dynamic select; row and toolbar icon buttons keep their 16px icons, and only the bar's ⋮ takes the large one. The header's Static/Dynamic select is wide enough to name the type, and reka no longer warns about a missing title or description. An edit slide-over opens at once, titled by its kind while its resource loads, with a spinner in a busy body, a sweep along the header's colour line that settles into the kind's colour (or danger when the load fails), the loading announced and Save off until it arrives; moving to a depth not yet loaded shows the same, never the previous depth's fields, and only the latest of overlapping loads ends it; a depth that fails to load says so in the dialog with Retry and Save off. A resource already stored opens filled in at once, and a create no longer announces loading. Static and Dynamic are round dots everywhere, lists and filters included. The Redirect to search lists routes A to Z by path (`CwaUiResourceSearch`'s `order`). Deleting a route or an old address names the other admins editing it. The route at `/` is never offered a recommended path. A new route with an empty path says "Enter a path." and has no path yet, rather than taking `/`. In every route path typed (a route, a changed path, an old address), each run of spaces becomes one hyphen, shown in the path and its hint as it is typed and in the field once it is left, and a `?` or `#` is refused with the reason and can't be saved. A save that works is announced in the dialog ("Blog article saved."), and so is a create, with the tab it opened ("Page created. Routes tab open."); the page data dialog names its kind in its messages. Adding a route in page data's Routes tab no longer opens the new route in the page data dialog's place, which left it titled Untitled and showing empty fields. The users dialog stacks its password fields, and `CwaUiInput`'s `revealable` adds a Show password toggle to a password field, used for new passwords in the users dialog and on the reset password page. A parent page not loaded yet is fetched so the depth switcher names it, showing its IRI until then. Opening a page no longer fetches it twice. A delete confirm still asks when the list of editing admins can't be read. A two-column `CwaUiFormSection` never leaves an empty cell: with an odd number of fields the first takes its own row. A field's static explanation in a dialog is behind its ⓘ instead of a line under it, and a dialog Toggle now shows its ⓘ. The add component dialog shows Add only once a component is open, with that component's icon beside its name and where it adds behind an ⓘ. A component's Delete button reads Delete, and one confirm offers what applies: Remove from here for a shared component, Discard unpublished changes for a draft of a live one, and Delete (from all N places), which deletes the draft and then the live component ([#482](https://github.com/components-web-app/cwa-nuxt-module/pull/482), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- Admin UI kit, step 7b: in-page editing. On a phone a long press opens the resource stack, as a bottom sheet; `CwaUiInlineEdit` edits short text where it sits on the page, `CwaUiInlineHandoff` puts a field in the manager bar whose Edit on page goes to the editor on the page (registered with the new `useCwaInlineEditor`) or opens a dialog, `CwaUiEditPlaceholder` shows an empty component, position or group in edit mode, and `CwaUiLinkPopover`, `CwaUiImageAlt`, `CwaUiImageSlots` and `CwaUiDayRangePicker` are new kit components. While a `CwaUiInlineEdit`'s save has failed, the editor is marked invalid and says "Not saved. Press Escape for Retry and Reset.", and Escape reverts and opens the manager bar's status on Retry. An error from an in-page editor now opens from the bar status as a popover naming the field and the reason, with Retry and Reset (the bar field's own status popover, shared); other fields still show the field. `useCwaInlineEditor` takes a `label` for that popover. Empty position and empty group placeholders show only in edit mode: a signed-in admin outside edit mode sees what a visitor sees, including nothing for a position whose component is only a draft. Their explanation is no longer inline: the placeholder shows its short label and action, and the message is behind an ⓘ that opens on hover, keyboard focus or tap and is the button's accessible description. Clicking a title's `CwaUiInlineEdit` selects its component (it asked to switch to the layout), Edit on page finds a TipTap editor built while it is being selected, and Escape returns to the bar even though the editor handles Escape itself. A long touch press opens the resource stack only in edit mode, and the browser keeps its own touch menu (copy link, save image) wherever no level is under the press; `CwaUiImageAlt` keeps the bar's layout and status for its upload (and a dialog's unsaved count and leave guard), its Alt chip stays level with the upload control when it shows an error, and with `altField` it reads the alt text it edits; a hover info popover stays open when clicked and closes with one Escape; an out-of-range numeric entity no longer breaks the `CwaUiInlineHandoff` preview; Enter that confirms an IME composition no longer commits `CwaUiInlineEdit` or applies the link URL; `CwaUiInlineEdit` lets an Escape it did not act on reach the page, and Space starts editing. In edit mode every component on the page is a keyboard tab stop named for it ("Body Text component"): Enter or Space selects it as a click does, Shift+F10 or the ContextMenu key opens its resource stack, and F6 moves between it and the manager bar's selected tab. The bar's tabs are a named tablist (`role="tab"`, `aria-selected`, the arrow keys, Home and End) controlling a tabpanel, in place of pressed toggle buttons. `useCwaInlineEditor` names an editable editor that has no name as a multi-line textbox, its `label` and the component's name ("Content, Body Text"), so the TipTap reference editor is named. These add about 32 B gzip to the entry and to visitors' preloads, for the keyboard access in `ManageableResource`. `CwaUiFileUpload` with no file draws one diagonal across its empty thumbnail square, so it no longer reads as an image still loading. `CwaUiMultiSelect` keeps an "N selected" count before the search while it is open (none when nothing is chosen), lists chosen options first, ticked, even while filtering, describes its input with the count and announces it when a choice changes it. Empty group, position and page-data slot placeholders show no text: their name is for screen readers, and why they are empty shows as a tooltip on hovering or focusing their +, which it describes ([#479](https://github.com/components-web-app/cwa-nuxt-module/pull/479), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- Admin UI kit, step 7 (first part): the right-click menu and the header's path selector are one internal resource stack, nested boxes in a popover. The innermost box's corner sits on the pointer, flipping corners near the window's edge; it lists only components, positions and groups by name, works by keyboard as a tree (Up/Down follow the screen, Left/Right go to the parent and child), shows 5 levels with Show N more parents, waits for the selection before closing and announces it, and closes on navigation and resize. A right-click on empty page or layout space shows the browser's menu. `utils/ContextMenu.vue` and `ResourceContextItem` are removed ([#477](https://github.com/components-web-app/cwa-nuxt-module/pull/477), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- Admin UI kit, step 6e: every kit field (Input, Textarea, Toggle, Number, Segmented, Select, MultiSelect, DatePicker, ResourceSearch) shows another editor's presence as a 2px inset ring and a name flag on the field's top edge, and reports yours unless it is disabled or read-only (a field that becomes disabled while focused reports leaving, and so does tabbing out of its menu or calendar). In the manager bar and in dialogs the flag sits in a layer above the fields, so the row never clips it; focusing a field someone else holds replaces their ring with your focus ring and keeps their flag up, saying they are editing it too. Pressing a disabled kit button that has a reason shows the reason, so touch screens reach it. The Group, Data Placeholder and Dynamic Component tabs are one bar row on the kit, and in development a manager tab that renders no `CwaUiManagerTab` logs a warning naming it ([#476](https://github.com/components-web-app/cwa-nuxt-module/pull/476), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- Admin UI kit, step 6d: site settings, the orphaned report and the users dialog. Site settings edits a local copy with one Save that counts its changes, and asks before Cancel, leaving the page or closing the tab while anything is unsaved; a refused setting shows the API's message on its field, settings that saved stay saved when another fails, and the canonical URL must be a full address. Purge, warm and orphan deletes confirm in the kit (Delete all and Delete everything ask for the count to be typed). The user modal is a kit dialog with Details, Password and Info, and deleting a user asks for their email; your own account's role and Delete are off, with the reason. `saveConfig` now resolves to the keys that failed, and its `apiState` and `totalRequests` are removed ([#475](https://github.com/components-web-app/cwa-nuxt-module/pull/475), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- The UI kit 6c lists after review: a new page, page data or layout asks before closing once something is typed, and Go to dynamic template asks too; a refused create shows its errors on the fields with the "wasn't saved" alert, not a toast; the layout choice lists every layout, and with none (or no template page for page data) the dialog says what to create first; a filtered list with nothing in it says so with Clear filters, and a page past the end moves to the last page; a route status shows a skeleton while it loads and "Status unavailable" with Retry when it fails; a template's count comes from the list; the create dialog stays open on the new page after Create. `CwaUiSearchField`, `CwaUiFilterToggle`, `CwaUiPagination` and `CwaUiListState` are internal and no longer registered ([#474](https://github.com/components-web-app/cwa-nuxt-module/pull/474), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- Admin UI kit, step 6c: the admin lists. Pages, page data, layouts, routes and users are tables with a search field, Static/Dynamic filters, a Sort select and a create button in one toolbar, skeleton rows while loading, an empty state, a danger alert with Retry that keeps the previous rows, and `CwaUiPagination` (20 per page, was 5). A row opens its item's settings; there is no ⋮. Pages show their route's status or Template · N pages, which needs api-components-bundle 2.0.0-alpha.42. Creating a page, page data or layout uses the kit dialog; `PageAdminModal` and `PageDataAdminModal` are removed ([#474](https://github.com/components-web-app/cwa-nuxt-module/pull/474), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- Admin UI kit, step 6b: the page settings' Routes tab. The tab shows the path with Copy and a Live, Scheduled, Not live, Inherited scheduled or Inherited not live badge, and Edit route, Redirect to, Redirected from and Child routes open as sub-views with their own Save. Scheduled needs a date before it saves, Use this fills the recommended path without saving, and changing a path offers to change the child routes under it. `CwaUiTree` is new, and `CwaUiDialog` lets a sub-view take over the footer and confirm before you leave it ([#473](https://github.com/components-web-app/cwa-nuxt-module/pull/473), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- The Routes tab after review: a refused route delete shows as not deleted with Retry, a refused save lists every reason the API gave, child routes load six at a time for the rows shown and a failed one offers Retry, a new path waits until the child routes are checked, a page with no route offers no old address, and Edit settings on a child route closes the modal and opens past the editing guard. A dialog sub-view's changes are named in the dialog's one discard confirm, `CwaUiTree`'s Enter never runs a delete and it emits `shown`, Alt+Left in a text field stays in the field, and `useItemPage`'s `deleteResource` returns whether it deleted ([#473](https://github.com/components-web-app/cwa-nuxt-module/pull/473), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- The Ui tab and the add component dialog read a component's UI names and styles even when its chunk has already loaded, never leave its detached instance mounted, and offer no styles for a component that cannot render; a component's `image` is used as given only when it is a `/…` or `http(s):` URL, and anything else (`~/assets/hero.webp`) is imported as an asset ([#472](https://github.com/components-web-app/cwa-nuxt-module/pull/472), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- Admin UI kit, step 6a+: the add component dialog. Search has focus on open, the components already in the group are chips, the list is sectioned by each component's `group`, and a click or Enter opens a detail view where you choose UI and Style (sent in the create request) or a Dynamic position's data type and field; only Add adds. `CwaUiSubView`, `CwaUiCombobox`, `CwaUiDialog`'s `flush` and footer slot and `CwaUiSelect`'s `disabledReason` are new. Icons come from `cwa.resources.<Name>.icon` (a component kind or `lucide:<name>`), `image` or `<Name>/preview.webp`, written to an admin-only template; `@iconify-json/lucide` is a new dependency. HTML in a component's `description` is now shown as plain text, with a development warning ([#472](https://github.com/components-web-app/cwa-nuxt-module/pull/472), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- The admin kit's Alert, Dialog (close, tabs, the failed Save's field links), Number steps, Segmented, Select, Textarea, Toggle, field info button, bar status and manager tabs draw their keyboard focus ring, which was invisible ([#470](https://github.com/components-web-app/cwa-nuxt-module/pull/470), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- Admin UI kit, step 6d (sign-in and account pages): sign-in, forgot password, reset password, verify email and confirm new email use the kit's input, button and alerts, each with a heading; `CwaUiInput` takes `name`, `autocomplete` and `required`, keeps a value a password manager filled in before hydration when bound by `v-model` with `autocomplete` not `off` (never for `field` or `:model`), and shows `invalid` as the line below the field in a dialog or page; reset password announces and focuses its field errors, forgot and reset password focus the success message, `CwaUiAlert` and the auth page links draw their focus ring (`outline-none` had hidden it), and `CwaAuthLoginPage` takes `:main="false"` for a layout that already has a `<main>`; the internal auth `InputField` is removed. The sign-in and account pages' copy is sentence case: the layer's sign-in button is "Sign in" (an app passing its own `submit-button-text` keeps it), and the buttons read "Reset password", "Back to login", "Go to login" and "Verify email"; tests matching the old title-case text exactly need updating ([#471](https://github.com/components-web-app/cwa-nuxt-module/pull/471), [9717884d](https://github.com/components-web-app/cwa-nuxt-module/commit/9717884d), [09e3fcd6](https://github.com/components-web-app/cwa-nuxt-module/commit/09e3fcd6), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- Opening a page from the Routes list (`/_cwa/routes/<iri>`) shows the page's own settings (Reference, Layout, Page UI, page type, its depths and its delete) instead of a data page's, in one overlay ([a375d8bd](https://github.com/components-web-app/cwa-nuxt-module/commit/a375d8bd), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- Admin UI kit, step 6a: the dialog and Save. `CwaUiDialog` (tabs, a Save that counts the changes it sends, a failed Save's alert listing each field, and a discard check on close), `CwaUiFormSection`, `CwaUiAlert`, `CwaUiTextarea` and `useCwaConfirm()` with a typed confirm; `useItemPage` returns the dialog's `form`, showing a 422's violations and a 412's conflicts on their fields from local state. The page settings modal uses them: nothing saves until Save (the page type no longer saves on its own), and Info's "Delete this page" asks you to type the page name, counting the template's pages and their addresses afresh ([#470](https://github.com/components-web-app/cwa-nuxt-module/pull/470), [#461](https://github.com/components-web-app/cwa-nuxt-module/issues/461))
- **Breaking for apps:** `CwaUiSelect` is rebuilt on reka-ui and takes one choice: `multiple` and `popper` are gone (use `CwaUiMultiSelect` for several), option values must be strings, and an option with a `null` or no value needs `nullable`, which shows it as the None option named by its label unless `noneLabel` is set; it shows co-editing presence when bound with `:model` ([#469](https://github.com/components-web-app/cwa-nuxt-module/pull/469), [#460](https://github.com/components-web-app/cwa-nuxt-module/issues/460))
- Admin UI kit, step 5: the bar controls. `CwaUiSelect` (now on reka-ui), `CwaUiMultiSelect`, `CwaUiResourceSearch`, `CwaUiSegmented`, `CwaUiFileUpload` and `CwaUiLinkInput` (Page or URL; a valid URL saves as you type, and the first save after switching clears the other option with Undo), with `useCwaResourceFieldGroup` and `CwaUiEitherOr`; `CwaUiDatePicker` takes a `label` and binds like the other fields; `useCwaResourceModel` takes a typed `get`/`set` mapping, `valid` and `alsoSend`; `useCwaResourceUpload` adds `state`, `retry`, `reset` and `file`. A model's `valid` keeps an invalid value from every send (the debounce, Retry, Keep mine, a publish), and Link's hidden option is let go once the other saves. The Ui and Info tabs use them (a new UI clears the styles in the same PATCH), and on a phone the bar's Publish now reads Publish and the shared badge shows its count ([#469](https://github.com/components-web-app/cwa-nuxt-module/pull/469), [#460](https://github.com/components-web-app/cwa-nuxt-module/issues/460))
- Admin UI kit, step 4: the manager bar. `CwaUiInput`, `CwaUiToggle` and `CwaUiNumber` bind by `field="…"`, `:model` or `v-model` and show each field's save state as an edge line with Retry and Reset; `CwaUiManagerTab` lays a tab out in one row; `CwaUiButton` takes `options` for a split ⋮ menu (`CwaUiMenu`). The Publish and Order tabs use them: Publish now, Schedule and Cancel schedule are in the bar's pinned button, the bar's status shows saving and fields to fix, and Order's Move up and Move down are a position field. A publish or reorder the API refuses shows as not saved with Retry, never as saved, and on touch the bar's tab row is 2.75rem ([#468](https://github.com/components-web-app/cwa-nuxt-module/pull/468), [#459](https://github.com/components-web-app/cwa-nuxt-module/issues/459))
- Admin UI kit, step 3: each bar field's save state is kept in the resources store; `useCwaResourceModel` adds `state`, `retry()` and `reset()` (`states` and `resetValue` are deprecated), sends one save at a time with the newest value queued, and sends a change to the component it was typed into even when the selection moves within the debounce (it could be saved into the newly selected one); `useItemPage` keeps local edits through a re-fetch ([#466](https://github.com/components-web-app/cwa-nuxt-module/pull/466), [#458](https://github.com/components-web-app/cwa-nuxt-module/issues/458))
- Admin UI kit, step 2: `useCwaToast()` raises toasts (success, info, warning, error; actions; upsert by `id`; at most 3 at once, the rest waiting), loaded when the admin header mounts; request errors use them and now stay until dismissed instead of going after 6 seconds ([#464](https://github.com/components-web-app/cwa-nuxt-module/pull/464), [#457](https://github.com/components-web-app/cwa-nuxt-module/issues/457))
- Admin UI kit, step 1: the kit's colour, type, spacing and motion tokens (dark, contrast checked in a spec; only the tokens a utility uses are in `cwa.css`), and `CwaUiButton` (with `disabledReason`), `CwaUiSpinner` and `CwaUiBadge`. The admin's `danger` colour was an undefined variable, so its error text was the surrounding colour; it is now red, the kit's red-300. `danger-dark` (the warning alert's fill and outline) was transparent for the same reason and is now red-800 at 80%. `ease-out` is the kit's curve ([#463](https://github.com/components-web-app/cwa-nuxt-module/pull/463), [#456](https://github.com/components-web-app/cwa-nuxt-module/issues/456))

## [2.0.0-alpha.32] - 2026-10-31

- Changing a user's email in the admin asks for your own current password and sends it as `oldPassword`; a wrong or missing password is shown on the field. Needs api-components-bundle 2.0.0-alpha.40, which also sends the email-change confirmation to the new address ([#451](https://github.com/components-web-app/cwa-nuxt-module/pull/451), [#449](https://github.com/components-web-app/cwa-nuxt-module/issues/449))
- The component group synchroniser only creates or updates groups for an admin; a signed-in non-admin's page load no longer sends writes that api-components-bundle#569 refuses with a 403 ([#450](https://github.com/components-web-app/cwa-nuxt-module/pull/450), [#448](https://github.com/components-web-app/cwa-nuxt-module/issues/448))
- An admin can select and move a page-data slot's component straight after navigating between pages that share a template; before, a component the manifest showed before the position's re-fetch landed was not counted as the position's, so its clicks missed the position and Move said "Nothing can be placed here" ([#445](https://github.com/components-web-app/cwa-nuxt-module/pull/445), [#443](https://github.com/components-web-app/cwa-nuxt-module/issues/443))
- Dependencies updated to their latest versions, including set-cookie-parser 3.2.2 ([d83192bb](https://github.com/components-web-app/cwa-nuxt-module/commit/d83192bb))

## [2.0.0-alpha.31] - 2026-10-30

- Dependencies updated to their latest versions, including pinia 4.1, `@pinia/nuxt` 1.0.3, the Nuxt SEO modules and `vuejs-confirm-dialog` 1.1, for the fast-uri, seroval, zod, qs and other advisories; `@nuxt/kit` and `@nuxt/schema` still accept 4.6.0 or later ([c5966b1a](https://github.com/components-web-app/cwa-nuxt-module/commit/c5966b1a))

## [2.0.0-alpha.30] - 2026-10-23

- A model-bound field (`useCwaResourceModel`) whose Keep mine is chosen while its refused save (a 412) is still settling sends its value again; before, the model dropped it as a duplicate of the refused request and showed the stored value from before the typing, which the TipTap reference then applied, losing every admin's typing for a moment ([e75b4561](https://github.com/components-web-app/cwa-nuxt-module/commit/e75b4561), [#435](https://github.com/components-web-app/cwa-nuxt-module/issues/435))
- The playground's TipTap reference no longer starts a Yjs session for a Body Text not added yet: it asked `/_/collaboration_states` for the `__new__` placeholder, which the API answers with a 500, and now edits it on its own until it is added; an app that copied `TipTapHtmlEditor.vue` should copy it again ([#483](https://github.com/components-web-app/cwa-nuxt-module/pull/483), [#435](https://github.com/components-web-app/cwa-nuxt-module/issues/435))
- The playground's TipTap reference: on a page showing the same field twice, the second editor no longer applies its own tab's save over what another admin typed meanwhile, which deleted that typing for everyone; an app that copied it should copy `TipTapHtmlEditor.vue` and `tiptap/y-session.ts` again ([9e2836be](https://github.com/components-web-app/cwa-nuxt-module/commit/9e2836be), [#435](https://github.com/components-web-app/cwa-nuxt-module/issues/435))

## [2.0.0-alpha.29] - 2026-10-23

- A change typed in any model-bound field (`useCwaResourceModel`) whose resource another window's save moved to a draft before it was sent is no longer sent a second time, to the live resource, when the field returns to it (for example after a publish), which created a stray draft with the old value ([5949d187](https://github.com/components-web-app/cwa-nuxt-module/commit/5949d187), [cc156460](https://github.com/components-web-app/cwa-nuxt-module/commit/cc156460), [#435](https://github.com/components-web-app/cwa-nuxt-module/issues/435))
- Admin saves and deletes send `If-Match` with the stored `_metadata.version`, one at a time per resource in a tab; a 412 shows the field's Use theirs / Keep mine conflict (moving to the other admin's draft when there is one) for an admin with real-time on, and an error otherwise; Mercure updates with a lower version than the stored copy are dropped. Needs api-components-bundle 2.0.0-alpha.36 or later, whose CORS must allow `If-Match` for a cross-origin app ([460ba188](https://github.com/components-web-app/cwa-nuxt-module/commit/460ba188), [api-components-bundle#561](https://github.com/components-web-app/api-components-bundle/issues/561))
- `useCwaRealtime(iri).peers` entries carry the window's `clientId` (`RealtimePeer`), so an editor can tell which window joined or left ([8570bf57](https://github.com/components-web-app/cwa-nuxt-module/commit/8570bf57), [#435](https://github.com/components-web-app/cwa-nuxt-module/issues/435))
- The playground's TipTap reference edits collaboratively with Yjs over `useCwaRealtime`: admins typing in the same field at once merge keystroke by keystroke with live cursors and shared-safe undo, each window saves its own typing (so Publish includes it) while one saves the merge, a change saved from outside is applied for everyone, no event exceeds the API's 16 KB limit, and the Yjs state is kept in the API's `/_/collaboration_states` ([8570bf57](https://github.com/components-web-app/cwa-nuxt-module/commit/8570bf57), [#435](https://github.com/components-web-app/cwa-nuxt-module/issues/435))
- **Upgrade, for an app that copied the TipTap reference:** copy `components/TipTapHtmlEditor.vue` and `tiptap/co-editing.ts`, `y-sync.ts`, `y-seed.ts`, `y-session.ts`, `y-state.ts` and `y-cursors.ts` again, with their specs; add `yjs`, `@tiptap/extension-collaboration` (on your other TipTap packages' version) and `@tiptap/y-tiptap`; pass the editor a `field` (`field="html"`). Needs api-components-bundle 2.0.0-alpha.37 or later ([8570bf57](https://github.com/components-web-app/cwa-nuxt-module/commit/8570bf57), [#435](https://github.com/components-web-app/cwa-nuxt-module/issues/435))
- A selected component whose draft another admin's first save created is edited as that draft, as the page already shows it; before, the tab kept the live version on screen and its next save overwrote that first save ([b4638e35](https://github.com/components-web-app/cwa-nuxt-module/commit/b4638e35), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- The playground's TipTap reference keeps spaces typed in a row when loading and when another admin's save arrives (`parseOptions: { preserveWhitespace: true }`, passed on to `applyRemoteContent`); an app that copied `TipTapHtmlEditor.vue` and `tiptap/co-editing.ts` should copy them again ([274b5907](https://github.com/components-web-app/cwa-nuxt-module/commit/274b5907), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))

## [2.0.0-alpha.28] - 2026-10-22

- Presence sends `editing` with the field in focus, and while a save or a group write for the selected component is waiting or in flight ([9b7efa52](https://github.com/components-web-app/cwa-nuxt-module/commit/9b7efa52), [c6655b04](https://github.com/components-web-app/cwa-nuxt-module/commit/c6655b04), [bcca4248](https://github.com/components-web-app/cwa-nuxt-module/commit/bcca4248), [644c3184](https://github.com/components-web-app/cwa-nuxt-module/commit/644c3184), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- `useCwaResourceModel` returns `focus()`, `blur()`, `focusedBy` (the other admins with that field in focus, in their colour, with a display `name` and the `clientIds` of their windows in it; type `FocusedPeer`) and `focusListeners` to `v-bind` on a custom editor's root (focus is also taken on pointerdown, for controls Safari does not focus on click, and kept on a pointerdown outside while focus stays inside, as on an editor's own menus); `CwaUiFormInput`, `CwaUiFormToggle` and `CwaUiSelect` with `:model` bind them, except while disabled ([f7e17d5d](https://github.com/components-web-app/cwa-nuxt-module/commit/f7e17d5d), [fdc5ab72](https://github.com/components-web-app/cwa-nuxt-module/commit/fdc5ab72), [eaedc95c](https://github.com/components-web-app/cwa-nuxt-module/commit/eaedc95c), [e0e38a98](https://github.com/components-web-app/cwa-nuxt-module/commit/e0e38a98), [52ac8f89](https://github.com/components-web-app/cwa-nuxt-module/commit/52ac8f89), [c6655b04](https://github.com/components-web-app/cwa-nuxt-module/commit/c6655b04), [7fa63882](https://github.com/components-web-app/cwa-nuxt-module/commit/7fa63882), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- `useCwaRealtime<Events>(iri)` returns `send(event, data)` and `on(event, handler)` for an app's own real-time events between admins (TipTap cursors, for example), typed by an `Events` map (`RealtimeEvents`, `RealtimeEventHandler`, `RealtimeMessage`): `send` returns `false` and sends nothing for a visitor or while the real-time connection is down, and a tab sends one real-time request at a time, at most 8 a second, presence first, a waiting send keeping only its newest data per resource and event; `on`'s handler gets one message (`clientId`, `user`, `name`, `isSelf`, `colour`, `event`, `data`, `sentAt`), hears other tabs only, draft and published as one, and a handler that throws is logged without stopping the others; `presence` and `cwa:*` names are reserved ([34651384](https://github.com/components-web-app/cwa-nuxt-module/commit/34651384), [eaedc95c](https://github.com/components-web-app/cwa-nuxt-module/commit/eaedc95c), [a705681f](https://github.com/components-web-app/cwa-nuxt-module/commit/a705681f), [8ab0f674](https://github.com/components-web-app/cwa-nuxt-module/commit/8ab0f674), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- `useCwaRealtime(iri).peers` lists the other admins on a resource, draft and published as one, with their display `name`, state, field, expiry, presence colour, `idle`, and `isSelf` with `device` for your own other windows ([839902f8](https://github.com/components-web-app/cwa-nuxt-module/commit/839902f8), [d1ffb2d7](https://github.com/components-web-app/cwa-nuxt-module/commit/d1ffb2d7), [ef67619f](https://github.com/components-web-app/cwa-nuxt-module/commit/ef67619f), [95e71525](https://github.com/components-web-app/cwa-nuxt-module/commit/95e71525), [52ac8f89](https://github.com/components-web-app/cwa-nuxt-module/commit/52ac8f89), [c6655b04](https://github.com/components-web-app/cwa-nuxt-module/commit/c6655b04), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- In edit mode, what another admin on the same page has selected or is editing is outlined in their colour with a name flag that fades after 3 seconds and shows again on hover; the header list says "Editing" ([93589770](https://github.com/components-web-app/cwa-nuxt-module/commit/93589770), [55091576](https://github.com/components-web-app/cwa-nuxt-module/commit/55091576), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- `CwaUiRemoteChangeConflict` (`:change`, a model's `remoteChange`, which carries who made it as a display `name`) shows the "Use theirs / Keep mine" choice beside an app's own editor, as the kit fields do; the playground's HtmlContent is the TipTap reference, with live cursors over `useCwaRealtime`'s `send`/`on` ([839902f8](https://github.com/components-web-app/cwa-nuxt-module/commit/839902f8), [6017aacf](https://github.com/components-web-app/cwa-nuxt-module/commit/6017aacf), [dcff94ca](https://github.com/components-web-app/cwa-nuxt-module/commit/dcff94ca), [d557590b](https://github.com/components-web-app/cwa-nuxt-module/commit/d557590b), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- `CwaUiFieldPresence` (`:model`) wraps a field in a thin outline with the name of whoever else has it focused; `CwaUiFormInput`, `CwaUiFormToggle` and `CwaUiSelect` with `:model` use it ([36e143e2](https://github.com/components-web-app/cwa-nuxt-module/commit/36e143e2), [072096e2](https://github.com/components-web-app/cwa-nuxt-module/commit/072096e2), [e050003a](https://github.com/components-web-app/cwa-nuxt-module/commit/e050003a), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- The delete confirms say who else is editing the resource ([cacc589b](https://github.com/components-web-app/cwa-nuxt-module/commit/cacc589b), [ec0f83cc](https://github.com/components-web-app/cwa-nuxt-module/commit/ec0f83cc), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- Presence goes idle while the tab is hidden or after 5 minutes without input, and carries a device label such as "Chrome on macOS"; idle admins are dimmed in the header and not outlined, and your own other windows show as "You (other window)" with their device, never counted as another editor ([839902f8](https://github.com/components-web-app/cwa-nuxt-module/commit/839902f8), [0f429b8a](https://github.com/components-web-app/cwa-nuxt-module/commit/0f429b8a), [68433a2e](https://github.com/components-web-app/cwa-nuxt-module/commit/68433a2e), [ef67619f](https://github.com/components-web-app/cwa-nuxt-module/commit/ef67619f), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- A conflict from your own other window says "You (other window) changed this"; `RemoteUser` gains `isSelf` ([0f166f80](https://github.com/components-web-app/cwa-nuxt-module/commit/0f166f80), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- **Upgrade, for an app with its own field editor such as TipTap:** give it the field's `useCwaResourceModel` and wrap it in `<CwaUiFieldPresence :model v-bind="model.focusListeners">`, show `<CwaUiRemoteChangeConflict v-if="remoteChange" :change="remoteChange">` beside it, and apply a remote save without moving the caret or adding to undo history; for live cursors, `send` and `on` a `selection` event through `useCwaRealtime(iri)`. Copy the playground's `components/TipTapHtmlEditor.vue`, `components/TipTap/BubbleMenuButton.vue` and `tiptap/co-editing.ts`, with their specs. Kit fields with `:model` need nothing, and no bundle beyond 2.0.0-alpha.35 is needed ([d557590b](https://github.com/components-web-app/cwa-nuxt-module/commit/d557590b), [6017aacf](https://github.com/components-web-app/cwa-nuxt-module/commit/6017aacf), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))

## [2.0.0-alpha.27] - 2026-10-21

- The admin header shows who else is here: an avatar per admin on this page in their colour, "+N elsewhere", and a list of each one's page and what they have selected, linked; "Live editing paused" while the real-time connection is down ([b6c735af](https://github.com/components-web-app/cwa-nuxt-module/commit/b6c735af), [416888d1](https://github.com/components-web-app/cwa-nuxt-module/commit/416888d1), [d5165bab](https://github.com/components-web-app/cwa-nuxt-module/commit/d5165bab), [891fa5f5](https://github.com/components-web-app/cwa-nuxt-module/commit/891fa5f5), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- A co-editing conflict names the admin who made the change instead of "Someone" when they are on the site ([b6c735af](https://github.com/components-web-app/cwa-nuxt-module/commit/b6c735af), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- Admins announce their presence with `POST /_/realtime` (api-components-bundle 2.0.0-alpha.35 or later); an API with the endpoint turned off gets one warning and no further requests ([b6c735af](https://github.com/components-web-app/cwa-nuxt-module/commit/b6c735af), [274c774a](https://github.com/components-web-app/cwa-nuxt-module/commit/274c774a), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))

## [2.0.0-alpha.26] - 2026-10-21

- Real-time co-editing for admins: another admin's saved draft appears in place, and a field you are changing offers "Use theirs / Keep mine"; visitors keep the outdated notice ([937a73db](https://github.com/components-web-app/cwa-nuxt-module/commit/937a73db), [ecbd27ae](https://github.com/components-web-app/cwa-nuxt-module/commit/ecbd27ae), [ec646400](https://github.com/components-web-app/cwa-nuxt-module/commit/ec646400), [94908ae2](https://github.com/components-web-app/cwa-nuxt-module/commit/94908ae2), [33c11503](https://github.com/components-web-app/cwa-nuxt-module/commit/33c11503), [7dcc4138](https://github.com/components-web-app/cwa-nuxt-module/commit/7dcc4138), [ff435de8](https://github.com/components-web-app/cwa-nuxt-module/commit/ff435de8), [b9a31a33](https://github.com/components-web-app/cwa-nuxt-module/commit/b9a31a33), [2371595e](https://github.com/components-web-app/cwa-nuxt-module/commit/2371595e), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- A component removed by someone else is deselected, and unsaved edits to a draft published elsewhere go to a new draft ([937a73db](https://github.com/components-web-app/cwa-nuxt-module/commit/937a73db), [94908ae2](https://github.com/components-web-app/cwa-nuxt-module/commit/94908ae2), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- **Breaking:** admin writes send `X-CWA-Client-Id`, so the API's CORS `allow_headers` must include it; `cwa.realtime.enabled: false` turns co-editing off. Needs api-components-bundle 2.0.0-alpha.35 or later (`_metadata.lastWrite`) ([#559](https://github.com/components-web-app/api-components-bundle/issues/559), [#560](https://github.com/components-web-app/api-components-bundle/pull/560)) ([937a73db](https://github.com/components-web-app/cwa-nuxt-module/commit/937a73db), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- `onRemoteChange(iri, handler)` tells a component when another admin's saved draft of that resource arrives, with the changed fields and an `accept()` ([20bd455f](https://github.com/components-web-app/cwa-nuxt-module/commit/20bd455f), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))
- `CwaUiFormInput`, `CwaUiFormToggle` and `CwaUiSelect` take `:model` (the return of `useCwaResourceModel`), which shows a co-editing conflict beside the control; `useCwaResourceModel` also returns `remoteChange` ([8eee851a](https://github.com/components-web-app/cwa-nuxt-module/commit/8eee851a), [7dcc4138](https://github.com/components-web-app/cwa-nuxt-module/commit/7dcc4138), [#429](https://github.com/components-web-app/cwa-nuxt-module/issues/429))

## [2.0.0-alpha.25] - 2026-10-20

- Clone and Move: clicking a target outlines it blue dashed and opens a menu at the click point instead of a dialog; a disabled option's reasons are behind its ⓘ, "Nothing can be placed here" when nothing is allowed, notes on one muted line, and "Edit the shared layout?" / "Edit the page?" is asked once an option in the other scope is picked ([#427](https://github.com/components-web-app/cwa-nuxt-module/pull/427), [#426](https://github.com/components-web-app/cwa-nuxt-module/issues/426))
- The yellow clone highlight and the shared outline no longer show above the admin header when the page scrolls ([67fe3e1e](https://github.com/components-web-app/cwa-nuxt-module/commit/67fe3e1e))
- The package now ships its MIT licence text (`LICENSE`) ([360ec7af](https://github.com/components-web-app/cwa-nuxt-module/commit/360ec7af), [#425](https://github.com/components-web-app/cwa-nuxt-module/issues/425))

## [2.0.0-alpha.24] - 2026-10-19

- No more "No Mercure rel in link header" error for resource manifest responses, which never carry one; a hub that is never found is still reported when Mercure starts ([3cf6de94](https://github.com/components-web-app/cwa-nuxt-module/commit/3cf6de94))
- Clicking **Shared · N places** lists where the component is used: the layout, or each page it shows on, linked (marking this page), with "and N more"; links work while editing. Needs api-components-bundle 2.0.0-alpha.32 or later (api-components-bundle [#531](https://github.com/components-web-app/api-components-bundle/issues/531)); before it the badge stays a count ([#420](https://github.com/components-web-app/cwa-nuxt-module/pull/420), [#416](https://github.com/components-web-app/cwa-nuxt-module/issues/416))
- Move goes through the API's atomic `POST {component}/move`, also into an empty page-data slot, out of one, and into the same slot on another page-data page; an occupied slot is a disabled target. **Move now needs api-components-bundle 2.0.0-alpha.32 or later** (#526) ([#421](https://github.com/components-web-app/cwa-nuxt-module/pull/421), [#415](https://github.com/components-web-app/cwa-nuxt-module/issues/415))
- A shared component shows **Shared · N places** beside the publish button, and its other copies on the page get a faint outline while it is selected ([#418](https://github.com/components-web-app/cwa-nuxt-module/pull/418), [#416](https://github.com/components-web-app/cwa-nuxt-module/issues/416))
- Cloning a component deleted elsewhere now ends clone mode with "no longer exists" when the API answers 400 "Item not found", as it does, not only 404 ([cdd23c41](https://github.com/components-web-app/cwa-nuxt-module/commit/cdd23c41), [#411](https://github.com/components-web-app/cwa-nuxt-module/issues/411))
- Clone and Move: the placed instance flashes and is selected; the instance started from is outlined solid; the dialog names the anchor and the bar names the content; the scope question ("Edit the shared layout?" / Edit layout) is asked only when something can be placed, and shared reasons are said once by display name; enabled options look different from disabled ones; the ⋮ button is named "More actions"; "Use here" on an occupied page-data slot warns "This replaces …"; "Remove from this location only" deletes through the group's write queue ([#417](https://github.com/components-web-app/cwa-nuxt-module/pull/417), [#414](https://github.com/components-web-app/cwa-nuxt-module/issues/414), [#415](https://github.com/components-web-app/cwa-nuxt-module/issues/415))

## [2.0.0-alpha.23] - 2026-10-19

- Move: a component's ⋮ menu offers Move, which works like Clone but relocates the clicked instance's position (`PATCH` with `componentGroup` and `after`/`before`); page-data slots are not supported yet ([#413](https://github.com/components-web-app/cwa-nuxt-module/pull/413), [#409](https://github.com/components-web-app/cwa-nuxt-module/issues/409))
- Clone mode: fixes to navigation, redirects, the scope confirm, right-clicks, the overlay and highlights; no `?published=` when deleting a resource that is not publishable; a confirm closed with Escape counts as Cancel; clone mode starts with Enable Navigation on and turns it off on arriving at another page, and the Cloning bar says what to do next; the highlight is redrawn after a page is shown from the route cache; the shared delete dialog focuses Remove from this location only, styles Delete from all as a danger, and counts Escape as Cancel; a clone into the layout always says it appears on every page ([#410](https://github.com/components-web-app/cwa-nuxt-module/pull/410), [#157](https://github.com/components-web-app/cwa-nuxt-module/issues/157))

## [2.0.0-alpha.22] - 2026-10-18

- The route cache keeps 200 routes by default instead of 50, so more pages revisit instantly; set `cwa.routeCacheLimit` to change it ([#259](https://github.com/components-web-app/cwa-nuxt-module/issues/259), [2c125fcb](https://github.com/components-web-app/cwa-nuxt-module/commit/2c125fcb))
- Each `<CwaComponentGroup>` finds its group by reference in constant time, instead of the lookup being rebuilt over every stored group whenever a group is saved, so a navigation no longer slows down as more pages are cached. The resources store's `componentGroupByReference` getter is now a function of the reference rather than a `Map`; `$cwa.resources.getComponentGroupByReference` is unchanged ([#259](https://github.com/components-web-app/cwa-nuxt-module/issues/259), [a8529041](https://github.com/components-web-app/cwa-nuxt-module/commit/a8529041))
- Storing a resource the store has not seen yet no longer slows down as the store grows: the store checks its list of IRIs through a `Set` ([#259](https://github.com/components-web-app/cwa-nuxt-module/issues/259), [37b94f16](https://github.com/components-web-app/cwa-nuxt-module/commit/37b94f16))
- Evicting a route from the route cache costs only the resources it evicts: each resource counts the cached routes that list it, so a `routeCacheLimit` of about 200 stays fast ([#259](https://github.com/components-web-app/cwa-nuxt-module/issues/259), [e5abadbe](https://github.com/components-web-app/cwa-nuxt-module/commit/e5abadbe))
- **Clone a component** ([#157](https://github.com/components-web-app/cwa-nuxt-module/issues/157)): the same component, with the same IRI, shown in another position, so an edit or a publish applies everywhere. The manager bar's dots menu offers **Clone** for a saved component, even when its own group is full ([4b2bfceb](https://github.com/components-web-app/cwa-nuxt-module/commit/4b2bfceb))
- Clone mode shows a "Cloning" bar with Cancel under the admin header, and the header's Enable Navigation toggle; it stays on across navigation, and ends on Cancel, Escape, leaving edit mode or signing out ([#157](https://github.com/components-web-app/cwa-nuxt-module/issues/157), [07b39ad1](https://github.com/components-web-app/cwa-nuxt-module/commit/07b39ad1))
- Every on-screen instance of a selected component is outlined, and in clone mode every instance of the component being cloned is highlighted ([#157](https://github.com/components-web-app/cwa-nuxt-module/issues/157), [a3c96253](https://github.com/components-web-app/cwa-nuxt-module/commit/a3c96253), [12fa5c38](https://github.com/components-web-app/cwa-nuxt-module/commit/12fa5c38))
- In clone mode a click opens a dialog offering what adding a component offers there (Add before/after, Add to Start/End, Add here, Use here on a page-data slot), with every refused option disabled and its reasons, and names the layout or page scope. A container can't be offered inside itself; the server-side refusal of cycles needs api-components-bundle [#502](https://github.com/components-web-app/api-components-bundle/issues/502), and cloning works without it ([#157](https://github.com/components-web-app/cwa-nuxt-module/issues/157), [048dacbe](https://github.com/components-web-app/cwa-nuxt-module/commit/048dacbe), [12fa5c38](https://github.com/components-web-app/cwa-nuxt-module/commit/12fa5c38))
- A clone posts the position through the group's write queue and reads the group order once; a refusal (422) is shown and keeps clone mode on, and a source that no longer exists ends it ([#157](https://github.com/components-web-app/cwa-nuxt-module/issues/157), [82d6f222](https://github.com/components-web-app/cwa-nuxt-module/commit/82d6f222), [12fa5c38](https://github.com/components-web-app/cwa-nuxt-module/commit/12fa5c38))
- Deleting a component used in several locations asks whether to delete it from all of them or remove it from this location only, and the Info tab shows "Used in X locations" ([#157](https://github.com/components-web-app/cwa-nuxt-module/issues/157), [1619af74](https://github.com/components-web-app/cwa-nuxt-module/commit/1619af74))
- The resources store's `resourcesByType` getter is removed; nothing read it but a position delete, which now falls back to the component groups index ([#259](https://github.com/components-web-app/cwa-nuxt-module/issues/259), [acd9c97e](https://github.com/components-web-app/cwa-nuxt-module/commit/acd9c97e))
- A Mercure update that arrives during a navigation no longer slows it down as more pages are cached: it waits only for the resources on screen, not every stored one ([#259](https://github.com/components-web-app/cwa-nuxt-module/issues/259), [4dfac773](https://github.com/components-web-app/cwa-nuxt-module/commit/4dfac773))
- Each `<CwaComponentGroup>` finds its group without scanning every stored resource on each response, and deleting a position edits only its own group ([#259](https://github.com/components-web-app/cwa-nuxt-module/issues/259), [19940eb7](https://github.com/components-web-app/cwa-nuxt-module/commit/19940eb7))
- Resources are stored without the JSON-LD `@context` embedded in their `_metadata`, about a fifth smaller in memory and in the SSR payload ([#259](https://github.com/components-web-app/cwa-nuxt-module/issues/259), [3b5ac5be](https://github.com/components-web-app/cwa-nuxt-module/commit/3b5ac5be))

## [2.0.0-alpha.21] - 2026-10-18

- Dependencies updated to Nuxt 4.6.2 and Vue 3.5.44; `@nuxt/kit` and `@nuxt/schema` still accept 4.6.0 or later ([4eb12643](https://github.com/components-web-app/cwa-nuxt-module/commit/4eb12643))
- **For api-components-bundle [2.0.0-alpha.27](https://github.com/components-web-app/api-components-bundle/releases/tag/2.0.0-alpha.27) ([#492](https://github.com/components-web-app/api-components-bundle/issues/492)); also safe with older bundles.** A visitor sees a component appear live when it is published into a static position: the position's Mercure update now also fetches the component it points to ([#402](https://github.com/components-web-app/cwa-nuxt-module/pull/402))
- A browser whose admin session expires during a navigation reconnects Mercure, so it no longer keeps a connection authorised with the admin's grants while signed out. Safe with any bundle version; the full fix needs api-components-bundle [2.0.0-alpha.27](https://github.com/components-web-app/api-components-bundle/releases/tag/2.0.0-alpha.27), which expires the Mercure cookie on logout and on a failed `/me` (with an older bundle the reconnect re-sends the same cookie, so nothing gets worse) ([api-components-bundle#494](https://github.com/components-web-app/api-components-bundle/issues/494), [be1d52e9](https://github.com/components-web-app/cwa-nuxt-module/commit/be1d52e9))

## [2.0.0-alpha.20] - 2026-10-17

- **Needs api-components-bundle [2.0.0-alpha.25](https://github.com/components-web-app/api-components-bundle/releases/tag/2.0.0-alpha.25) ([#484](https://github.com/components-web-app/api-components-bundle/issues/484)); do not pair it with an older bundle, which ignores the request body and flushes everything.** The page settings modal's Info tab can purge the cache of the page on screen alone: its route, every resource it is built from, and its manifest, in one request. Purging all cached data is now presented as a last resort ([cdcd3c82](https://github.com/components-web-app/cwa-nuxt-module/commit/cdcd3c82))
- A server render is no longer cached when a component fetch still fails with a 5xx or a network error after its retry, or the wait for a resource times out: the page went out with components missing and a long `s-maxage` during a cold-cache load ([#401](https://github.com/components-web-app/cwa-nuxt-module/issues/401), [98767885](https://github.com/components-web-app/cwa-nuxt-module/commit/98767885))

## [2.0.0-alpha.19] - 2026-10-17

- **Breaking: needs api-components-bundle [2.0.0-alpha.24](https://github.com/components-web-app/api-components-bundle/releases/tag/2.0.0-alpha.24) (#475), and that bundle needs this release; do not pair it with an older bundle, or bundle alpha.24 with an older module.** The API now orders component positions: adding a component sends `after`/`before` the position it was placed next to instead of a sort value, and a reorder is one `PATCH <group>/order` with the new order instead of one request per moved position. Moves show at once and the Order controls are no longer disabled while requests run; the order is reconciled from the API's complete response, so it never depends on Mercure ([#400](https://github.com/components-web-app/cwa-nuxt-module/issues/400), [4e4a769f](https://github.com/components-web-app/cwa-nuxt-module/commit/4e4a769f), [73219b19](https://github.com/components-web-app/cwa-nuxt-module/commit/73219b19))
## [2.0.0-alpha.18] - 2026-10-16

- `<CwaComponentGroup>` takes a `max-components` prop that limits how many components a group holds: the admin offers no add for a full group and warns about one over its limit, removing nothing. Needs an api-components-bundle release with [#467](https://github.com/components-web-app/api-components-bundle/pull/467) ([#398](https://github.com/components-web-app/cwa-nuxt-module/issues/398), [6789579f](https://github.com/components-web-app/cwa-nuxt-module/commit/6789579f))
- The component group sync no longer tries to create a group that already exists when a navigation is interrupted, e.g. by Back ("reference already exists"); a create rejected as a duplicate attaches the existing group without showing an error ([#399](https://github.com/components-web-app/cwa-nuxt-module/issues/399), [0af4ec09](https://github.com/components-web-app/cwa-nuxt-module/commit/0af4ec09))

## [2.0.0-alpha.17] - 2026-10-15

- `<CwaLoadingIndicator>`'s bar no longer goes back when the page load finds more resources, such as a route's page data ([#397](https://github.com/components-web-app/cwa-nuxt-module/issues/397), [994b87a7](https://github.com/components-web-app/cwa-nuxt-module/commit/994b87a7))

## [2.0.0-alpha.16] - 2026-10-15

- Nuxt's loading bar and the scroll to top now wait until the new CWA page shows, where the page jumped to the top while the old one was still on screen. The new `<CwaLoadingIndicator>` wraps `<NuxtLoadingIndicator>` and shows CWA's page load percentage; put it in `app.vue` in place of `CwaUiProgressBar` ([#396](https://github.com/components-web-app/cwa-nuxt-module/issues/396), [1ed92548](https://github.com/components-web-app/cwa-nuxt-module/commit/1ed92548))

- Publishing straight after typing publishes the last edit: Publish sends the editor's waiting save first, where the edit was lost ([#394](https://github.com/components-web-app/cwa-nuxt-module/issues/394), [4c10fb30](https://github.com/components-web-app/cwa-nuxt-module/commit/4c10fb30))

- Publishing a draft that sits in its own position no longer leaves a "has not been requested" box in its place ([#395](https://github.com/components-web-app/cwa-nuxt-module/issues/395), [4c10fb30](https://github.com/components-web-app/cwa-nuxt-module/commit/4c10fb30))

- View in the admin's Routes list opens a page data route's page data (and a redirect's target), where it did nothing ([#393](https://github.com/components-web-app/cwa-nuxt-module/issues/393), [2c02280d](https://github.com/components-web-app/cwa-nuxt-module/commit/2c02280d))

- **Breaking:** the module now needs the Nuxt SEO v6 family (`@nuxtjs/sitemap` 9, `@nuxtjs/robots` 7, `nuxt-site-config` 5, `nuxt-seo-utils` 9, `nuxt-schema-org` 7, `nuxt-link-checker` 6, `nuxt-og-image` 7); the optional renderer peers now need `satori` 0.47.1 and `@resvg/resvg-js` 2.6.2 or later. An app that registers `@nuxtjs/sitemap` or `@nuxtjs/seo` itself must move to v9 / v6 too, and `@nuxtjs/seo` 6 also enables `nuxt-skew-protection` and `nuxt-ai-ready` (opt out with `skewProtection: { enabled: false }` and `aiReady: { enabled: false }`). `h3` is now a declared dependency ([#392](https://github.com/components-web-app/cwa-nuxt-module/issues/392), [2b694b80](https://github.com/components-web-app/cwa-nuxt-module/commit/2b694b80))

## [2.0.0-alpha.15] - 2026-10-13

- A link can open the add page data form with its parent page or parent page data and its template filled in, through `?parentPage=`, `?parentPageData=` and `?template=` ([#390](https://github.com/components-web-app/cwa-nuxt-module/issues/390), [066433f6](https://github.com/components-web-app/cwa-nuxt-module/commit/066433f6))

- The admin's parent page, template, layout and parent page data selects list every item, where they stopped at the API's first 30 ([#391](https://github.com/components-web-app/cwa-nuxt-module/issues/391), [810e17ee](https://github.com/components-web-app/cwa-nuxt-module/commit/810e17ee))

- A route redirect rendered on the server no longer fetches the target page's resources in the background, which only loaded a cold API ([#389](https://github.com/components-web-app/cwa-nuxt-module/issues/389), [f420b74a](https://github.com/components-web-app/cwa-nuxt-module/commit/f420b74a))

## [2.0.0-alpha.14] - 2026-10-13

- A route redirect rendered on the server sends its 308 at once, where it used to load the whole target page first ([#389](https://github.com/components-web-app/cwa-nuxt-module/issues/389), [0e56674e](https://github.com/components-web-app/cwa-nuxt-module/commit/0e56674e))

## [2.0.0-alpha.13] - 2026-10-13

- A page's `<title>` skips the API's default `Unnamed Page`, so nested pages no longer show it and untitled page data falls back to its page's title ([#388](https://github.com/components-web-app/cwa-nuxt-module/issues/388), [4efeae0f](https://github.com/components-web-app/cwa-nuxt-module/commit/4efeae0f))
- The admin's last unprefixed Tailwind classes are prefixed, so the manager panel stays fixed to the bottom of the viewport and admin spacing no longer depends on the host app's CSS ([#387](https://github.com/components-web-app/cwa-nuxt-module/issues/387), [2632d36e](https://github.com/components-web-app/cwa-nuxt-module/commit/2632d36e))

## [2.0.0-alpha.12] - 2026-10-13

- Login details a password manager fills in before the page hydrates are kept, where hydration used to clear them ([#386](https://github.com/components-web-app/cwa-nuxt-module/issues/386), [699326b1](https://github.com/components-web-app/cwa-nuxt-module/commit/699326b1))
- Dependencies updated to their latest versions, including Nuxt 4.6.1, the Nuxt SEO modules and reka-ui 2.11; the optional `satori` peer now needs 0.33.5 or later, as nuxt-og-image 6.10 does ([ce2e5f24](https://github.com/components-web-app/cwa-nuxt-module/commit/ce2e5f24))
- `@vueuse/core` 15, which drops Node.js 20 ([32b00703](https://github.com/components-web-app/cwa-nuxt-module/commit/32b00703))
- `vuejs-confirm-dialog` 1.0: admin dialogs mount in their own root in `<body>` with the app's context, and the library still loads only when the first dialog opens ([b4483dd7](https://github.com/components-web-app/cwa-nuxt-module/commit/b4483dd7))
- The page admin saves a page's UI as the full `CwaPage<Name>` component name and selects it whether stored full or short, and the pages and layouts lists show the configured UI name ([#384](https://github.com/components-web-app/cwa-nuxt-module/issues/384), [12530643](https://github.com/components-web-app/cwa-nuxt-module/commit/12530643), [5db632cc](https://github.com/components-web-app/cwa-nuxt-module/commit/5db632cc))

## [2.0.0-alpha.11] - 2026-10-12

- The confirm dialog library is loaded only when a dialog is shown, not for every visitor ([#382](https://github.com/components-web-app/cwa-nuxt-module/issues/382), [6b3be663](https://github.com/components-web-app/cwa-nuxt-module/commit/6b3be663))
- The orphan report requests and the page cache warm reader load on first use, out of every visitor's entry ([#382](https://github.com/components-web-app/cwa-nuxt-module/issues/382), [70d3fc5e](https://github.com/components-web-app/cwa-nuxt-module/commit/70d3fc5e))
- The Mercure client loads once the page has hydrated instead of in every visitor's entry; visitors' live updates are unchanged ([#382](https://github.com/components-web-app/cwa-nuxt-module/issues/382), [bc72d93b](https://github.com/components-web-app/cwa-nuxt-module/commit/bc72d93b))
- Anonymous visitors' pages no longer preload the admin's per-component manager or the empty-position placeholder ([#382](https://github.com/components-web-app/cwa-nuxt-module/issues/382), [a6689f7d](https://github.com/components-web-app/cwa-nuxt-module/commit/a6689f7d))
- The default OG image shows the CWA logo in white instead of black, and is rendered 630px high so the site name at the bottom is no longer cut off ([#372](https://github.com/components-web-app/cwa-nuxt-module/issues/372), [01e03ccb](https://github.com/components-web-app/cwa-nuxt-module/commit/01e03ccb))

## [2.0.0-alpha.10] - 2026-10-10

- **Breaking:** immediate publishing (the Publish button, Publish now, a schedule time already past, and adding a component published) sends `"publishedAt": "now"` so the API publishes by its own clock; needs api-components-bundle 2.0.0-alpha.13 or later ([#381](https://github.com/components-web-app/cwa-nuxt-module/issues/381), [98659370](https://github.com/components-web-app/cwa-nuxt-module/commit/98659370))
- `useCwaFile`, `withFile` and `useCwaFileField` expose `srcset`: each sized variant of the field (original and imagine filters), ascending by width with the endpoint's `?published=` query, for a responsive `<img>` ([#377](https://github.com/components-web-app/cwa-nuxt-module/issues/377), [797a8ff1](https://github.com/components-web-app/cwa-nuxt-module/commit/797a8ff1))
- A component added with `instantAdd` is selected even while text in the previously selected component is still highlighted; a user click during a text selection is still ignored ([#379](https://github.com/components-web-app/cwa-nuxt-module/issues/379), [c5031fa4](https://github.com/components-web-app/cwa-nuxt-module/commit/c5031fa4))
- A route whose parent's go-live date has already passed no longer says "A parent route holds this page back" in the Routes tab ([#378](https://github.com/components-web-app/cwa-nuxt-module/issues/378), [7e1e434f](https://github.com/components-web-app/cwa-nuxt-module/commit/7e1e434f))
- Clicks inside the stranded component groups modal no longer reach the page behind it, which hid the manager and left draft view ([#380](https://github.com/components-web-app/cwa-nuxt-module/issues/380), [eb9940b1](https://github.com/components-web-app/cwa-nuxt-module/commit/eb9940b1))
- Publishing a draft from a browser whose clock is ahead of the API no longer leaves the component showing "Resource … has not been requested": a publish is decided from the API's response, not the browser clock, so a draft the API saved as scheduled stays loaded ([#373](https://github.com/components-web-app/cwa-nuxt-module/issues/373), [9e25d3f3](https://github.com/components-web-app/cwa-nuxt-module/commit/9e25d3f3))

## [2.0.0-alpha.9] - 2026-10-10

- Move up / Move down move a component one place even when its component group is on screen more than once: the reorder queue is held once per group instead of per mounted group, so each move is applied and sent once ([#374](https://github.com/components-web-app/cwa-nuxt-module/issues/374), [d2aa2579](https://github.com/components-web-app/cwa-nuxt-module/commit/d2aa2579))
- The orphaned files page lists **Invalid files**: files in use that break their upload field's current rules, each with a link to its resource, the field, path, adapter and every violation. They are report-only and never deleted, and the settings notice counts them. Needs api-components-bundle 2.0.0-alpha.11 or later ([#376](https://github.com/components-web-app/cwa-nuxt-module/issues/376), [09450e77](https://github.com/components-web-app/cwa-nuxt-module/commit/09450e77))
- A failed background re-fetch (after a Mercure reconnect or an update message) no longer turns on-screen components into "Error loading resource … Unknown error" notices: a loaded resource keeps its last data unless the API answers 4xx ([#375](https://github.com/components-web-app/cwa-nuxt-module/issues/375), [d998476a](https://github.com/components-web-app/cwa-nuxt-module/commit/d998476a))
- The manager's Info tab names the version a delete removes: **Delete Draft** for a draft and **Delete Live** for the live version of a publishable component; other resources still say **Delete** ([#371](https://github.com/components-web-app/cwa-nuxt-module/issues/371), [fd3b4d97](https://github.com/components-web-app/cwa-nuxt-module/commit/fd3b4d97))

## [2.0.0-alpha.8] - 2026-10-08

- Pages and page data have a **Public without a route** toggle in their settings, so a routeless page loaded by a custom fetch IRI can be read by visitors; it has no effect while the page has a route, and a flagged page shows as public (green) like a routed one. Needs api-components-bundle 2.0.0-alpha.9 or later ([#369](https://github.com/components-web-app/cwa-nuxt-module/issues/369), [5a919456](https://github.com/components-web-app/cwa-nuxt-module/commit/5a919456))

## [2.0.0-alpha.7] - 2026-10-06

- Visitors no longer see the previous page's dynamic component after client navigation between page-data pages, get live page-data component changes, and keep a dynamic position when its component is deleted: a dynamic position is recognised by `_metadata.isDynamicPosition`, since `pageDataProperty` is only sent to admins ([#368](https://github.com/components-web-app/cwa-nuxt-module/issues/368), [60c9635c](https://github.com/components-web-app/cwa-nuxt-module/commit/60c9635c))

## [2.0.0-alpha.6] - 2026-10-06

- **Breaking:** the minimum Nuxt version is 4.6.0, the first release that keeps layer pages reached through a symlink out of prefetch itself, so the module's workaround for it is removed ([#361](https://github.com/components-web-app/cwa-nuxt-module/issues/361), [6bb0743a](https://github.com/components-web-app/cwa-nuxt-module/commit/6bb0743a))
- **Security:** requires `vue` ^3.5.43, which fixes GHSA-g2v6-rqmx-r4w6 in `@vue/server-renderer` ([675cf507](https://github.com/components-web-app/cwa-nuxt-module/commit/675cf507))
- In development with Vue 3.5.42 or later, selecting a newly added component whose element renders after it mounts outlines that component, not the next one in the group ([532ebbed](https://github.com/components-web-app/cwa-nuxt-module/commit/532ebbed))
- On Nuxt 4.6, a page that throws while rendering a route the API serves is no longer sent as a cacheable 500: an error render is recognised by Nuxt's `ssrContext.error`, which also covers Nuxt 5's inline error rendering ([#340](https://github.com/components-web-app/cwa-nuxt-module/issues/340), [11f72946](https://github.com/components-web-app/cwa-nuxt-module/commit/11f72946))

## [2.0.0-alpha.5] - 2026-10-05

- A live page-data update that swaps a dynamic component now shows on other open pages straight away, instead of after the next navigation ([3938a1f3](https://github.com/components-web-app/cwa-nuxt-module/commit/3938a1f3))
- On a nested URL, adding a component to a dynamic position on a shallower page-data page writes it to that page's page data, not the routed child's, and its tab lists that page's properties ([bf37fd73](https://github.com/components-web-app/cwa-nuxt-module/commit/bf37fd73))
- A template page shared at two depths now renders each depth's own dynamic components; the console warning says what is left: a shallower depth shows a change to which component its page data holds after the next navigation ([05f4611e](https://github.com/components-web-app/cwa-nuxt-module/commit/05f4611e))
- Navigating between page-data pages no longer shows the previous page's dynamic component under the new title and then a blank body: a dynamic position renders the component the displayed page's manifest resolved for it until it is re-fetched for that path ([#368](https://github.com/components-web-app/cwa-nuxt-module/issues/368), [1e76b367](https://github.com/components-web-app/cwa-nuxt-module/commit/1e76b367))
- The build warns, naming the file and the reason, when a `<CwaComponentGroup>` (a bound reference at an unrecognised location, a `v-bind` object) or an unreadable file switches stranded component group warnings off for the whole site ([#367](https://github.com/components-web-app/cwa-nuxt-module/issues/367), [ceee52b2](https://github.com/components-web-app/cwa-nuxt-module/commit/ceee52b2))

## [2.0.0-alpha.4] - 2026-10-04

- **Security:** `?cwa_force=` with any value other than `true` no longer sends the server render into an endless redirect that pinned an SSR process; the parameter is removed whatever its value ([#366](https://github.com/components-web-app/cwa-nuxt-module/issues/366), [038e1364](https://github.com/components-web-app/cwa-nuxt-module/commit/038e1364))
- **Breaking:** live updates subscribe with the Mercure 1.0 protocol (`match=*`, and `last_event_id` on reconnect), so the API's hub must be Mercure 1.0 (api-components-bundle 2.0.0-alpha.8); a 0.x hub rejects the subscription ([#364](https://github.com/components-web-app/cwa-nuxt-module/issues/364), [61dd29f8](https://github.com/components-web-app/cwa-nuxt-module/commit/61dd29f8))
- A `<CwaComponentGroup>` whose location is page data (or any type that cannot own a group) is no longer created or attached, and the admin console warns to pass the page IRI instead: such a group was invisible to visitors, listed as orphaned, and was PATCHed with an `undefined` property on every admin load ([#363](https://github.com/components-web-app/cwa-nuxt-module/issues/363), [0a02879d](https://github.com/components-web-app/cwa-nuxt-module/commit/0a02879d))
- A warning in the admin header counts stranded component groups: groups attached to the page, its layout or a component on it whose reference no `<CwaComponentGroup>` in the app's templates declares, such as the old group left behind when a reference is renamed or a legacy group located at a draft IRI; the declarations are read from the app's Vue files at build time. Its modal lists their components and merges each one to the end of a shown group or deletes it ([#360](https://github.com/components-web-app/cwa-nuxt-module/issues/360), [94481372](https://github.com/components-web-app/cwa-nuxt-module/commit/94481372), [fee09284](https://github.com/components-web-app/cwa-nuxt-module/commit/fee09284))
- `/_cwa/orphaned` also reports stored files: orphaned files nothing references, which can be deleted after a confirmation, unknown files the API cannot prove it wrote, which are only listed, and missing files, whose resource can be viewed; site settings scans files separately and counts both reports in its notice. Needs an api-components-bundle release containing #371 ([#362](https://github.com/components-web-app/cwa-nuxt-module/issues/362), [60a0d792](https://github.com/components-web-app/cwa-nuxt-module/commit/60a0d792), [0d76809e](https://github.com/components-web-app/cwa-nuxt-module/commit/0d76809e))
- The module declares its real minimum Nuxt version, `>=4.5.2`, so Nuxt warns an app on an older version instead of failing later ([e0ef82ed](https://github.com/components-web-app/cwa-nuxt-module/commit/e0ef82ed))
- View on a never-published orphaned component shows its content instead of a 404 ([#359](https://github.com/components-web-app/cwa-nuxt-module/issues/359), [292f7885](https://github.com/components-web-app/cwa-nuxt-module/commit/292f7885))
- Every `/_cwa` admin page is guarded by the `cwa-admin` middleware: a signed-in non-admin goes home, and a signed-out visitor goes to login from the browser, since with a cross-origin API the server cannot see the session ([dd4f8a6d](https://github.com/components-web-app/cwa-nuxt-module/commit/dd4f8a6d), [5be5b635](https://github.com/components-web-app/cwa-nuxt-module/commit/5be5b635))
## [2.0.0-alpha.3] - 2026-09-26

- Times from the API with more than millisecond precision, such as the orphan report's `generatedAt`, display correctly in every browser ([d1695b8d](https://github.com/components-web-app/cwa-nuxt-module/commit/d1695b8d))
- Orphaned resources are deleted in one request to `POST /_/orphaned_resources/delete`, which checks each one again first; the page re-reads the report afterwards and lists what was deleted, including cascaded items, and what was kept and why. Needs an api-components-bundle release containing #353 ([#358](https://github.com/components-web-app/cwa-nuxt-module/issues/358), [519ef3e5](https://github.com/components-web-app/cwa-nuxt-module/commit/519ef3e5))
- Review orphaned component groups, positions and components at `/_cwa/orphaned`, view and delete them, and scan from site settings, which says when a scan has found orphans ([api-components-bundle#190](https://github.com/components-web-app/api-components-bundle/issues/190), [dca1fb13](https://github.com/components-web-app/cwa-nuxt-module/commit/dca1fb13))
- An `undefined` or non-string `allowedComponents` entry warns and syncs nothing instead of throwing ([#354](https://github.com/components-web-app/cwa-nuxt-module/issues/354), [825cf38c](https://github.com/components-web-app/cwa-nuxt-module/commit/825cf38c))
- `useResendVerifyEmail` resets `success` when a new request starts, so a throttled or failed resend no longer shows alongside the earlier success; Back to Login after a password reset no longer sends a second reset request ([#355](https://github.com/components-web-app/cwa-nuxt-module/issues/355), [28901c51](https://github.com/components-web-app/cwa-nuxt-module/commit/28901c51))
- An email the API refuses to send (400) asks the visitor to contact the site administrator, and warns in the console about `user.email_links.allowed_origins` ([#356](https://github.com/components-web-app/cwa-nuxt-module/issues/356), [28901c51](https://github.com/components-web-app/cwa-nuxt-module/commit/28901c51))

## [2.0.0-alpha.2] - 2026-09-25

- Throttled email requests (429) say when another can be sent; the admin resend link counts down until then ([#353](https://github.com/components-web-app/cwa-nuxt-module/issues/353), [6e0fd593](https://github.com/components-web-app/cwa-nuxt-module/commit/6e0fd593))
- A failed email send (503) says the email couldn't be sent, rather than implying one is on its way ([#353](https://github.com/components-web-app/cwa-nuxt-module/issues/353), [5467165f](https://github.com/components-web-app/cwa-nuxt-module/commit/5467165f))
- Cancel a pending email change from the admin user page ([#353](https://github.com/components-web-app/cwa-nuxt-module/issues/353), [6e0fd593](https://github.com/components-web-app/cwa-nuxt-module/commit/6e0fd593), [a5b34725](https://github.com/components-web-app/cwa-nuxt-module/commit/a5b34725))
- `CwaUiDatePicker`, `CwaUiCalendar` and `CwaUiInputDate`, built on `reka-ui` and ported from Nuxt UI; the Publish tab and a route's go-live date use the picker ([#320](https://github.com/components-web-app/cwa-nuxt-module/issues/320), [b57599bf](https://github.com/components-web-app/cwa-nuxt-module/commit/b57599bf))
- Schedule a draft to publish at a future time from the Publish tab, or publish it now ([#320](https://github.com/components-web-app/cwa-nuxt-module/issues/320), [f909013a](https://github.com/components-web-app/cwa-nuxt-module/commit/f909013a), [d654ed96](https://github.com/components-web-app/cwa-nuxt-module/commit/d654ed96))
- Ship type declarations for `ResourceModalTabs.vue`, which were empty in 2.0.0-alpha.1 ([#349](https://github.com/components-web-app/cwa-nuxt-module/issues/349), [314c6708](https://github.com/components-web-app/cwa-nuxt-module/commit/314c6708))
- `allowedComponents` accepts component names, with an auto-imported `CwaComponentNames` constant and `CwaComponentName` type ([#352](https://github.com/components-web-app/cwa-nuxt-module/issues/352), [93ca8a0a](https://github.com/components-web-app/cwa-nuxt-module/commit/93ca8a0a))
- Sync `allowedComponents` to groups with no stored list; an empty list is sent as `null` ([#351](https://github.com/components-web-app/cwa-nuxt-module/issues/351), [a995f757](https://github.com/components-web-app/cwa-nuxt-module/commit/a995f757))

## [2.0.0-alpha.1] - 2026-09-24

- First tagged release of `@cwa/nuxt`; releases are now published from `v*` tags ([7c61b7c](https://github.com/components-web-app/cwa-nuxt-module/commit/7c61b7ce331ec4a0cb8e76951a5de2ff806ed07a))

[Unreleased]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-beta.3...HEAD
[2.0.0-beta.3]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-beta.2...v2.0.0-beta.3
[2.0.0-beta.2]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-beta.1...v2.0.0-beta.2
[2.0.0-beta.1]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.89...v2.0.0-beta.1
[2.0.0-alpha.89]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.88...v2.0.0-alpha.89
[2.0.0-alpha.88]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.87...v2.0.0-alpha.88
[2.0.0-alpha.87]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.86...v2.0.0-alpha.87
[2.0.0-alpha.86]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.85...v2.0.0-alpha.86
[2.0.0-alpha.85]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.84...v2.0.0-alpha.85
[2.0.0-alpha.84]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.83...v2.0.0-alpha.84
[2.0.0-alpha.83]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.82...v2.0.0-alpha.83
[2.0.0-alpha.82]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.81...v2.0.0-alpha.82
[2.0.0-alpha.81]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.80...v2.0.0-alpha.81
[2.0.0-alpha.80]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.79...v2.0.0-alpha.80
[2.0.0-alpha.79]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.78...v2.0.0-alpha.79
[2.0.0-alpha.78]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.77...v2.0.0-alpha.78
[2.0.0-alpha.77]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.76...v2.0.0-alpha.77
[2.0.0-alpha.76]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.75...v2.0.0-alpha.76
[2.0.0-alpha.75]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.74...v2.0.0-alpha.75
[2.0.0-alpha.74]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.73...v2.0.0-alpha.74
[2.0.0-alpha.73]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.72...v2.0.0-alpha.73
[2.0.0-alpha.72]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.71...v2.0.0-alpha.72
[2.0.0-alpha.71]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.70...v2.0.0-alpha.71
[2.0.0-alpha.70]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.69...v2.0.0-alpha.70
[2.0.0-alpha.69]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.68...v2.0.0-alpha.69
[2.0.0-alpha.68]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.67...v2.0.0-alpha.68
[2.0.0-alpha.67]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.66...v2.0.0-alpha.67
[2.0.0-alpha.66]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.65...v2.0.0-alpha.66
[2.0.0-alpha.65]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.63...v2.0.0-alpha.65
[2.0.0-alpha.63]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.62...v2.0.0-alpha.63
[2.0.0-alpha.62]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.61...v2.0.0-alpha.62
[2.0.0-alpha.61]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.60...v2.0.0-alpha.61
[2.0.0-alpha.60]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.59...v2.0.0-alpha.60
[2.0.0-alpha.59]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.58...v2.0.0-alpha.59
[2.0.0-alpha.58]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.57...v2.0.0-alpha.58
[2.0.0-alpha.57]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.56...v2.0.0-alpha.57
[2.0.0-alpha.56]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.55...v2.0.0-alpha.56
[2.0.0-alpha.55]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.54...v2.0.0-alpha.55
[2.0.0-alpha.54]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.53...v2.0.0-alpha.54
[2.0.0-alpha.53]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.52...v2.0.0-alpha.53
[2.0.0-alpha.52]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.51...v2.0.0-alpha.52
[2.0.0-alpha.51]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.49...v2.0.0-alpha.51
[2.0.0-alpha.49]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.48...v2.0.0-alpha.49
[2.0.0-alpha.48]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.47...v2.0.0-alpha.48
[2.0.0-alpha.47]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.46...v2.0.0-alpha.47
[2.0.0-alpha.46]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.45...v2.0.0-alpha.46
[2.0.0-alpha.45]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.44...v2.0.0-alpha.45
[2.0.0-alpha.44]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.43...v2.0.0-alpha.44
[2.0.0-alpha.43]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.42...v2.0.0-alpha.43
[2.0.0-alpha.42]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.41...v2.0.0-alpha.42
[2.0.0-alpha.41]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.40...v2.0.0-alpha.41
[2.0.0-alpha.40]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.39...v2.0.0-alpha.40
[2.0.0-alpha.39]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.38...v2.0.0-alpha.39
[2.0.0-alpha.38]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.37...v2.0.0-alpha.38
[2.0.0-alpha.37]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.36...v2.0.0-alpha.37
[2.0.0-alpha.36]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.35...v2.0.0-alpha.36
[2.0.0-alpha.35]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.34...v2.0.0-alpha.35
[2.0.0-alpha.34]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.33...v2.0.0-alpha.34
[2.0.0-alpha.33]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.32...v2.0.0-alpha.33
[2.0.0-alpha.32]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.31...v2.0.0-alpha.32
[2.0.0-alpha.31]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.30...v2.0.0-alpha.31
[2.0.0-alpha.30]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.29...v2.0.0-alpha.30
[2.0.0-alpha.29]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.28...v2.0.0-alpha.29
[2.0.0-alpha.28]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.27...v2.0.0-alpha.28
[2.0.0-alpha.27]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.26...v2.0.0-alpha.27
[2.0.0-alpha.26]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.25...v2.0.0-alpha.26
[2.0.0-alpha.25]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.24...v2.0.0-alpha.25
[2.0.0-alpha.24]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.23...v2.0.0-alpha.24
[2.0.0-alpha.23]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.22...v2.0.0-alpha.23
[2.0.0-alpha.22]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.21...v2.0.0-alpha.22
[2.0.0-alpha.21]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.20...v2.0.0-alpha.21
[2.0.0-alpha.20]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.19...v2.0.0-alpha.20
[2.0.0-alpha.19]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.18...v2.0.0-alpha.19
[2.0.0-alpha.18]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.17...v2.0.0-alpha.18
[2.0.0-alpha.17]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.16...v2.0.0-alpha.17
[2.0.0-alpha.16]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.15...v2.0.0-alpha.16
[2.0.0-alpha.15]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.14...v2.0.0-alpha.15
[2.0.0-alpha.14]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.13...v2.0.0-alpha.14
[2.0.0-alpha.13]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.12...v2.0.0-alpha.13
[2.0.0-alpha.12]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.11...v2.0.0-alpha.12
[2.0.0-alpha.11]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.10...v2.0.0-alpha.11
[2.0.0-alpha.10]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.9...v2.0.0-alpha.10
[2.0.0-alpha.9]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.8...v2.0.0-alpha.9
[2.0.0-alpha.8]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.7...v2.0.0-alpha.8
[2.0.0-alpha.7]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.6...v2.0.0-alpha.7
[2.0.0-alpha.6]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.5...v2.0.0-alpha.6
[2.0.0-alpha.5]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.4...v2.0.0-alpha.5
[2.0.0-alpha.4]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.3...v2.0.0-alpha.4
[2.0.0-alpha.3]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.2...v2.0.0-alpha.3
[2.0.0-alpha.2]: https://github.com/components-web-app/cwa-nuxt-module/compare/v2.0.0-alpha.1...v2.0.0-alpha.2
[2.0.0-alpha.1]: https://github.com/components-web-app/cwa-nuxt-module/releases/tag/v2.0.0-alpha.1
