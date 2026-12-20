# Safe layout publishing

## Source write migration

Before upgrading a site with the editor enabled, tell editors that saving Blade,
theme CSS, or custom JavaScript will move to the isolated development workflow.
Back up the database, project templates, theme sources and uploaded media. Restore
them into a fresh, isolated site and verify the anonymous routes and a CMS draft
before granting staging access.

An enabled editor can still inspect code and preview pages. Production and
unrecognized environments refuse source mutations. Local and test environments
allow them by default. Setting `SUNRICE_VISUAL_EDITOR_SOURCE_WRITES=true` also
allows them with `APP_ENV=staging`. Use a separate database, source checkout,
media storage and cache. Review and release source through Git. The emergency
switch `SUNRICE_VISUAL_EDITOR_READ_ONLY=true` denies editor writes even where
the trusted source workflow is allowed. Rebuild the config cache and restart
workers when changing deployment settings. Disable the editor entirely with
`SUNRICE_VISUAL_EDITOR=false`.

The gate covers template source, layer operations, package-template copies,
theme rule and source edits, links inserted into templates, custom scripts,
build commands and the editor's template MCP tool. Preview compiles temporary
views in private storage. CMS entry publishing, media uploads and CMS AI tools
have their own policies. Review those separately.

## Enable a private layout workspace

Run `php artisan migrate` and `php artisan sunrice:sync-permissions`. Configure
one exact hostname, published CMS translation, locale and path. Leave `layout`
unset for sites that use only the existing visual editor. A shared Blade view can
stay in Git. The workspace covers only the page and locale named in the configuration.

```php
'layout' => [
    'site' => 'tideline-staging',
    'host' => 'staging.example.test',
    'path' => '/',
    'locale' => 'en',
    'translation' => 1, // The published entry translation ID
    'template' => 'cms.collections.show',
    'designers' => ['2'],
    'reviewer' => '3',
    'fields' => ['title' => 'text', 'image' => 'image'],
    'initial' => [], // Supply the typed section tree reviewed and kept with the Blade baseline
],
```

Give the named designers `visual-editor.layout-draft` and the named reviewer
`visual-editor.layout-review`. Both need panel access and permission to view
this CMS entry. The reviewer must be a different account from the draft author.
Use the CMS entry editor for localized content. Published fields can supply
headings and images. The draft stores plain design text, typed bindings and
section order. It never rewrites source files or publishes an entry.

Layout drafts in the panel offers a hero, an image bound to a published local
media field, and card groups containing cards. The locked Blade row identifies the
developer-owned region. Review compares the configured Git section baseline and
the selected immutable revision. Preview uses the script-free sandbox fallback.
The preview request is authenticated and signed for three minutes for the
current account. The browser renders an opaque-origin frame with scripts and
navigation privileges disabled. No messaging bridge is involved.

Autosave acknowledges a revision only after the server commits it. A failed
request can be retried with its original operation ID. Pending edits are kept in
the current tab's session storage across reloads. Compare a conflict and either
load the current revision or save the pending layout as a private copy. Keep the
copy's URL to reopen it. Saved drafts survive application restart.
