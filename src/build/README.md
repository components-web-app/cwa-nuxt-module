# src/build

Code that runs only while Nuxt builds the app, called from `src/module.ts`. `module.ts` keeps only the module definition and its options; its `setup()` builds a `CwaModuleContext` (`module-context.ts`) and the build model (`module-build.ts`), then calls one function per group of hooks, in the order Nuxt must see them. A hook body that can be a pure function is exported beside its hook and specced directly. It is never imported by `src/runtime` or `src/layer` (a lint rule enforces it); a value both need goes in `src/runtime/build-shared/`.

Each file has one job, named in its first line. Put a new function in the file whose job it belongs to, or start a new file for a new job.

| File | Its job |
|---|---|
| `admin-resources.ts` | Builds the admin-only template of component descriptions, icons and previews for the add component dialog. |
| `bundle.ts` | Keeps admin code out of the prefetch hints of visitors' chunks, and has Vite pre-bundle the CommonJS packages the runtime imports. |
| `component-group-declarations.ts` | Finds the component groups each CWA template renders, for the stranded group check. |
| `cwa-build/` | The build model: one `createCwaBuild` per template cycle, given plain data and file readers, never `@nuxt/kit`, that works out the resources, UI variants, styles, names, group declarations, page data config, extension areas and admin resources, and the contents of each generated template (`templates.ts`). |
| `cwa-components.ts` | Registers the module's own components and auto-imports, and the cwa folders of the app, its layers and extensions as global components. |
| `cwa-config-declarations.ts` | Reads the defineCwaConfig object of each component, UI variant, layout and page file. |
| `cwa-layers.ts` | Finds the cwa folders of the app, its layers and extensions, and merges their files and config by priority. |
| `cwa-routes.ts` | The routes the module adds and the route rules on them: the CWA pages, the login page, the extension areas and the framing headers. |
| `cwa-server.ts` | Adds the module's app plugins, server plugins, handlers and imports and their runtime config: session caches, the script CSP, the page cache, site config, the sitemap and the health checks. |
| `cwa-templates.ts` | Adds the templates written from the build model and the module options, and regenerates them when a file they read changes. |
| `extensions.ts` | Checks the extensions registered through cwa:build:extend and turns them into admin pages, route rules and templates. |
| `frame-ancestors.ts` | Route rules that stop other sites framing the admin, the sign-in path and the auth pages. |
| `login-path.ts` | Checks cwa.auth.loginPath and moves the login page to it. |
| `markdown-description.ts` | Converts a component description's inline Markdown to the small, safe HTML the add component dialog shows. |
| `module-build.ts` | Gives module.ts the build model: the layers, the file readers, one CwaBuild per template cycle, and the warning for a defineCwaConfig the model does not read. |
| `module-context.ts` | What module.ts's setup works out once and hands to each group of hooks it registers. |
| `page-data-config.ts` | Loads each page data class's cwa/page-data config file for the admin-only page data template. |
| `runtime-options.ts` | The allow-list of module options that reach the app at runtime. |
| `sfc-source.ts` | Reads and parses each Vue file once for every build scanner. |
