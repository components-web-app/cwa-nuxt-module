# src/build

Code that runs only while Nuxt builds the app, called from `src/module.ts`. It is never imported by `src/runtime` or `src/layer` (a lint rule enforces it); a value both need goes in `src/runtime/build-shared/`.

Each file has one job, named in its first line. Put a new function in the file whose job it belongs to, or start a new file for a new job.

| File | Its job |
|---|---|
| `admin-resources.ts` | Builds the admin-only template of component descriptions, icons and previews for the add component dialog. |
| `component-group-declarations.ts` | Finds the component groups each CWA template renders, for the stranded group check. |
| `cwa-build/` | The build model: one `createCwaBuild` per template cycle, given plain data and file readers, never `@nuxt/kit`, that works out the resources, UI variants, styles, names, group declarations, page data config, extension areas and admin resources, and the contents of each generated template (`templates.ts`). |
| `cwa-config-declarations.ts` | Reads the defineCwaConfig object of each component, UI variant, layout and page file. |
| `cwa-layers.ts` | Finds the cwa folders of the app, its layers and extensions, and merges their files and config by priority. |
| `extensions.ts` | Checks the extensions registered through cwa:extend and turns them into admin pages, route rules and templates. |
| `frame-ancestors.ts` | Route rules that stop other sites framing the admin, the sign-in path and the auth pages. |
| `login-path.ts` | Checks cwa.auth.loginPath and moves the login page to it. |
| `markdown-description.ts` | Converts a component description's inline Markdown to the small, safe HTML the add component dialog shows. |
| `page-data-config.ts` | Loads each page data class's cwa/page-data config file for the admin-only page data template. |
| `runtime-options.ts` | The allow-list of module options that reach the app at runtime. |
| `sfc-source.ts` | Reads and parses each Vue file once for every build scanner. |
