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
