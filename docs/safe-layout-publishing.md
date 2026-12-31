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
stay in Git. The workspace covers only the pages and locales named in the configuration.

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
Several people can review a page: list their IDs in `reviewers`, with or instead of
`reviewer`. Every request goes to all of them except its author, and one approval is
enough. Someone added to the list sees the open requests at once. Taking someone off the
list, or taking away their permission, ends an approval of theirs that is not published yet.
Use the CMS entry editor for localized content. Published fields can supply
headings and images. The draft stores plain design text, typed bindings and
section order. It never rewrites source files or publishes an entry.

### More pages and languages

`layout` describes the first page. List others in `layout.pages`. Each takes every setting it
leaves out from the first page, except `initial` and `kit_pages`. What a page can have of its
own is its address, language, entry, template, people, `fields`, `cards`, `collections` and
`initial`. The rest of `layout` is for the whole site:

```php
'layout' => [
    // … the first page, as above
    'pages' => [
        ['path' => '/id', 'locale' => 'id', 'translation' => 2],
        ['path' => '/about', 'translation' => 7, 'designers' => ['5'], 'fields' => ['title' => 'text']],
    ],
],
```

One language of one entry is one page. It has its own drafts, reviews, approvals, releases and
history, and can have its own people. The first page keeps everything it had. The canvas
then shows a list of the pages a person works on, with **to review** and **to publish** where
something waits for them. A page somebody has no part in is not found for them. An entry with a
mistake in it is left out, and the other pages keep working. Each page's template needs the slot
described under [Rehearse an internal release](#rehearse-an-internal-release).

**Visual editor** in the panel (*Structure*) opens the canvas for a page's designers, reviewers and
publishers. Those of them with `visual-editor.open` find the template editor as **Template code (for developers)**.
The canvas offers a hero, an image bound to a published local media field, and card groups containing cards. **For developers** names the
developer-owned region. Review compares the configured Git section baseline and
the selected immutable revision. Preview uses the script-free sandbox fallback.
The preview request is authenticated and signed for three minutes for the
current account. The browser renders an opaque-origin frame with scripts and
navigation privileges disabled. No messaging bridge is involved.
The panel can request `preview-link?compact=1` when it already has the trees.
The signed URL and revision ID are unchanged. The full revision remains the
default for callers that need the tree, including review and restore.
For a comparison with Git, `compare=baseline` on the link request signs a
render that includes `previous` with the baseline HTML, CSS and null revision.
If baseline validation fails, `previous` is null and the previous frame shows
an error. The proposed preview and its approval receipt remain available.
Both frames use published fields authorized on that render request. Distinct
stored revisions still require their own signed links.

Imported draft saves can send the same UTF-8 JSON envelope as
`application/octet-stream` with `X-Requested-With: XMLHttpRequest` and the
usual CSRF token. This keeps literal tokens out of form normalization. The
body is limited to 300,000 bytes, decoded to a maximum JSON depth of 64, and
subject to the same tree, scope and operation checks. Keep the proxy body
limit and CSRF middleware in place. Deploy matching panel assets and backend.
The existing `application/json` format remains supported.

Autosave acknowledges a revision only after the server commits it. A failed
request can be retried with its original operation ID. Pending edits are kept in
the current tab's session storage across reloads. Compare a conflict and either
load the current revision or save the pending layout as a private copy. Keep the
copy's URL to reopen it. Saved drafts survive application restart.

## Rehearse an internal release

Activation is off by default. The pilot accepts one explicitly named and
verified local or staging host using SQLite, MySQL, MariaDB or PostgreSQL, with the
CMS's page cache on or off. For a live site, see
[Publish on a live site](#publish-on-a-live-site). Behind a proxy that keeps pages in spite of
`no-store`, use the Git deployment workflow. Keep `layout_activation` false.

On the isolated staging host, run the two migrations and sync panel permissions.
Add `publishers`, `verified_host` and a versioned `renderer_version` to the
layout configuration. Set `SUNRICE_VISUAL_EDITOR_LAYOUT_ACTIVATION=true`
only after verifying the host. Give the named publishing account
`visual-editor.layout-publish` and CMS entry view permission. Keep separate
designer, reviewer and publisher accounts. Reviewer approval is valid for 24
hours and binds the current draft, the published dependencies, the exact
section render, its CSS and the active release observed during review.

Use a persistent rate-limit cache. If the limiter uses Laravel's database
cache on SQLite, set that connection's `transaction_mode` to `IMMEDIATE`
and verify its lock wait under concurrent saves and previews. A deferred
transaction can fail to upgrade from a read lock while another editor writes.
The pilot refuses activation with a deferred SQLite rate limiter. A storage
failure returns a retryable error and leaves the active release intact.

The developer adds the slot to the existing Blade view through Git and keeps
the fallback available. For example:

```blade
@php($layout = app(\Sunrice\VisualEditor\Layout\ActiveLayout::class)->render())
@if ($layout !== null)
    {{ $layout }}
@else
    @include('cms.partials.reviewed-section')
@endif
```

The surrounding page continues to use the CMS's routing, entry, locale and SEO.
The package checks the exact template, translation, locale and request path
before it substitutes this slot. When changing renderer templates or the token
stylesheet, change `renderer_version` in the same deployment: approvals given for the
earlier look then have to be given again. What is already published keeps the look it
was published with. Treat the first version of the registered schema as immutable.

### What keeps a published page live

A release stores the markup, the styles and the page content it was published with.
Visitors get exactly that for as long as the page's content is the same, so an update of
this package, or a new `renderer_version`, neither changes a published page nor takes it
down, and an earlier version can still be restored afterwards.

| When this changes in the CMS | Visitors see |
| --- | --- |
| a text or picture the layout uses | the layout with the new text or picture |
| a picture is removed, trashed or its file is gone | the layout without that picture |
| a text field is emptied | the layout without that heading, or with what was typed in its place |
| the content, and the installed package can't draw this version any more | the layout as it was published |

A replaced picture comes with its own alternative text; one written in the layout for the
earlier picture is not used for it. Images named by a field count with this rule from the
moment the entry is published, without a new review of the layout.

Visitors get the original page only when the whole layout can't be shown: publishing is
switched off or its settings don't fit (host, environment, content policy), the entry
is not published, the release is an imported page and those are switched off, or its stored
styles are damaged. **Visual editor** then says so in red, with the reason, and in yellow when only
part of the page is missing or its content is older. The application log has the same reason
(`Visual editor: the published layout is not shown as it was published`), at most once an hour
for each reason. Releases from before this was stored are drawn from their sections, with their
own stored styles. The stored markup is signed with the application key: after changing
`APP_KEY` without `APP_PREVIOUS_KEYS` it is drawn again from its sections.

Enable the switch only with a fresh backup and a rehearsed restore. The CMS's own page
cache may stay on: publishing and restoring raise the content version it keeps pages under, so the
next visit gets the new layout, and while publishing is switched off it neither keeps nor serves
these pages. Kept pages also belong to the `layout` settings they were drawn under, so a changed
setting, or a page taken out, shows at once too. A page is kept only while its layout is shown
whole. A cache profile of the site's own has to extend the editor's
(`Sunrice\VisualEditor\Support\PageCacheProfile`) and a hasher the CMS's (`PageCacheHasher`), or
publishing is refused. Any reverse proxy or CDN must
respect the `no-store` these pages are marked with. If the server stops between publishing and
telling the cache, or the cache is out of reach, the publisher is told that visitors may see the
earlier page for a while, and it is caught up when a publisher opens **Layout drafts**. The
release's scoped CSS is embedded in the same response as its markup. There is no separate
asset invalidation job. The CSS and release pointer commit with the audit event.
Keep the old releases and the Git fallback while rollback is supported. Record
your operating environment and test the same stack after every cache change.

### Two designers on one page

Someone without a draft of their own starts from the live page, not from the configured
original. A draft remembers which release it was started from (`release` on the saved
revision; a client that doesn't send it keeps what the draft had).

The browser says so, and the server checks it. A draft counts as started from the live page only when
that page was saved in it: a save has to be the live page exactly, or follow one that was (`source` names
the draft a new copy was made from). The editor therefore saves the live page first when a draft goes on
from it. Otherwise the draft keeps the start it had, and the reviewer and the publisher are warned as below.
That is also so when the live page can't be saved any more, because a picture of it is gone, say. They are
warned too when such a draft is put back to the earlier work afterwards. A draft that starts from the live page
and then brings back only some of the older texts, or a new copy of such a draft with older work in it, is
not told apart from new work: that is what the comparison is for. In a tab that was open while the editor was updated, a new draft may warn without need;
reload the editor after an update.

When someone else publishes after a draft was started, its designer sees **The live page is
newer than your draft** and can start again from the live page (Undo brings the draft back) or
keep the draft. The reviewer sees the same beside the comparison. Publishing such a
version is refused with 409 unless the request names the release it undoes (`replace`), which the
screen does after the publisher has confirmed it; the publishing history then says **Published over a newer
page** (`activate-over`). Drafts from before this version name no release, so they ask once
when something is live. Work that continues a designer's own published draft never asks.

An imported live page can't be opened in a draft of sections, nor the other way round. The
screen then opens a separate draft that starts from the live page. A new import counts as made to
replace the page as it was at that moment.

### What is kept, and for how long

Autosave stores the whole page at every pause. A draft keeps its 30 latest autosaves; older
ones are removed as it is saved. These always stay, whatever their age: each draft as it is
now, and every version that was sent for review, approved or published. So whatever is live
or can be restored is never touched, nor its review.

```bash
php artisan visual-editor:clean-up --dry-run        # says what would go
php artisan visual-editor:clean-up                  # autosaves left by versions before this rule
php artisan visual-editor:clean-up --copies=90      # and private copies untouched for 90 days
```

`--copies` removes a private copy with its imported projects only when nothing of it was ever
sent for review or published, and never the draft a person worked on last. Nothing runs it
by itself: back up the database first, and schedule it if you want it regularly. One
person can keep 100 drafts of a page; past that a new copy is refused with a message saying so.
Versions received from another copy of the site are not counted.

## Publish on a live site

Where `APP_ENV` is anything but local, testing or staging, publishing needs a second switch, off by
default: `SUNRICE_VISUAL_EDITOR_LAYOUT_PRODUCTION=true`. Turn a site on in this order:

1. Publish and restore a page on staging, on the same database and cache as the live site.
2. Deploy with the migrations, the slot in each page's template and the permissions. Set
   `SUNRICE_VISUAL_EDITOR=true`. Editing templates and importing HTML stay off on a live site
   whatever else is set.
3. Fill in the pages and people in the config and leave both switches off. Run the preflight:

   ```bash
   php artisan visual-editor:preflight
   ```

   It changes nothing. It checks the pages, people, database, rate limiter, page cache, content policy
   and application settings, and asks for each page as a visitor to see that its template prints the
   layout. It says what to do about each problem, and ends with an error code when there is one, so a
   deployment can stop on it. Run it after `php artisan up`: in maintenance mode no page can be asked for.
   Use MySQL, MariaDB or PostgreSQL for a client's site, see
   [Publishing in production](publishing-in-production.md).
4. Take a backup of the database, the media library and `APP_KEY`, and try restoring it.
5. Set `SUNRICE_VISUAL_EDITOR_LAYOUT_ACTIVATION=true` and
   `SUNRICE_VISUAL_EDITOR_LAYOUT_PRODUCTION=true`, rebuild the config cache, and run the preflight again.
6. Publish one page, run `php artisan visual-editor:status`, look at the page signed out, restore the
   original page, and publish it again.

The settings that can be checked at no cost are checked again at every publish. When one is wrong,
publishing is refused with the reason, and what is live stays.

**Monitoring.** Run the status command every five minutes. It also finishes a publish that was
interrupted at the last moment, which visitors otherwise see only when a publisher opens the editor.
From the scheduler, in `routes/console.php`:

```php
use Illuminate\Support\Facades\Schedule;

Schedule::command('visual-editor:status')->everyFiveMinutes()
    ->onFailure(fn () => report(new RuntimeException('A published page layout is not shown as published.')));
```

Or from a monitor, which reads the answer:

```bash
php artisan visual-editor:status --json
```

It says for each page what visitors get: `shown`, `partial`, `outdated`, `original` or
`not published`, and why. It ends with an error code when a published layout is not shown as it was
published, when a page's settings are not complete, or when a page's template no longer prints its
layout: it asks for each page as a visitor does. `lost` counts published layouts that belong to no page
in the settings any more, which is an error only while a page there has none, or when the settings have a mistake. It also names pages that have no
valid stored copy, published before copies were kept or under another `APP_KEY`: they look right now, but
an update of the package can change them, so it says what to do. That is no error. To take a page
out for good, restore its original page first. It also catches up the
page cache after an interrupted publish. Without `--json` it prints a table.

**Upgrades.** Run the migrations in the same step as the update, before the new code serves requests:
until then the editor's layout screens give an error 500, while visitors keep the page. They only add, so the earlier code
keeps working with them. An update changes nothing about what is live. Run the preflight afterwards.

## Take published work to another site

A page that was made, reviewed and published on a local or staging copy can go to the live site in a
file. It arrives there as a draft that waits for review: a reviewer and a publisher of the live site
decide again, because the content around it can differ.

1. Give both sites the same key, kept like a password. Make a new one for each client: two sites with
   the same key accept each other's files when the address and language of a page match:

   ```bash
   openssl rand -hex 32
   # SUNRICE_VISUAL_EDITOR_LAYOUT_TRANSFER_KEY=…
   ```

2. For imported HTML pages, also set `SUNRICE_VISUAL_EDITOR_LAYOUT_RECEIVE=true` on the live site, and
   copy the fonts the page uses (`public/sve-fonts/` and `layout.fonts`). Importing itself stays off
   there. Keep this setting on for as long as such a page is live: without it visitors get the
   original page.
3. On the copy where it is published:

   ```bash
   php artisan visual-editor:export-layout /about about.layout
   ```

4. Copy the file to the live site and receive it for one of that page's designers, by their user ID:

   ```bash
   php artisan visual-editor:receive-layout about.layout --designer=5
   ```

The file holds the sections and the pictures chosen from the media library. Pictures the live library
already has are used again, and new ones pass every check of an upload. Pictures and texts of the page's own fields are
the live site's: the command says when a picture differs. Where the live library describes a picture
differently, the layout keeps the description it was published with. A changed or damaged file, another key,
a missing field, font or person is refused with the reason, and nothing is stored. Receiving the
same file again changes nothing. The name the version had goes with it, and every list says which site it
came from.

When the live page was changed on the live site itself, the command says so, and the reviewer and the
publisher are asked before those changes are replaced. The same happens when the file is older than the
version that is live: each file says when its version was published, so it doesn't matter in which order
they arrive. A file from another copy than the live version came from is announced too. PHP on the command line often takes smaller files
than the site does; for larger pictures run `php -d upload_max_filesize=20M -d post_max_size=20M artisan …`.

An imported page is read only on the live site: a designer without a draft there sees the live page. Change
it on the copy it was made on, publish it there, and send the new version. To build another page on the live
site instead, the designer chooses **Start a new layout here** on that screen. That draft starts without
sections and is reviewed like any other; the reviewer and the publisher are told that a newer page is live, and
visitors keep that one until the new page is published in its place. A page of sections can be worked on in both places.

## Recover a release

1. In **Visual editor**, the publisher selects a previous compatible release or
   **Original page** (the Git baseline) under **Go back to**, then selects **Restore this
   version**. A picture that was deleted since is left out, and the question before restoring names it.
   A version the installed package can't draw any more keeps the picture's empty place, and the question says that.
   Recheck the anonymous route and its styles through the reverse proxy.
2. If publishing must stop, set `SUNRICE_VISUAL_EDITOR_READ_ONLY=true`, rebuild
   config and restart workers. The emergency switch freezes writes while the
   existing active release remains read-only. The audit and draft history stay
   available to authorized users.
3. If the active release is unusable and rollback cannot run, turn off
   `SUNRICE_VISUAL_EDITOR_LAYOUT_ACTIVATION` and deploy the reviewed Blade and
   asset baseline. The CMS's page cache follows by itself. Invalidate route responses kept by a proxy.
   Keep the database and its audit history intact.

Review the audit with the site owner and set an appropriate retention period for
revisions, release artifacts and actor identifiers. Restore the database,
template sources and media into an isolated recovery site before resuming
publishing. Rehearse under representative traffic and keep Git deployment as
the fallback until the site's browser, database, cache and timing gates pass.

## Inline editing pilot

Set `inline` to boolean `true` inside the single-page `layout` array to opt in.
Leave `layout_activation` off. Neither enabling the controls nor saving a draft
qualifies a site for activation. Keep the Git fallback. When changing templates
or breakpoints, update the site's `renderer_version`, regenerate the reviewed
baseline and repeat release qualification. Disabling inline support rejects
revisions with these extra properties. A release that is already live stays as it
was published.

Click a section on the canvas to inspect it. Double-click local text or
focus it and press Enter. Enter or leaving the text commits one edit and
starts autosave. Escape cancels. Click an image to see published replacements.
The canvas renders typed components from the draft. Compare shows the last
saved revision alongside the baseline. Fit and zoom change magnification
only. Changing the device also selects the style breakpoint.

This version changes the inline renderer and its shared stylesheet. Update
the project renderer version before requalification. A hero directly before
an image shares a row with it at canvas widths of 760px and above.

Choose a layer to focus it on the canvas. Press Alt+Enter on a focused
section outside text editing to reach the inspector. Select group goes
from a card to its parent. Escape in Layers closes the list. **Unsaved
changes** means the edit is still local. Wait for Draft saved before
comparing. Retry save resends a failed request. If another tab saved
first, save a private copy to preserve your changes before loading theirs.

Layers → For developers → HTML / Blade source opens the separate visual editor in a new
tab. Choose a template and open Code on the right → Template · HTML to
read its Blade source. Only code users with source writes enabled in a
permitted development, testing or staging environment can change editable
templates. Production stays read-only. The preview shows the rendered page.
There is no HTML import in this workflow.

Use Undo and Redo for layout changes. Duplicate creates independent IDs for a section and
its cards. Hide omits the whole subtree while keeping its dependencies
subject to validation. Remove, or Delete on a selected layer, takes it out with an
Undo beside the message. Ctrl/Cmd+Z works anywhere outside a text field.
The list buttons reorder siblings only. The sandboxed
comparison frames remain script-free and have no editing bridge.

A heading bound to the registered `title` text field can additionally edit
the translation's CMS draft. The named designer needs CMS view, draft
visibility and update access for that exact entry and locale. The separate
save checks scope and version and calls CMS SaveDraft with only the title.
Use Review in CMS for review, restoration and publication. Layout Undo
does not change CMS history. Other bound fields stay in the CMS editor.
Layout previews and releases use published content, even after a CMS save.

The image picker lists registered, published local image fields on this
translation. Grant `sunrice.media.view` to designers working on drafts with
images. To add another choice use the CMS media library and publish the
entry independently. Replacement explicitly selects a binding and its
published ID. The renderer uses intrinsic dimensions when available and
the localized media alt by default. A local alt override (300 characters)
or decorative flag applies to this instance only. Replacement resets both.

Set integer `phone` and `tablet` maximum widths in pixels in the same
array. Defaults are 767 and 1023. Require 320 ≤ phone < tablet ≤ 1440.
Base spacing uses the existing spacing property. Optional `styles` maps
base, tablet and phone to named tokens. Each narrower size inherits
until overridden. Reset removes one override. Heading scale, alignment,
spacing, grid columns and gap, and image fit use fixed choices in
`Layout/Responsive.php`. Only rules for selected tokens are emitted, once
per combination under `.sve-layout`. No raw CSS is accepted. Image fit
uses a 16∶9 box. Compare exact viewport sizes in the toolbar. The panel
scales the frame to fit without changing its layout viewport.

## Try the section library locally

On a disposable local workspace, set both `inline` and `library` to boolean
`true` inside the existing `layout` array above. Use the local hostname and
translation for the page being tested. Leave `layout_activation` and source
writes off. The library requires Laravel's local or testing environment.
It adds no migration, route, permission or public assets.

1. Sign in as the assigned designer at `/admin/visual-editor/layout`. Choose
   **＋ Sections** and a version. Insert a Hero, Card grid, Call to action or
   Article header. Each insertion adds an independent tree with new UUIDs under
   the selected section, or last when nothing is selected.
   Select its layer to move it, duplicate it, adjust responsive tokens or hide it.
   Double-click text or press Enter to edit. A published heading binding still
   reads the same CMS field wherever it is used. Choose **Typed on the
   page** for independent copy.
2. For a call to action, set the button label (1–60 characters) and its link; see
   [Links](#links). Images remain separate sections sourced from authorized
   published media.
3. Insert version 1, set desktop spacing to compact, then choose **Preview
   upgrade**. Compare the desktop samples. Version 2 changes the palette and
   sets the default spacing to roomy. Resolve compact spacing explicitly.
   Cancel or Escape leaves the draft untouched. Apply changes only this instance.
   Undo and Redo work in the current editing session. Wait for **Draft saved**
   before reloading. **Compare** verifies the saved layout at the chosen width.
4. Request review as usual. A layout containing a pinned preset cannot be
   activated, even if an administrator enables the existing release pilot.
   Continue deploying the reviewed site through Git. Restore the matching code
   and local flags to reopen an unavailable preset. Never rewrite stored pins
   to work around an unavailable renderer.

The version is per top-level instance. A grid owns up to 24 leaf cards.
The whole tree is limited to 500 unique nodes and 256 KiB after normalization.
There are no references to other instances. Existing unversioned trees keep
their original render path. Developers maintain the approved breakpoint and
token mappings in `Responsive`, the canvas presentation map and the versioned
rules in `resources/css/library.css`. Preserve existing edition rules when
adding versions. Keep the insert defaults and upgrade description in
`resources/js/layout/model.ts` in sync with the server registry. Changes to
global styling require developer review and the renderer checks above.

Run `BASE_URL=http://127.0.0.1:PORT node tests/Browser/layout-library.mjs`
against an isolated inline fixture with the designer test account and the
library enabled. It uses a new private copy. Set `EVIDENCE_DIR` for screenshots
and optionally `RECORD_LIBRARY=1` with Playwright's video encoder installed.

### Local pilot for pasted HTML

Leave import off outside an isolated workstation. It is absent by default.
Use the inline library setup above with `APP_ENV=local`, a loopback host and
client, a local public disk and `'import' => true` inside the same layout
array. Keep activation and source writes off. Limit the designer list to the
internal pilot and require the existing draft permission. Reviewer or publisher
access alone is insufficient. Use the existing CMS media permissions for images.

The pilot targets Linux with executable `/usr/bin/env`, `/usr/bin/prlimit`,
`/usr/bin/php8.4` and shared DOM and XMLReader extensions. Enable process
creation. Without these prerequisites conversion fails closed. Use a private
loopback server, debug off, request recording disabled, in-memory body buffering
for 100,000 bytes and memory-backed temporary storage. Disable proxy and PHP
body tracing. The editor stores only validated sections on confirmation. Keep
the workstation isolated until an independent security review.

1. Open the layout canvas as the assigned designer. Finish pending edits.
   Choose **Import HTML** and paste plain text with Ctrl+V or ⌘V.
   For example, if the image field list includes `garden`, paste this fragment.

   ```html
   <section class="coast">
     <h1>Tideline Growers</h1>
     <p>Seeds for coastal gardens.</p>
   </section>
   <img src="garden" alt="Trial greenhouse">
   <article><h3>Coastal kale</h3><p>Broad leaves for spring.</p></article>
   <article><h3>Dune carrots</h3><p>Short roots for sandy beds.</p></article>
   <a href="/visit">Visit the greenhouse</a>
   ```

2. Review the preview, conversion notes, proposed image bindings and
   local text. Cancel or paste again to discard this conversion. Choose
   **Create private draft** within three minutes to open an independent copy.
   Bookmark the new URL. Back returns to the original workspace.
3. Edit as usual, wait for **Draft saved** and reload. Compare checks the saved
   revision. Imported workspaces and sections reserve the UUID prefix `f5ed1700-` and stay
   private by default. See the local rehearsal below. No changes to
   templates, field definitions, CMS entries or the public page are required.

Use balanced lowercase tags, quoted attributes, UTF-8 and XML-compatible
entities such as `&amp;`. The parser accepts the HTML void spelling of `img` and `link`.
It counts elements and text, including whitespace, up to 1,000 nodes and depth
20. A layout holds up to 500 parts, 100 in one section. Input is limited to 100,000 bytes. XMLReader runs in a separate process
with a 16 MiB PHP heap, 128 MiB address space, one CPU second and a two-second
wall timeout. Declarations and processing instructions are blocked before
parsing, external resolution is disabled and there is no recovery parser.

### Match local images

Paste an image field name directly or keep local raster paths in the markup,
for example `<img src="images/hero.webp" alt="Greenhouse">`. Choose a published
image field for each distinct path, then choose **Review matches**. Check the
preview and media IDs before creating the draft. The same path reuses its
selection. Paths with the same filename in separate folders stay distinct.
Use **Paste again** to change a match. The editor never reads or uploads the
referenced file. It saves the authorized field and media ID, not the path.

A person who may see the media library can name one of its photos directly, as
`src="@media/12"`, `data-phone="@media/13"` or `data-tablet`. The record is looked up
on the server, has to be a public picture, and is checked again on every save,
preview and publication.

### Import a website folder

**Import HTML** → **Import a website folder** takes a finished static design in three steps:

1. **File.** The folder with `index.html` at its top. It is read in the browser and
   not uploaded; scripts never run.
2. **Photos.** Each photo is looked for among the page's published photos and, by
   file name, in the media library, and matched only when both show the same: they are
   compared at 12 × 12 pixels, and their proportions may differ by 2%. Photos that aren't
   on the site yet are uploaded or chosen together through the panel's own dialog and find
   their place the same way. A photo that is still open has to be chosen or left out.
3. **Check.** A preview beside the list of what did not come along (forms, popups,
   videos, drawings, background photos, photos left out), what is there but needs
   finishing (a button without an address) and what was in the file twice. Each entry
   says where it was and what to do. The list can be saved as a text file. Creating the
   draft asks to confirm that both pages were compared, on a computer and on a phone, and that
   the list was read.

The look comes from the file as the browser draws it. `measure.ts` renders the inert preview (no
scripts, no requests) in a hidden sandboxed frame at 1440, 820 and 390 px and reads colours, letters,
borders and boxes. `dress.ts` writes them as rules of the closed style dialect, and the server checks
these as any other. Boxes become a stack, a row or columns, with gaps as margins. Parts that lie over each
other are put on the lines of a grid (`structure.ts` and `arrange()` in `dress.ts`), each screen its own:
they can overlap inside their own section, never outside it. Words that would be hard to read on their new
ground (contrast under 4.5, or 3 for large ones) become darker or lighter. A page that
could not be measured gets the general layout of edition 2 and says so in the review.

What the file shows one at a time (tabs, slides) becomes a strip that scrolls sideways, what folds open
becomes a `details`, and the menu button of a header opens a menu: a `popover` that closes with its button, with
Escape and with a press beside it, and is out of sight once a link in it is chosen. To the browser it is still open
then; its button only ever shows it, so one press brings it back. All of it works without a script. Parts that only
a script of the file could show stand folded at the end of their section, behind a line with their number.

`compare.ts` then compares the new page, drawn out of sight at the three widths, with the measured file:
its length, the size of each photo, and where each section and its parts stand. **Check what comes along** shows both
pictures beside each other with the sections that differ most first. A page more than 1.5 times as long (or
under 0.65), with a giant photo, or with sections missing or in another order is announced as one that does
not look like the file.
Photos that did not load, or were not in the folder, are missed in their section. Words are compared too: another
colour that nobody takes for the same one, letters a quarter smaller or larger, a much lighter or bolder title, and
words under a photo or under other words that the file keeps apart. Shades, slides that take turns and names that wrap
elsewhere are no difference. A result without differences is no approval, and the review says so: backgrounds, shadows,
drawings, the menu and what scripts add are not measured. Look at both widths yourself, and open the phone menu under
**Compare** once the draft is made.

Links to other files, such as `about.html`, have no address on the site yet. They stand on the page and in the phone
menu as words, and the list names each: select it, choose **Link** and say where it leads. When the links at the top are
gone on a phone and the page gets no menu for them, because they are in no `<header>` or `<nav>`, the review says that.

What the file gets from elsewhere is in neither picture, so `unread.ts` looks for it in the file: a stylesheet of
another site, a script that brings the look (classes without a rule), and empty parts that a script names or writes,
by their `id`, class or an attribute such as `data-include`, numbers that a script counts up, and what a script puts
beside something with `insertAdjacentHTML` or `append`. When that can't be told for sure it says “may”.
The review then says what is missing, where it comes from and what to do, and never calls the page close. Scripts are
only read as text for that. Nothing is fetched and no script runs. With **Keep the file’s own CSS** nothing is measured, so nothing is compared.

A finished Tailwind stylesheet can be read, of version 3 and 4: save it in the folder and link to it in `index.html`.
Class names with a sign in them (`.md\:flex`) get a plain name first, in the stylesheet and on the page. A `\` anywhere
else is refused, because it can hide a word.

#### What the import does not do well

These are known, and stay as they are for now. Avoid such parts in a file, or repair them on the canvas afterwards:

- **Soft light and drawings made with CSS.** A blurred glow becomes a disc with a hard edge, a photo that is mirrored
  comes out straight, figures drawn with borders and gradients stay behind without being listed, and a colour over a
  photo can be stronger than in the file. Use a finished image for these.
- **Light text on a dark background that a script or a faraway part draws** can become dark on dark. Give the section
  itself its background colour.
- **Side space on a phone** can be missing when the file makes it in an unusual way. Give each section its own padding.
- **A section wider than the window** can become a strip that scrolls sideways, with its heading and button out of
  sight. Avoid rows that run out of the window, but for a row of cards.
- **Popups.** The text of closed popups can come out as a line such as “+3 …” at the end of a section. Take popups out
  of the file, or remove that line.
- **“The file hides this text”** can be said of a panel that visitors do see, when a script shows it. Look at the file
  before you add the text again.
- **Round icons** in a row that shrinks can become ovals. Give them a fixed width and height.
- **An old draft with parts of two formats** is refused for review with “Only static page elements, safe links and
  published image fields can enter review”. The reason is the two formats: import the page again.

A button becomes a link without an address, with its photo and text kept; tabs become
links to their panels, and hidden panels are shown. `lossReport.ts` works out the list from
what arrived, not from what the converter meant to do. `npm run test:bridge` checks in Chrome that
every text, photo and button of a sample page is on the new page or in that list.
`tests/Browser/guided-import.mjs` takes the three steps in a disposable lab.

Use up to 24 paths of at most 200 ASCII characters each. Use simple names with
letters, digits, underscores, dots and hyphens, optional leading `/` or `./`,
and JPEG, JPG, PNG, WebP, AVIF or GIF extensions. URLs, query strings, SVG
and parent directories are excluded. The combined 100 KB limit includes the
encoded mapping. Changes to the mapping require another conversion review.

For plain fragments without figures, semantic navigation, footers, asides,
linked CSS or inline styles the original library mapping applies.

- `main`, `section`, `header` and `div` flatten into ordered sections.
  `h1` becomes a Hero and `h2`–`h6` become article headers. The following
  paragraph becomes a caption. Standalone paragraphs use an article caption.
- Consecutive articles or a list (`ul` or `ol` with `li`) become a grid
  of up to 24 cards. Each card accepts plain text or a heading with an
  optional paragraph. Whitespace collapses and list markers are lost.
- Use standalone links with plain labels; see [Links](#links).
  Match each image to an authorized published image field. Use
  optional literal `alt`. No URLs, uploads or external lookup.
- Presets use version 2. Images use the existing image section. Classes and
  IDs are dropped with notes. Embedded stylesheets, scripts, event attributes, templates,
  comments, forms, embedded content, SVG, mixed inline markup and unknown
  elements block conversion. Fix malformed or blocked input before retrying.

### Sending a version back, and names

A designer can name a version when choosing **Request review**. That name, the time it was saved and
who made it are shown the same way in every list, question and history entry. A version without a name
shows a short id instead.

A version that visitors see now can't be sent for review: the request is refused with 409. One that was
taken back, or is published but not shown, can be sent again.

Any reviewer of the page can choose **Ask for changes** with a note of up to 1,000 characters. The version then counts
as *Changes asked for*, an approval of it is removed, and the designer sees the note on the canvas until
they send a new version for review. No message is sent outside the editor. A version that has ever been published can't be sent back, because
restoring it depends on its approval. Publishing and sending back take the same lock: one of them
happens, never both.

`POST /admin/visual-editor/layout/return` takes `revision` and `note`, from a reviewer of the page it was
sent to. The name, the note and the time are kept in `sve_layout_reviews` (three nullable columns); run
`php artisan migrate`. Each time a version is sent back it is recorded in `sve_layout_audit` as `return`.

## Editions of the section styles

The outer frame of an imported page carries `edition`, the version of the section styles it was
imported with (`data-edition` in the fragment, a closed list in `src/Layout/Editions.php`). A page
without one is printed exactly as before editions existed.

To change how sections of imported pages look, add an edition: put its number in `Editions::KNOWN`
with a stylesheet `resources/css/edition-<n>.css`, add that to `build.mjs`, and have
`staticPage.ts` write the new number. Never change a stylesheet that is out, including
`cover.css`, `masthead.css` and `flow.css`: pages people already made would move. An unknown number
is refused with a message to update the package, never drawn as another one.
All frames of a page have the same edition, since only that one's stylesheet is printed. A page with two is
refused when it is saved, imported or published. Built-in sections and frames without an edition can stand beside it.

Edition 3 is for pages whose look was measured: every part starts from the few rules in `edition-3.css`
and has its own look and place. The server accepts these besides what other pages use, each from a closed
list: `data-shape` (a colour or small drawing, with nothing in it), `data-menu` (the menu button of a
header), `data-fold` (`shut` or `open`), `data-quiet` (a link that shows only its icon), `data-flow="rail"`,
and in styles `grid-column` and `grid-row` up to 12 columns and 24 rows, rows of up to 20,000 px, `z-index`
0–9 and `opacity` from 0.05. They are refused outside edition 3. The outer frame clips the
page and layers only within itself, so nothing of a page can lie over the admin or what is around it. The parts of
a section are layered among themselves; sections share the frame, so that a header can stand on the photo of the
section below it.

In editions 2 and 3 photos carry their width and height and the media library's smaller copies. The first
two load at once, the others when they come near.

A published page is kept as it was approved, so the copies have to be there by then. While the media
library is still making them, whoever approves or publishes the page is told for how many photos.
Nothing stops them: on a site whose queue isn't running the page can be published with the full
photos. `php artisan queue:work` (or the site's worker) makes the copies, and `php artisan
sunrice:media-sizes` makes them without a queue. An approval given before they were ready has to be
given again. To give a page that is live already its copies, change something on it and publish that.

### Preserving a styled fragment

A stylesheet link, inline style, `nav`, `aside`, `footer`, `figure` or `figcaption` switches the entire paste to nested
editable elements. Containers keep their order, headings retain their level
and paragraphs, links and images stay separate. For example, try

```html
<section style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:24px;padding:2rem">
  <div><h1 style="font-size:clamp(36px,6vw,80px)">Coastal seeds</h1><p>New for spring</p></div>
  <img src="garden" alt="Greenhouse" style="width:100%;height:280px;object-fit:cover">
</section>
```

Each element accepts up to three attributes and containers have 24 child slots.
The worker reads up to 2,048 bytes per style attribute and 32 properties.
`FragmentStyle` converts supported values to tagged numeric and enumerated
arrays in `paint`. The registry checks the same grammar on save and render.
The private preview scopes generated rules by element ID. No stylesheet,
selector, event or raw attribute is retained as styling.

- Use block, flex with wrapping and alignment, equal grid tracks or the
  auto-fit pattern above. Unequal grids support two to four tracks such as
  `1.25fr 2fr` or `minmax(0,1fr) minmax(0,2fr)`. Use 0.1–12 fr per track
  with up to two decimal places. Tracks use a zero minimum, so long content
  can shrink differently from plain CSS. Test fixed widths on a phone.
- Use pixel spacing, dimensions and radii, percentage widths, hex or comma
  RGB colors, solid backgrounds, simple borders and a single colored shadow.
  Rem lengths use a 16 px root. Fluid clamps use the preview container width.
  Heights in vh depend on the actual viewport. Images default to a width cap.
- Use local system, Georgia, Arial or generic font stacks, numeric weights,
  unitless line height or 8–240 px, and small em tracking or −4 to 16 px
  with up to two decimal places. Platform fonts can change wrapping.
- Single lengths also accept 0–100 vw on dimensions, 0–16 vw for spacing
  and radii and whole percentages through 100 for spacing and radii. Use
  a bounded pixel/vw clamp for fluid type. The editor converts vw to cqw
  relative to the preview sheet. Keep multi-value spacing in pixels or rem.
- For a two-color gradient, use `background:linear-gradient(135deg,#fff,#e2b077)`.
  Use an integer angle from 0 to 360 or a direction such as `to right`.
  Stops accept hex (including #RGBA), named colors and comma RGB/RGBA.
  The background shorthand clears the previous color or image. Use
  `background-color` and `background-image` to set the two separately.
  Also supported are inline grids and flexboxes, reverse flex directions,
  align-self, overflow-wrap, justified text, and wrap, balance or pretty
  for text-wrap. Browser support can vary.
- Review omitted declarations before confirming. Malformed or unsafe values
  such as URLs block conversion. Classes and IDs are discarded.
  Double-click text or press Enter. Use the inspector for link labels and paths,
  image fit and media, colors and supported pixel values. Other imported values
  are preserved without dedicated controls. Re-paste to change those values.

### Linking CSS from local files

In **Import HTML**, choose all the UTF-8 CSS files together **before** pasting.
Paste the stylesheet links as top-level siblings of the fragment. For example,
select `base.css` and `sizes.css`, then paste

```html
<link rel="stylesheet" href="css/base.css">
<link rel="stylesheet" href="sizes.css">
<section class="coast"><h1>Tideline Growers</h1><p>Seeds for coastal gardens.</p></section>
```

For `base.css`, try

```css
.coast { padding: 56px; color: #14382e; background: #f5f1e6; }
.coast > h1 { font-size: 72px; margin: 0; }
```

For `sizes.css`, try

```css
@media (min-width: 768px) and (max-width: 1023px) {
  .coast > h1 { font-size: 54px; }
}
@media (max-width: 767px) {
  .coast { padding: 20px; }
  .coast > h1 { font-size: 38px; }
}
```

The final filename must match exactly, including case. Use simple ASCII names
and local paths, optionally starting with `./` or `/`. Remove query strings,
fragments, parent paths and extra link attributes. Paths are lookup labels.
The editor reads only the files you choose and sends their contents with the
fragment to the local worker. It never resolves paths or fetches a URL.
Rename duplicate filenames and update their links. If a file is missing or
unlinked, select the complete matching set and paste again.

- Use up to eight links and files within 100,000 bytes combined, including
  JSON encoding. The existing 262,144-byte converted tree limit still applies.
  Use up to 2048 blocks per file, 1024 selectors overall and 32 matching entries per element. Each rule's
  declaration block has the same limits and value grammar as inline styles.
- Use tags, `*`, ASCII class and ID names, compound selectors, comma lists,
  descendants and direct children. Keep each selector within eight compounds
  and eight class or ID tests per compound. The worker matches against the
  original tree once. It discards selectors, filenames, classes and IDs.
  Reordering a block retains its matches. Browser inheritance follows the
  current tree. Specificity wins, then link and rule order, then declaration
  order within a block. Inline declarations override linked rules.
- Use inclusive integer pixel min/max widths up to 9999, optionally with
  `screen and`. Combine two conditions with `and`. **Preview width** includes
  matching breakpoint edges between 320 and 1920 px. The canvas uses the
  chosen width even when scaled. Compare uses the saved sandbox's viewport.
  To change the original media rules, edit the source files and import a new copy.
- Define up to 32 case-sensitive literal constants in top-level `:root`
  blocks in the selected files. For example, `:root { --Ink: #163c36; }`
  and `h1 { color: var(--Ink, #333); }`. Later definitions in link order
  win. Both linked and inline declarations can reference them. A name starts
  with two hyphens and an ASCII letter, then up to 29 letters, digits,
  underscores or hyphens. Values and fallbacks are simple literals up to
  64 characters. Use at most four references per value. The resolved value
  must fit 160 characters and pass the same typed grammar. A missing name
  without a fallback blocks import. No variable names or expressions persist.
  Scoped definitions, aliases, nested functions in fallbacks, custom fonts,
  calc, hover, animations and image URLs remain outside the supported subset.
- Review omissions before confirming. Unsupported selectors such as pseudo
  classes, unsupported properties or values, and unsupported media or other
  at-rule blocks can be skipped with notes. Remove inline style elements,
  comments that split tokens, nested rules, imports, URLs, scoped variables,
  escapes, quoted strings,
  `!important` and executable syntax. Unsafe or malformed input can block the
  entire import. Local image field bindings still apply.

### Project styles for imported layers

Configure up to 24 named styles in the local import workspace. Keep these
definitions in Git and increment the version when updating a definition.
For example, inside the existing layout array:

```php
'project_styles' => [
    'Forest' => [
        'version' => 1,
        'values' => ['color' => '#146744', 'font-weight' => '700'],
    ],
],
```

Select an imported layer, choose **Change it on** and a **Project style**,
review its values and apply. The editor merges this version as one undoable
edit. Other devices and properties are preserved. Device-specific edits
still win over All screens. Later library changes do not silently restyle
existing drafts. Select a new version explicitly to adopt it.

Each style accepts 1–16 supported typography, color, background, border,
shadow, gap or padding declarations. Invalid definitions are omitted as a
whole. Only typed values reach the canvas. Set `PROJECT_STYLES=1` when
running the import browser check with the Forest fixture above.

### Editing an imported layer

Select a layer and choose **Preview width**. **Change it on** starts on that
device only. A dot on a device button means the layer has settings of its own there. By default Mobile ends at 767 px, Tablet spans 768–1023 px,
and Desktop starts at 1024 px. The project phone and tablet settings supply
the actual edges. Imported media queries still run at their own widths.
A query at 850 px can change the imported design inside Tablet. A Tablet
edit covers the full Tablet range. Preview both sides of each edge.

- Choose **All screens** explicitly for shared changes. A device edit wins
  over the shared value. Changing layer or device returns to device scope.
  The inspector lists scopes with edits and flags any device value masking
  a shared change. **Follows the page** and **Not set** mean no explicit
  declaration here.
  Numeric controls use the displayed units. Entering pixels replaces a fluid
  value for that scope. A striped color well means unset or transparent.
  Choosing a color makes it opaque. Hide a gradient to expose the fill.
- Reset one property with its arrow or reset the current scope. **Restore
  imported styles** clears every scope on this layer. Undo and redo use
  the ordinary draft history. Check **Draft saved**, reload, then use
  **Compare** to verify the saved revision. A conflicting tab can save
  its edits as another private copy. Imported drafts stay private by default.
- The optional `edits` map on imported elements has nonempty groups named
  `all`, `desktop`, `tablet` or `phone`, each with at most 32 typed properties.
  The existing tree size limit applies. Linked matches, original inline
  `paint`, shared edits and the active device group apply in that order.
  Reset removes empty groups. Older drafts need no migration. Changes made
  before this feature are part of their saved inline baseline.

Set `RESPONSIVE=1` for the Almanac fixture, custom edge checks, phone edits,
undo, redo, shared and device precedence, reset, reload and conflict recovery.
Set `LINKED=1` when running the fidelity driver below to test Tideline and
Studio with two files each at 390, 767, 768, 1023, 1024 and 1440 px.
Set `RECORD_IMPORT=1` to record the editor. Use `MEASURE_IMPORT=1` with linked files for five additional timed saves per design.

Run `BASE_URL=http://127.0.0.1:PORT node tests/Browser/layout-fidelity.mjs`
to compare trusted local fixtures with the saved private preview at 1440 and
390 px. Use `BASELINE=1` only against the original Phase 5 lab to capture the
stripped comparison. Both fixtures require the same authorized garden image.

Run `BASE_URL=http://127.0.0.1:PORT node tests/Browser/layout-import.mjs` on
a disposable Tideline lab with the designer account, garden and cover images.
Set `EVIDENCE_DIR` and optionally `RECORD_IMPORT=1` for screenshots and video.

### Colours of the canvas

The bars, panels and dialogs use the panel's colours: they follow dark mode and the brand colour
of **Settings → Branding**. The page on the canvas, in the library's samples and in the previews is
always drawn as on a light screen, so nothing measured on it or saved depends on the panel's appearance.
In `visual-editor.css`, use the panel's variables around the page. For a line on the page use `--sv-mark`,
which shows on light and dark. `node tests/Browser/canvas-colours.mjs` checks this without a site.

### Styling and images on the canvas

The toolbar beside the selected layer has what people change most. It makes
the side panel's edits, for the device on the canvas, and both show the same
values. It sits above or below the layer. A layer taller than the canvas, or
a narrow window, gets it in a row under the canvas. It never covers the layer.

- **Imported text and containers**: text size, weight, text color, fill,
  alignment, spacing, corners and, when the project has them, **Style…** for
  a project style. Colors offered first are those of the project's styles,
  then those already on the page.
- **Imported images**: **Replace**, **Alt text**, **Crop** (image fit, height
  and one of nine places to keep in view), spacing and corners. Replace offers
  the images published on the page. Where pages can be released, picking one
  on Tablet or Mobile changes that device only. Double-click an image, or press
  Enter on it, to open them. Replace also opens the media library (below).
  The alt text and the decoration mark are for every screen.
- **Built-in sections** keep their fixed choices: heading size, alignment,
  spacing and, where they apply, columns, gap and image fit. **Why fewer
  options?** says so in the toolbar.
- The first word is the reach of a change, such as **Mobile only**. A value set
  for that device is outlined, with ↶ to reset it to what it follows.
- **Spacing** shows handles on the layer. Drag one, or focus it and use the
  arrow keys, Shift for ten. In a built-in section they move between Compact,
  Normal and Roomy.
- A change to one value keeps the other imported ones: grid tracks, gaps,
  shadows, gradients and image focus. A reset gives back the imported value.
- Some recognised page layouts (covers, page headers, slide rows) set their own
  space or size. The toolbar says so when a value set here does not show.
- Several quick changes to the same value are one Undo step.
- Alt+F10 goes from the layer to the toolbar. Escape closes what is open in
  it, then returns to the layer.

`BASE_URL=http://127.0.0.1:PORT node tests/Browser/canvas-style.mjs` checks all
of this on a disposable lab with import and two published images.

The first choice in the toolbar says what a change counts for: the device on the canvas, or **All
screens**. The side panel shows the same choice, and it holds for the next layer. A value for all
screens takes the place of the one this device had; another device that has its own keeps it, and
the toolbar names it. A line height in pixels becomes a proportion when the text size changes.

In a small window, or a page enlarged to 200%, the side panel opens from **Settings** in the top bar
and lies over the canvas.

### Images from the media library

People who may see the media library (`sunrice.media.view`) can put any of its
pictures on the canvas, not only the images in the page's fields: **Replace** on
a selected image, the image controls in the inspector, or **Image from the media
library** under *Add section*. The dialog is the panel's own, with its folders,
search and pages of thumbnails, and loads when it is opened. People with
`sunrice.media.upload` can also upload in it. The file goes through the panel's
own upload route, with its rules for size, type and dimensions, and is then in
the library like any other: public at its address as soon as it is uploaded,
whether or not the draft is published.

A new picture starts with the library's description in the page's language. If
it has none, the toolbar asks for one.

**What is stored.** A reference to the media record where an image otherwise
names a field: `"field": "@media/12", "media": 12`, and the same in `sources` for a
tablet or phone image. Never an address. Drafts and releases made before this
are unchanged and need no migration. An older version of the package refuses
to load a layout with such a reference, so put those pages back to a field image
or restore through Git before downgrading.

**What is checked, and when.** On every save, preview, approval, publication
and rollback the server looks the record up again. It refuses one that is
missing, in the trash, not on the public disk or not publicly readable, not a
picture (SVG files and icons are not accepted either), or not served from this
site's `/storage/`. The person asking needs `sunrice.media.view` as well as their
right to edit, review or publish. Nothing copies a file or changes who can read it.
A layout uses at most 100 different library images; they are read in one query.

**When a file in use changes later:**

| In the library | The live page | Drafts, approvals and older releases |
|---|---|---|
| Moved to the trash or deleted | Stays, without that image. A phone or tablet image falls back to the desktop's. | Can't be saved, approved, published or restored until another image is chosen or the file is restored. |
| Restored from the trash | Shows the image again | Work again |
| Replaced by another picture | Shows the new one, as everywhere on the site | An approval given before is no longer valid: review again |
| Replaced by something that is no picture | As for the trash | As for the trash |

The library shows the published layout under *Used by*, and asks before a file
in use is deleted. Drafts and older releases are not listed there.

`BASE_URL=http://127.0.0.1:PORT node tests/Browser/canvas-media.mjs` checks the
canvas side on a disposable lab.

### Moving and sizing on the canvas

Select a layer on the page or in Layers. The action bar shows the layer
kind, order controls and, when supported, its width on the current device.
Use **Settings** or Alt+Enter from the canvas to focus the inspector. Escape
from the inspector heading or **Focus on canvas** returns to the layer.

- **Order applies at all widths** within this draft. Drag the dotted grip
  above a selection onto a sibling. The blue line marks the insertion point
  before or after that sibling. Dropping without a line leaves order alone.
  The arrows and Alt+Up / Alt+Down move one place in document order, even
  in a reversed flex row. Reordering preserves each subtree. You cannot
  drag into another group or page. Hold the pointer near the top or bottom
  edge inside the canvas to scroll. Move away from the edge to stop.
- **Copy style** takes the selected imported layer’s explicit appearance at
  the displayed width. **Paste style** merges color, typography, background,
  border and shadow overrides into the target device only. Other device
  overrides, layout, content and CMS links stay intact. Reset individual
  properties or use Undo to revert a paste. Copied values stay in the open
  canvas and disappear on reload. Paste is disabled if the result would
  exceed 32 properties for that device.
- **Width applies to the displayed device** even if the inspector is set to
  All widths. Drag the right handle to preview 10–100% of the containing
  block or equal grid track. The outline previews width only. Text reflows
  on release. Use minus/plus for five percentage points, or focus the handle
  and use Left/Right for one point, Shift for ten. Reset width removes only
  this device's width override, revealing any shared or imported value.
- Width handles are for imported layers with a measurable width. Fixed
  presets, inline text links, flex children, unequal grid tracks and some
  margin, padding and min/max constraints use the inspector instead.
  Under **Size and layout**, Fluid width and Fluid cap set width and
  max-width as integer percentages from 10 to 100. Their pixel fields
  replace the same properties. Existing height, image fit, type, spacing
  and constraints still apply. Check the saved result at both device edges.
- Escape cancels a drag. Each completed gesture adds one history step and
  uses normal autosave. Undo and redo also work with Ctrl/Cmd+Z and
  Ctrl/Cmd+Shift+Z outside text inputs. Wait for **Draft saved** before
  reloading. Guides and tools stay outside the preview and saved document.

For the interaction check run the fidelity driver above with
`RESPONSIVE=1 CANVAS_TOOLS=1`. This uses the signed private preview and
the same disposable Almanac fixture. Run the regular responsive comparison
separately without `CANVAS_TOOLS`.

### Map published content in the private inspector

Use an isolated local copy with the inline editor, library and import enabled.
Keep activation off. The bindings pilot requires the same loopback host and
client and local public disk as import. Add these keys inside the existing
single-page `layout` configuration. Substitute handles from the actual
published entry blueprint and grant designers only the fields they may read.

```php
'bindings' => true,
'fields' => [
    'title' => 'text',
    'intro' => 'text',
    'garden' => 'image',
    'cover' => 'image',
    'harvest' => 'cards',
],
'cards' => [
    'harvest' => ['title' => 'crop', 'caption' => 'description'],
],
```

1. Select a heading, paragraph, leaf list item, caption, button, image or
   card group. Imported HTML uses the same inspector. Choose a source in
   **Published in the CMS** or **Published image**. Text on the canvas becomes
   read-only while mapped. Links keep their validated address.
2. Check the locale and fallback. A mapping applies at every width.
   A card group displays the visible published rows in CMS order and
   keeps the original cards for unbinding. Use the group's style controls
   for layout. Row contents are edited in the CMS.
3. Wait for **Draft saved**, then **Compare**. The sandbox reads the
   current publication. Reload the editor after publishing CMS changes.
   A later publication can change every use of a field. Existing review
   and revision checks still apply. Mapping never saves a CMS draft.
4. Choose **Typed on the page** or **Cards on this page** to restore the underlying copy or cards, or **Restore
   original image** for the previous pinned image and alt settings.
   Undo and redo work within this session. If a dependency disappears,
   reload and restore local content or choose another available source.
   An unavailable image requires a valid replacement or removing the layer.
   Invalid references block save and signed preview.
5. Only authorized title editors see the separate CMS draft control.
   Use **Review in CMS** for publication. All other edits to CMS content
   stay in the CMS. A saved CMS draft never substitutes for published text.

Only the configured live translation and the CMS's normal shared fields
are used. Text slots accept unconditional plain text or textarea fields,
plus the entry title. Limits are 60 characters for button labels, 180 for
headings and 1,000 for captions. Use an existing single media field pointing
to a public, resizable, same-origin local image. Inline image access requires
`sunrice.media.view`. A configured repeater needs 1–12 visible rows with
distinct stable CMS row IDs, a plain title and an optional plain caption.
The stored and expanded trees each have a 500-node ceiling. Layout saves
with mappings require the inspector's page and locale scope key. Older
trees remain readable. No schema creation, expressions, arbitrary URLs,
nested repeaters, flexible blocks, custom field types or cross-entry lookups.

Run `node tests/Browser/layout-bindings.mjs` with the loopback lab variables
above and the example mapping. The fixture uses the published intro
“A field guide to coastal gardens”, visible crops Dune carrots, Coastal kale
and Sea fennel, a hidden row, garden ID 2 and a different cover image.
Set `RECORD_IMPORT=1` to capture the interaction.
With the same fixture, `CMS_BINDINGS=1 node tests/Browser/layout-import.mjs`
also checks a styled HTML paste, saved heading, paragraph and link label,
the unchanged link destination and restoration of prior edits.

## Release checklist for the private pilots

- Keep import, device edits, canvas controls and CMS mapping on a disposable
  loopback installation. Keep activation and source writes off. Use a separate
  database, session keys, cache, media disk and logs. Confirm the persistent
  limiter survives process restarts. Never use an array cache for qualification.
- Inventory the exact host, site, path, view, translation ID, locale, field
  handles, media pins, breakpoints and preset versions. Back up the database,
  media and matching code and assets together. Test restoration on a second
  isolated copy. Check that visitors still receive the reviewed Blade view.
- Phases 6–9 require no new tables or revision conversion over Phase 5.
  Keep the PHP package and compiled panel assets together. Reload open tabs.
  Check existing field mappings against the current unconditional plain text,
  textarea and media definitions before editing. Resolve unavailable sources
  in the CMS or restore local content while the compatible pilot is available.
  Preserve the original revisions. Earlier readers may reject the new keys.
- Verify role separation with independent sessions. Inline image approval
  requires current media access. Release checks that access for the publisher
  and rechecks the reviewer on promotion. After a role change, refresh the
  comparison and verify access again. Never grant media access just to clear
  an error.
- Test a lost response, an outdated tab, a private copy, process restart and
  preview expiry. Compare the actual saved revision in each project range.
  Check anonymous responses, proxy caches and logs for draft content and
  signed URLs. Record timings, versions and outcomes without request bodies.
- Stop on disclosure, authorization failure, lost edits or mixed revisions.
  Set the read-only switch, refresh configuration and restart workers.
  Preserve the database and audit evidence. Keep activation off and use
  the reviewed Git fallback. Restore matching application and panel versions,
  verify anonymous pages and existing drafts, then repeat the failed check
  in isolation. Never roll the CMS database back over newer publications
  to undo a layout. Keep incompatible revisions for recovery with their
  matching reader.
- Require separate release approval after target database, browser, cache
  and proxy checks, repeated performance passes and a timed recovery drill
  under traffic. The local pilot cannot qualify in-app publication.

### Local rehearsal for a static HTML release

The sole exception to the private import rule is an isolated local rehearsal.
Use a disposable database, loopback listener and separate designer, reviewer
and publisher accounts. Never expose this instance through a proxy or tunnel.
Anonymous visitors to that local page **will see** the active layout.

1. Meet both sets of prerequisites above for import and layout activation,
   including the Git fallback slot, verified host, cache bypass, persistent
   limiter, SQLite and renderer version. Leave source writes disabled. In
   this lab only, set the boolean `layout.import_release` and the separate
   `layout_activation` switch to true. Neither is enabled by default.
2. Import a styled fragment such as
   `<section style="padding:24px"><h1>Local launch</h1><p>Reviewed text</p></section>`.
   Only imported static text and containers qualify. Every layer must
   retain its import marker. Links, images, CMS bindings, mixed trees and
   preset versions (including plain imports converted to presets) stay
   private. No raw HTML or CSS goes into the release.
3. Wait for **Draft saved**, then **Request review**. The reviewer must
   refresh Compare and approve the saved revision with the rehearsal
   enabled. Prior private approvals do not carry over. The publisher
   selects the approved version and uses **Publish now**.
   Check the anonymous page against the reviewed preview at each width.
   Surrounding site styles may affect the final layout.
4. Choose **Original page** and **Restore this version** before removing
   the switches. Confirm the anonymous page shows the Blade fallback.
   Turning off `import_release` alone immediately hides the import on
   uncached requests but retains the active pointer. Turning it back on
   can show that release again unless you restored Git. Keep the original
   activation prerequisites available until rollback is complete.

Staging and production remain excluded. Run the feature checks with
`vendor/bin/pest tests/Feature/LayoutDraftTest.php`.

### Dynamic collection cards in the private inspector

With private bindings enabled and activation off, a developer can expose a
named feed inside the layout configuration. For example, add `'recent' => 'cards'`
to `fields` and configure:

```php
'collections' => [
    'recent' => ['collection' => 'articles', 'limit' => 6],
],
```

Select a card group and choose **recent** under **Published cards**. Reload
after changes in the CMS. Choose **Cards on this page** to restore the original cards.
Only the binding name is saved. The current page is excluded. Each feed
returns the latest 1–12 public titles and publication dates in the exact
page language, ordered by publication time then translation ID descending.
The editor checks collection view access and public visibility on each
request. It resolves the feed once per request regardless of reuse.

Use up to three distinct aliases, separate from repeater fields. Unknown,
empty or inaccessible feeds block a bound preview or save. No arbitrary
filters, query strings, raw fields, cross-locale fallback or public rendering.

### Import several pages (private import)

In **Import HTML → Import several pages**, multi-select 1–8 UTF-8 HTML fragments
and up to eight linked stylesheets. Optional lowercase `_header.html` and
`_footer.html` are copied before and after each fragment. Put common
stylesheet links in the header and page-specific links in the page. Use
unique filenames, including across directories. Select files explicitly.
No folder traversal, archive extraction, remote fetching or script execution.

For example, select these four files together.

- `_header.html` — `<link rel="stylesheet" href="base.css"><header><p>Studio</p></header>`
- `base.css` — `header { color: #164535 }`
- `home.html` — `<main><h1>Home</h1></main>`
- `about.html` — `<main><h1>About</h1></main>`

Use one path convention across all pages. The same local image path gets
one published image selection across the kit (24 distinct paths maximum).
The selection limit is 500 KB total. Each assembled page including JSON
encoding must fit the existing 100 KB import limit. Shared parts become
independent copies. No new CMS routes, link rewrites or global sync.

Check each preview before creating drafts. Review tickets expire after
three minutes. Creation runs sequentially within the current layout scope,
one private copy per page. Keep each **Open draft** link before closing.
If creation stops, retry within the ticket lifetime to skip acknowledged
pages and reuse the remaining tickets. After expiry check existing copies
before starting over with missing pages only. This is not a transaction
across pages. Closing the dialog discards the in-memory list.

Run `BASE_URL=http://127.0.0.1:PORT node tests/Browser/site-kit.mjs` on
the disposable import fixture to exercise partial failure and recovery.

#### Map kit filenames to existing CMS pages

By default the kit creates copies of the current layout. To give each
fragment a separate CMS context in a disposable local project, keep
`layout_activation` false and set `layout.kit_pages` inside the layout
configuration. For example, replace both IDs with actual **translation**
IDs in the configured locale, not entry IDs.

```php
'kit_pages' => [
    'home.html' => ['path' => '/', 'translation' => 1],
    'about.html' => ['path' => '/about', 'translation' => 2],
],
```

Use one to eight unique translations sharing the parent template and
field configuration. The same host, designer list and locale apply.
Use exact filenames. The shared header and footer do not need entries.
The picker resolves destinations only after selecting files. Each page
must be live, publicly visible, viewable by this designer and match the
configured path and language. A missing destination stops the kit before
creation. Check each path and locale beside its filename before confirming.
Match images per destination because the same field can hold different
published assets on each page.

These are isolated layout drafts. No CMS entries, titles, menu items,
templates, links or public routes are written. The initial layout for a
destination is empty. Compare shows the draft against that empty state,
not a capture of the public website. Keep the draft URLs. The destination
key binds the page to its parent scope, and access is checked on each
request. Moving or unpublishing a page, changing the parent scope or
removing a mapping can make its copies inaccessible. Restore the original
configuration and visibility to recover them. Review, title edits, release
and activation are unavailable in destination workspaces.

On the disposable Home/About fixture above with the garden image on Home,
run `KIT_PAGES=1 BASE_URL=http://127.0.0.1:PORT node tests/Browser/site-kit.mjs`.
Verify separate destinations, partial retry, editing, reload and signed preview.

### Release checks and recovery

Before rehearsal, verify a persistent file, Redis or database limiter. Array
is accepted only in automated tests. Unknown drivers, null and failover
stores cannot authorize a release. A driver name does not establish
durability. Check persistence across restarts and shared access on the
actual host before enabling a pilot.

The public slot rechecks the CMS page cache and nonce policy on each render.
If they drift it uses the Git fallback. Verify the origin sends
`Cache-Control: private, no-store` on the configured path and verify the
same at the edge. Purge previously cached pages at the proxy before a
rehearsal and after rollback. This package cannot evict third-party caches.

Stored revision bytes must match their saved digest. A mismatch stops
editing that revision and makes the public slot fall back to Blade. A
rollback to a stored artifact also requires its exact stylesheet to match
the current render. These checks detect storage inconsistency. They do
not protect against someone able to rewrite both data and digest.

If the editor cannot open the active revision, turn off layout activation
through deployment configuration, reload workers and verify the Git page
anonymously. Preserve the database and audit log. Restore a known-good
backup in isolation and verify the page and approval history before
recovery. Do not regenerate a digest from damaged data.

For the isolated Site Kit test above, set `KIT_BROWSER` to `chrome`,
`firefox` or `webkit` and use a separate evidence directory for each run.
Playwright WebKit does not replace Safari on physical devices.

### Phase 18 · Local website preview and text drafts

In the isolated HTML import pilot, choose **Import HTML → Open local
website**. Select a trusted, self-contained folder with a top-level
`index.html`. Choose a width, search for a text block, edit it and select
**Apply text**. Use **Reset block** to undo that block. **Download local
draft** saves text and design choices in plaintext JSON. Protect the download
as you would the original. To resume, reopen the folder and choose **Restore
draft**. The SHA-256 check identifies the same HTML input. It does not
authenticate the draft or check updated styles and images. Closing discards
local changes.

Offline preview keeps text changes in browser memory until an explicit transfer.
Preview alone never creates a CMS revision, writes source files, or enables publication.
For CMS editing and release review, keep using the typed importer or Site Kit.
A static visual match does not imply interactive or CMS compatibility.

- Use simple relative paths and UTF-8. Select up to 256 files, with 12 MB
  of supported files total, 2 MB per asset, 200 KB per HTML, CSS or SVG
  file, 8 stylesheets, 2,000 elements, depth 40 and 24 MB of expanded asset
  references. Prefer local WOFF2, PNG, JPEG, WebP and simple SVG drawings.
- The editor reconstructs supported elements in an opaque sandbox with
  scripts and connections disabled. The preview uses local CSS, separate
  from the typed CMS style rules. Keep the iframe sandbox, parent CSP and
  frame CSP in place. Do not reuse this HTML in the panel or public renderer.
  Only open trusted designs. Complex styles or highly compressed images can
  exhaust rendering resources even within the limits.
- Remote references, scripts, navigation and form submission are disabled.
  Dynamic menus, animations driven by scripts, unsupported markup, root
  attributes, CSS imports, image sets and escaped CSS can differ or fail.
  Check warnings and compare the result before editing.

Run the following on trusted frozen fixtures (one subdirectory per site)
with Chrome, project dev dependencies and Python with Pillow. Use a fresh
output path outside the fixture tree. Protect screenshots as private data.

```sh
node tests/Browser/document-fidelity.mjs "$SITES" "$SHOTS"
python3 tests/Browser/document-diff.py "$SITES" "$SHOTS" > scores.csv
BASE_URL=http://127.0.0.1:8000 LOCAL_SITE="$SITES/example" KIT_BROWSER=chrome node tests/Browser/local-document.mjs
```

The first two commands compare static source and generated output with
JavaScript off and reduced motion at 1440×900 and 390×844. Each full page
and first viewport must match at least 95% of pixels within 8 levels per RGB
channel. The CSV also lists exact percentages. Timings include local
conversion and an edit serialization check, excluding paint and CMS saves.
The last command needs the disposable designer fixture with import enabled
and an editable H1. It checks the actual sandbox, text download and restore,
and blocked requests. WebKit GTK uses a simulated directory FileList.

### Phase 19 · Move selected text between the website and Sunrice

Open a trusted website as above, select a text block, apply any local edits
and choose **Use in Sunrice**. Check the destination page and language.
Opening this screen is local. Nothing is synchronized automatically.

- **Private canvas copy** starts with the selected block checked. Choose up
  to 50 blocks in document order. **Check the selected texts** sends the checked
  text in generated heading and paragraph tags to the existing private import
  route. The page markup, styling, fonts and images stay local. Headings are
  limited to 180 characters and paragraphs to 1,000. The combined request
  must fit in 100 KB. Existing parser restrictions still apply.
  Review the converted blocks and warnings before choosing **Create private
  copy**. Open the link in the result, double-click the heading on the canvas,
  edit and press Enter. Wait for the saved status before reloading. This is
  a separate text layout using Sunrice styles. Never replace a full page
  with this copy without reviewing its contents.
- **CMS page title** appears when the current user can edit the entry draft.
  Compare the existing and proposed title before saving. This updates just
  the current locale's draft title through the normal versioned CMS operation.
  A stale version requires reloading and reviewing again. Download local work
  before reloading. Neither action publishes the page.
- To reuse a change in the original design, open the folder from the desired
  canvas or entry, select the destination text block and expand **Copy from
  current draft**. Inspect the local canvas text or CMS draft title and choose
  **Use in local preview**. The list uses stored text, including local fallback
  values, without resolving published bindings. Download JSON to retain local
  edits. There is no persistent link to files on the user's device.

For a disposable loopback lab only, run the Phase 18 browser test with
`TEST_DOCUMENT_TRANSFER=1` and the Sigana fixture. This writes private layout
copies and changes the CMS draft title. Chrome also checks that a concurrent
stale title save is rejected. Run without that variable for offline checks.

### Phase 20 · Direct editing on the original local design

Open a trusted local folder as in Phase 18. Apply pending panel changes,
then choose **Edit on page**. Click visible text and type. Enter or blur
keeps that edit in the session. Escape reverts the current block. Switch
widths without reloading. **Discard changes** returns to the prior preview.
**Apply to local preview** applies changes in memory. Download
the local draft before closing, or use the separate Phase 19 transfer workflow.
This does not save the design to the CMS or modify the source folder.

Use the keyboard-accessible text panel for hidden, overlapping or complex
text, unsupported browsers and empty blocks. The temporary editing span may
change line breaks. Direct editing accepts nonblank text up to 10,000 UTF-16
units per changed block and the existing 250,000-unit total limit.

Ordinary preview remains scriptless. Direct mode mounts a separate opaque
frame with only the scripts sandbox permission. Its CSP requires the panel
nonce for the fixed Sunrice editing helper. Site scripts, handlers and
embedded pages remain excluded. Never grant same-origin access, insert
source markup into the helper, or let a message invoke CMS operations.
A private MessageChannel connects to the frame. Only a user-initiated apply or save
accepts indexed plain text, validated again before escaped preview rendering.
Keystrokes do not rebuild the document or issue requests. If initialization
fails, discard the session and use the panel.

The local-document browser test also covers scaled pointer coordinates,
viewport changes, cancellation, escaped text, inert source content and
network isolation in direct mode.

### Phase 21 · Local image replacement and typography

Put any replacement photos in the trusted folder before opening it.
In **Edit on page**, click an image or use **Image on page** for images
covered by other elements. Choose **Replace with** and edit **Alt text**
(up to 500 characters). **Reset image** restores both original values.
Choices are local PNG, JPEG and WebP files with matching signatures.
This check does not authenticate files. CSS backgrounds, SVG replacement
and fetching images from URLs are outside this workflow.

Click text to set color, size, weight or line height. **Reset style**
removes the override. Check each width before applying. These overrides
apply across widths and may change wrapping. Available fonts and weights
depend on the selected site.

The parent keeps validated overrides for up to 500 text and 500 image
targets. The frame reports selection indices. Updates send only the
affected style or image, omitting image bytes for alt-only edits.
The existing 24 MB expanded asset limit includes repeated replacements.
**Apply to local preview** and **Download local draft** save changes
locally. Version 2 JSON references images by path, so keep the folder
alongside it. Older text drafts still load and reset design overrides.
Use the separate text transfer for an entry or the Phase 23 private draft for canvas work.

Run the local-document test with TEST_LOCAL_DESIGN=1 on the Sigana
fixture to exercise replacement, typography, restore and network isolation.

### Phase 22 · Styling by device and CMS photos

In **Edit on page**, select a text block and choose **Apply style to**.
**All devices** sets defaults. Choose the current device to change only
its color, size, weight or line height. The scope follows the width selector
while in device mode (Desktop 1440, Tablet 768, Mobile 390). Each device
inherits directly from the defaults. **Reset style** clears only the
selected scope. The three presets affect local rendering only.

Select a replaceable image, open **Media Library**, then search by name
or browse folders. By default a photo replaces it across all devices and
copies its alt text for local editing. **Reset image** returns to the
original local photo. No upload or CMS edit occurs. The picker is available
only to local import designers with media viewing permission on a panel
with a library. Browsing uses the authenticated panel picker. Picking
an ID checks access again. Only the parent requests public files from
same-origin /storage/ URLs, without cookies or redirects. Browsing does not send local site content. The sandbox still receives only data images.

Library limits are eight distinct photos per draft, 2 MB per PNG, WebP or
JPEG and 16 megapixels per decoded image. Visible thumbnails have a 200 KB
transfer limit each. Larger or missing thumbnails leave filenames available.
External storage and custom URL schemes are unsupported. Keep the source
folder for **Restore draft**. Version 3 retains device overrides and stores
CMS IDs with content hashes. Restoring library references asks before
contacting the CMS and requires access to the unchanged files. If access
is denied or a photo changed, the previous preview remains intact.
Versions 1 and 2 remain readable.

Run the Sigana browser flow with TEST_LOCAL_DESIGN=1 and TEST_LOCAL_MEDIA=1
on a disposable local panel with cover.png and garden.png in the root library.
The latter uses the alt text “The trial greenhouse by the sea”. The test
checks device isolation, selection, denied access and content changes on
restore, and rejects unexpected network requests.

### Phase 23 · Device images and private CMS drafts

In the isolated pilot, run the package migrations before using CMS saves.
The new table is `sve_canvas_drafts`. No feature flags change. Keep the
Laravel encryption key available when backing up or restoring this table.

1. In **Edit on page**, select a picture. **Apply image to** defaults to
   all devices. For a portrait crop choose the phone width, then **Mobile
   only**. Pick a file from the selected folder or **Media Library**.
   Each override stores a complete image and alt pair. Switching widths
   follows the selected scope. **Reset image** removes the selected
   override. Resetting the shared photo keeps device overrides.
2. **Save to CMS** commits pending inline text and saves a private draft
   while the editor stays open. After a successful save, discarding the
   session returns to the last saved state. **Apply to local preview** and
   **Download local draft** still work offline without writing to the CMS.
3. To resume, open the same layout copy and the same local folder, then
   **Load CMS draft**. Confirm replacement of the preview. The source
   fingerprint covers index.html and the ordered editable targets. Keep
   local styles and photos alongside the HTML. Changing their bytes at
   the same path can change the result. Library photos must still match
   their saved hashes. Local JSON versions 1–3 remain readable.

The CMS keeps one encrypted snapshot per designer, layout scope (including
locale), workspace and source fingerprint. A save sends only changed text,
style overrides, image references, alt text and identifying metadata. Local
references include relative paths. Source files and image bytes stay out
of the save request. The limit is 256 KiB. This does not publish, change a
CMS entry, write Blade or register a public use of a library image. Removing
or replacing a library image can prevent reopening a draft.

A write requires the previous revision. An identical retry returns the
current revision. On conflict, download a local copy before loading the
newer CMS draft. A failed request leaves the current edits available.
CMS reads and writes use the private, throttled layout routes. The server
rechecks designer scope, local import eligibility and library access, batches
the media lookup and checks the content of up to eight bounded public files.
Switching device or typing does not save to the network.

Run the Phase 22 disposable browser flow with TEST_CANVAS_DRAFT=1 to persist
a test draft. The browser checks the save payload, switches widths and
reopens the same folder. This test writes to the lab database.

### Phase 24 · Reopen a private project without a folder

Apply the canvas projects migration alongside Phase 23. The same local
pilot restrictions apply. Under **Import HTML** choose **Open local
website** and **Save to CMS**. If editing on the canvas, return with
**Apply to local preview**. Choose **Store project files**, check the
entire list and select **Store private copy** once. Include only material
you are allowed to store in this CMS. Original HTML (including inline code),
CSS, fonts, SVG and photos may contain private information. Unused files
of supported types are included so replacement options survive. Separate
JavaScript, dotfiles and unrelated types are excluded.

Return to the same layout copy, language and account. Choose **Import
HTML** then **Open a saved website**. The browser rebuilds the isolated
preview from the stored files and loads the latest private edits, including
device overrides. Media Library access and file hashes are rechecked.
**Save to CMS** continues to send only edits. Download a local draft before
switching workspaces. **Remove stored files** removes the private source
copy after confirmation and leaves edits intact. Keep the original folder
as a backup. Using another layout copy keeps projects separate.

One immutable source bundle per designer and layout scope per copy.
The files stay encrypted in the CMS database. There is no extraction,
public file URL or server-side rendering. Retain the encryption key with
secure backups. Reopening requires CMS connectivity. Ordinary draft saves
and public pages do not read the bundle. The supported files must total
at most 4 MB before encoding. For the isolated pilot allow a 5,500,000 byte
request on the canvas endpoint, sufficient private request buffering and
database packets for the encrypted value (allow 16 MiB). Larger folders can
still use Phase 23. No changes to deployment or publication are required.

Add TEST_PROJECT=1 to the Phase 23 browser flow to test explicit storage,
a fresh browser context with only login cookies, image reset, incremental
save and removal of the disposable copy.

### Phase 25 · Manage projects and preview older edits

Apply the canvas history migration before updating the editor. In the
local pilot, choose **Import HTML** then **Open a saved website**. There are
eight numbered spaces per designer, language and layout copy. Existing
Phase 24 projects appear in space 1. Opening a local folder directly
continues to use space 1. For additional projects select a free destination
in the manager before choosing the folder. Save the private draft, then
use **Store project files** and enter the project name.

**Rename** changes the card. **Duplicate** copies the stored source and
latest saved edits into a free space, with independent history. Save any
pending changes first. A duplicate never overwrites earlier edits. If
a removed project still has edits for this source in the destination,
choose a different space. To recover those edits, choose the original
folder in its original space and use **Load CMS draft**.

**History** lists up to ten earlier saves, newest first. Choose an entry
to replace the preview after confirmation. Download unsaved edits first.
Use **Load CMS draft** to return to the latest saved version, or **Save
to CMS** to commit the preview as a new revision. The revision check still
uses the last current draft you opened. Reopen after a conflict. Access
and media checks apply to previous versions too. Earlier versions of
edits are kept separately from immutable source files. Removing stored
files retains the private draft and its history.

Project listing reads only encrypted card metadata and identifiers.
The optional 240 × 135 JPEG comes from an original local raster at the
time of upload. It can show a private image even after the canvas is
edited. It is not a live page screenshot. The dashboard never embeds
stored site markup or fetches library images. Missing covers use an
initial. Draft updates archive the previous encrypted payload in the
same transaction and prune older versions. No publication path changes.

Use the Phase 24 disposable browser flow for the manager, independent
duplicate, history preview, re-save and file removal checks.

### Phase 26 · Publish from the visual editor

There are two ways to prepare a release.

- **Layout canvas**. Save the layout and choose **Request review**. A
  reviewer opens the submitted revision, compares it to the current page
  and selects **Approve this version**.
- **Private website project**. In the local import pilot, choose **Use
  in Sunrice → Prepare for publishing**. Select only the text to publish.
  Check the conversion, choose **Create private copy** and then **Submit
  text layout for review**. The ticket binds the converted text to that
  copy. The reviewer must check the actual proposed layout. The approved
  selection replaces the managed layout slot, so do not select a single
  heading if the page needs more content. Source HTML, scripts, original
  styling, images and private files never become public from this flow.
  For other designs, use the regular typed layout canvas or Git deployment.

A designated publisher can use **Publish** in the canvas toolbar or open
the release panel directly in the visual editor. Compare the proposed
revision with the current page. **Publish now** requires a current
approval for the rendered dependencies and active epoch. Check the page,
locale and version in the confirmation, which names the version as the lists do
(see below); the full ID is under **For developers**. The server checks the release
again at activation. To undo it, choose a previous release or the
original page under **Go back to** and select **Restore this version**.
An older approval cannot be recycled after rollback. Refresh previews
when dependencies change and request approval again as needed.

Existing rollout restrictions still apply. These controls do not enable
activation or import releases. Test the local text path only in an isolated
loopback lab with a disposable database and a Git baseline. Set BASE_URL,
EVIDENCE_DIR and SVE_LAB_PASSWORD and run
`node tests/Browser/project-publish.mjs`. This writes a private layout,
changes the lab release and checks the public result and restoration.

**Storage compatibility.** Private snapshots of at least 2048 bytes use
level-one deflate before authenticated encryption only when it saves over
5 percent. Small changes stay uncompressed. The reader accepts earlier
encrypted JSON and checks the expansion limit after authentication.
All workers reading compressed records need PHP zlib. Update readers
together. Back up the database and encryption key before rollout. Earlier
code cannot read newly compressed records, so keep the compatible reader
when rolling back. No schema changes or bulk rewrites are required.
Identical saves skip re-encryption and history insertion. SQLite uses a
single indexed delete to retain ten earlier saves in the same transaction.

## Phase 27 · Full static page rehearsal

Use this only in the isolated local import lab described above. Leave
`layout.page_release` absent or false elsewhere. Enabling this boolean
also requires the existing import, import release and activation checks.
Changing page mode invalidates outstanding import approval fingerprints.
The site developer controls the page shell, SEO and the placement of the
managed layout. Use a dedicated slot with no duplicate header or footer.

1. Choose **Import a website folder**, or open a CMS project or local website and
   choose **Import the whole page** in **Use in Sunrice**. This transfers the supported content of the entire
   document to a separate layout revision. Saving the private project alone
   never updates visitors.
2. Match each photo, see [Import a website folder](#import-a-website-folder).
   Tablet and phone photos chosen in the private design are matched as photos of
   their own; others are set on the canvas afterwards. Use a single
   meaningful alt description across crops. The inspector can change or
   clear these overrides later. All three roles need media view permission
   for pages with images.
3. Review the conversion warnings and open the editable copy to check
   all breakpoints. Submit the exact revision for separate review. Compare
   the header, content, footer and links, then approve and publish as above.
   Use **Restore this version** to return to the previous release or Git.
   Disabling page mode blocks images and links in imports. Disable import
   releases to fall back to Git for every imported revision.

Only the existing static dialect is supported. Use semantic containers,
standalone headings, paragraphs, lists, figures, raster images and standalone
links; see [Links](#links). Use simple selectors, supported CSS
properties and pixel width media queries. Style rules can be omitted with
warnings. Check computed styles, especially inline styles that can override
edited typography. Inline and linked styles are compiled to scoped rules.
Treat all content as public, including text normally concealed by CSS.
Reviewers must check the destination and every device before approval.

No original HTML document, JavaScript, tracking code, arbitrary stylesheet,
private file, remote resource, form or embedded application is released.
Simplify unsupported markup or use the selected-text transfer. The existing 100 KB conversion
budget, 1,000 parser nodes including text, 500 parts, 20 levels and 256 KiB revision
limit still apply. The browser selects the public image via picture sources.
The server resolves each referenced field once per rendering pass. Missing
media or a changed ID invalidates rendering instead of selecting a new file.

To exercise this flow on a disposable lab with published cover and garden
fields and the Phase 26 test accounts, set FULL_PAGE=1 in the environment
of the project-publish.mjs test. It saves and reopens the private project,
checks the public page before and after approval and cancellation, publishes,
checks selected image paths and heading sizes, then restores Git. Run again
without FULL_PAGE to exercise the original text path.

## Phase 28 · Adapting a complex site

The import adapts the page unless **More options** → **Keep the file's own CSS** is
chosen, which suits supported HTML only. Match the photos and choose
**Check what comes along**. Check the list of omissions before creating a
private copy. Compare that copy against the original on phone and desktop
before submitting for separate approval. The same local release switches,
permissions, validation limits and rollback procedure from Phase 27 apply.

The adapter reconstructs reading order with responsive defaults. It keeps
supported heading typography, joins inline text, and can place a leading
section image behind its headline. Use the section inspector to move that
image into normal flow. Pages with a cover request lazy loading for other
images. The adapter parses CSS in a detached sheet, with limits of 200,000
input characters, 1,024 visited rules and 64 heading rules. Only generated
markup and scoped style input pass through the existing server parser.

Check text normally hidden by CSS, contrast, duplicate navigation, link
destinations and image crops. Scripts, forms, icon artwork, video, custom
fonts and interactive menus do not transfer. Navigation uses ordinary
links or generated targets within this page. A link whose target or address
can't be used keeps its text and look without leading anywhere, and the review
counts it. Deleting or hiding a referenced target after
conversion blocks publication until the link or target is repaired. A
duplicate section does not take ownership of the original target.

Run the Phase 27 project-publish.mjs rehearsal with both ADAPT_PAGE=1 and
FULL_PAGE=1 for the mixed-markup, cover and navigation fixture. Keep strict
mode in the regression set. Avoid using private client material in fixtures.

## Links

Select a link or button on the canvas and choose **Link** in the toolbar, or use the
field in the inspector. On an imported page a line of plain text can become a link there
too, and turn back. The address is stored when you press Enter or leave the field.

| Type this | It becomes |
| --- | --- |
| `/visit`, `/news/field-notes` | a page of this site |
| `https://example.com/page`, `www.example.com` | another site, opened in a new tab |
| `halo@example.com` | an email; a subject and text may follow (`mailto:…?subject=…`) |
| `+62 811 0000 0000` | a phone call |
| `wa.me/628110000000`, `whatsapp://send?phone=…` | a WhatsApp chat, stored as `https://wa.me/…` |

On an imported page a link can also jump to a place on the page, or wait for its address:
visitors then see its text, and the phone menu leaves it out.

The list is closed. `LinkTarget` (`src/Layout/LinkTarget.php`) checks every link on import,
save, approval and publication; `resources/js/layout/links.ts` tidies what is typed, and both
are tested against `tests/fixtures/links.json`. Refused are `http:`, `javascript:`, `data:` and
every other scheme, `//host`, addresses with a user name, password, IP address or a name
without a dot, encoded page paths, and emails with more than one recipient or a hidden
copy. Links to other sites get `target="_blank" rel="noopener noreferrer"`.

`node tests/Browser/canvas-links.mjs` tries the field in Chrome (`BASE_URL` is a disposable
loopback lab).

## Phase 29 · Preserving the first screen

In **Adapt complex website**, the converter recognises an absolute or fixed
top-level header before a main element whose first section opens with an
image and contains the main heading. The header needs a leading brand link
and a navigation group. A preceding skip link must point to the main
element. Other arrangements keep navigation in normal flow.

The converter picks a built-in inset or transparent header. It uses
container-relative cover heights, selected dark bands, solid palette
colours, split layouts and static card grids. The parser accepts bounded
fluid minimum heights up to 90vw with pixel limits, rendered relative to
the layout container. Complex selectors and arbitrary CSS never become
panel styles. Conversion limits include 4,096 selectors, 8,192 inspected
root declarations, six palette variants and 64 heading or height rules.

Below or at 1,060 CSS pixels of layout width the header uses a native
details menu. Its links come from the visible validated header subtree.
The brand remains separate. Check the opened menu in portrait and landscape,
scroll to the last link and test its destination on the public rehearsal.
The editing canvas keeps links inert. Changing an imported source needs a
new conversion. Saved Phase 28 projects keep their existing representation.

Check prominent labels, body spacing, contrast and image crops manually.
System fonts replace custom fonts. Decorative SVG marks, switching languages
with scripts, animated carousels and client-side behaviours are still
omitted. Do not use this path to release a page that requires those features.

### Full-page collections in adapted projects

Reimport a project with **Adapt complex website to static layout** to detect
collection layouts. Existing revisions keep their previous layout. Review the
whole page at desktop and phone widths before submitting. Select a group and
choose **Remove the imported layout of this section** to keep its content in normal flow.
Nested groups have independent layouts.

* Scrollable lists with matching content become product, story, slide or
  process strips. Use horizontal scrolling or focus the strip and use arrow
  keys on the published page. All cards remain in document order. No autoplay,
  carousel library or script from the project is loaded.
* Definition lists can become statistics or project facts. Recognized image
  groups, service sections and footer navigation use responsive presets.
  Mixed or unrecognized structures retain the adapter's default layout.
  These are approximations. Check contrast, crops, long translations and
  keyboard access after changing the order or hiding content.
* Only a fixed layout name travels with each group. The worker and draft
  validator check the element type. Presentation comes from one package
  stylesheet per rendered layout with collections. Source selectors are
  never executed against the editor. Source fonts, vector logos, scripts
  and actions remain outside this mode. Media approval, project limits,
  review, publication and rollback requirements are unchanged.

### Site fonts and SVG logos

**Adapt complex website to static layout** reads the first family on top-level
`body` and `h1` CSS rules. The heading family applies to h1–h3. A name such
as "Mona Sans" becomes `mona-sans`. The converted page carries names only.
The isolated local preview can still display project files that are unavailable
on the site. Check the proposed revision before approval. Select the frame to
remove the font mapping, or the link to remove a vector mark.

Register licensed, reviewed WOFF2 files through the host deployment. For each
face, compute the lowercase SHA-256 digest from the final file, verify the
deployed bytes, and serve the file at `/sve-fonts/<digest>.woff2`. Keep this
directory static, immutable and outside all user upload paths. Serve only the
approved public files with MIME type `font/woff2`. The sandboxed review frame
has an opaque origin and needs anonymous CORS on these public files. Apply
`Access-Control-Allow-Origin: *` only to these public fonts, without credentials.
Do not redirect missing files or relax the panel CSP. Cache immutable files
and retain previous versions for rollback. The digest is a deployment naming
contract. The renderer does not read or verify the binary on each request.

For example, add this list inside the existing site layout configuration
(`sunrice-visual-editor.layout.fonts`). Replace the environment setting with
the verified digest when building the host configuration.

```php
'fonts' => [
    ['family' => 'mona-sans', 'weight' => '200 900', 'sha256' => env('MONA_SANS_SHA256')],
    ['family' => 'krub', 'weight' => '400', 'sha256' => env('KRUB_REGULAR_SHA256')],
],
```

Up to 16 normal faces, with a single weight or a variable range in hundreds
from 100 to 900. Unknown families fall back to system fonts. Public CSS only
declares selected families. Browsers choose the needed faces with swap display.
Changes to a selected mapping change the review dependency digest. Repeat
review when the mapping changes. Never load a stylesheet from an importer-provided URL.

**Optional automatic installation**. For the local importer, review the exact
WOFF2 bytes and their public redistribution license first. Compute the digest
with `sha256sum file.woff2` on that trusted copy. Add `'auto' => true` to
that face in the configuration above. Create an empty real `public/sve-fonts`
directory on the same filesystem as private `storage/app`. Allow the application
to create files there. Use a dedicated directory with no scripts or directory
listing and no other writers. For read-only or distributed hosts keep the
manual deployment above. Removing the flag disables installation for that
face. Retain the file and mapping for existing published pages.

On **Check what comes along** with adaptation enabled, the browser matches configured
missing faces for the extracted families by digest, independent of filename.
Only matched files are sent, once per digest, up to 512 KiB each with a 4 MiB
local scan budget. Check the review messages for missing faces. A fallback
can also mean an unknown alias or a file outside the project. Reload an open
editor to refresh its catalog. The private designer endpoint checks the digest
again and creates the asset by atomic hard link. It never replaces a file.
Approved assets are public immediately, even if the draft is discarded.
The digest pins reviewed bytes, it does not establish trust in arbitrary fonts.
Do not approve hashes from an unreviewed import.

The adapter recognizes a leading inline SVG or local SVG image in header and
footer links with a visible name or usable alternative text. Up to four marks,
each with an integer viewBox, 8–128 px dimensions and up to 24 paths
within a 4 KiB record. Use solid hex, currentColor or none. A simple CSS color
variable can supply a literal hex fallback. Only supported geometry, strokes
and fills survive. The result is decorative and the name remains the link
label. Supported shapes include paths, polygons, polylines, circles, ellipses
and square-corner rectangles. Group transforms (translate, scale, rotate,
matrix) are flattened up to four levels deep. Local object-bounding-box
linear/radial fills support up to six solid stops and percentages within
0–100%. Generated references are scoped per mark. Source IDs, external
references, effects, masks, gradient chains, scripts, embedded HTML,
animation and SVG text are not reproduced. Check the result against the
original and use a text link if the mark needs unsupported features.

### Imported image focus

Use CSS `object-position: 50% 0%` for a centered top crop. The stored token
is `['focus', x, y]`, with two integers between 0 and 100 inclusive. The nine
standard positions use every combination of 0, 50 and 100. Imported images
can retain intermediate percentages. Put overrides in the existing all,
phone, tablet or desktop edit group. Reset by removing that property from
the group. Focus is visible when the image and its box have different aspect
ratios, for example with `object-fit: cover`. This does not reposition the box.

### Static layout adaptation

**Adapt complex website to static layout** can preserve grid ratios on
sections, containers and metric lists. A grid with two to four simple
pixel columns becomes proportional tracks. For example, 600px 300px
becomes 1fr 0.5fr. The importer also recognizes fractional tracks and
equal repeats of one to six columns. Include explicit max-width rules
for smaller screens. A grid without a narrow layout gets a single-column
fallback at 600px. Native scrolling collections keep their track layout.

Use simple class or ID rules. The adapter recognizes a limited set of
child and descendant tags within three ancestors, including an image
directly inside a list item (optionally nth-child 1–9). It extracts integer
image focus percentages, cover/contain fitting, simple radii, a single
RGB shadow without spread (blur up to 32px), and selected vertical spacing.
A section wrapping only slides or metrics delegates spacing to the collection.
Backdrop positioning remains confined to editor presets. No arbitrary
positioning, stacking, selectors or filters are copied.

The pass indexes at most 128 hints and emits up to 64 generated rules,
with at most 12 blocks for an element. Unsupported styles fall back to
the static layout. Check the proposed revision at desktop and mobile widths,
especially mixed units, overlapping elements and complex selector chains.

### Static import compatibility and final limits

Use **Adapt complex website to static layout** to create a reviewable copy.
Its section presets use the width of the canvas. Story panels, service
cards, metrics, project lists and footer columns reflow without a site script.
A banner on a narrow screen crops the image into a top band while its text
can grow below. These shared presets can change spacing on existing adapted
pages after an upgrade. Review them at phone, landscape and desktop widths
before deploying. Check long text, image focus and the first and last item
of each scrolling collection.

* A class or ID can address a list photo through a direct chain such as
  `.projects > ul > li:nth-child(2) > img`. A space after the class or ID
  is also supported, as are ordered lists. The three-ancestor limit and
  the item range 1–9 still apply. A list photo rule can set a height of
  100–699 px with an explicit cover or contain fit in the same rule, or
  reset the height to auto. Fixed and absolute positioning in that rule
  disable height conversion. This is a subset of the cascade.
* A text link may retain a leading decorative SVG with aria-hidden set to
  true, explicit dimensions of 8–32 px and one to four direct paths. The
  adapter considers at most 16 candidate links. Header and footer marks
  take priority within the existing limit of four vectors per page.
  Only validated drawing data survives. An omitted icon leaves the text
  link usable. Check icon-only links manually.
* Overlap is limited to built-in covers and card layouts. Free positioning,
  arbitrary stacking, filters, backdrop blur, masks, pseudo-elements,
  unrestricted selectors and external icon libraries are excluded.
  No user selector is executed to find matches. Source scripts, modal actions
  and custom carousel controls are not reproduced. Use a CMS component for
  interactions and verify its behavior separately. No remote assets are
  fetched by this adaptation pass.

The two sample sites cover different layouts, not all possible CSS.
Measure full-page appearance and inspect section crops as well. Pixel
averages can hide a missing control or overstate a small vertical shift.
