# Changelog

Versions follow [semantic versioning](https://semver.org). Before 1.0, a
minor version may change behaviour; what changes is said here.

## Unreleased

- **A page has frames of one edition only.** A page put together by hand from imports of two editions would be
  published without the rules of one, so its parts could cover what is around them. Saving, importing, sending
  for review and publishing such a page is refused now, with what to do. No screen makes one, and pages that are
  published stay as they are. A frame
  wider than the window is cut off there and no longer makes the page scroll sideways.
- **Importing a page with a hidden drawing beside a visible one keeps its look.** It lost all colours and columns before.
- **Imported pages keep more of their file.** Words that stand straight in a box keep their size and colour, a sentence
  with a bold opening or a link stays one text, and a section made as a form keeps its heading and texts. Soft round
  washes, photos that fade out, waves along a section and overlapping parts of a first screen are drawn, and the ends of
  a header stay at the ends. Words that only show under the pointer and lie over others stay behind, and are listed.
- **The phone menu of an imported page stands beside the logo** and covers no other button there. After a link to a
  place on the same page, one press opens it again.
- **Image height says why it can't be set** on a photo that fills its place.
- **The review of an import says more of what differs.** Texts in another colour, size or weight, titles that something
  covers, content that a script writes, and a stylesheet of another site, such as Bootstrap, are named with their
  section. A page that misses its stylesheet or its content is never called close to its file.
- **An imported page keeps its phone menu when its links go to other files,** such as `about.html`. They stand in the menu
  as words until they get an address, and are listed. If no menu can be made, the review names the links.
- **The review of an import finds more that scripts write:** parts found by a class or an attribute, numbers that count up
  and what is added beside a section. It says what was measured, never that a page is approved, and always asks to compare
  both pages on a computer and a phone.
- **A finished Tailwind stylesheet can be imported,** of version 3 and 4.
- **Someone who stands out of a photo frame** stays before the photo and behind the words on it.
- **A draft that can't be made says the real reason,** such as the limit of 100 drafts of one page.
- **An imported page is refused less often, and the message says where.** Web fonts and stylesheets that are imported
  from another site are left out with a note. Other faults are named with file and line, and what to do. Large drawings
  that stay behind are listed with their section and size.
- **Approved pages from staging.** `visual-editor:export-layout` writes a published page to a signed file and
  `visual-editor:receive-layout` stores it on another site as a draft that waits for review there. It works
  for imported pages too, with importing itself off. A file that is older than the live page is announced,
  and publishing it asks first. Needs `php artisan migrate` (two nullable columns). See
  [Take published work to another site](docs/safe-layout-publishing.md#take-published-work-to-another-site).
- **A warning before full-size photos go live.** While the media library is still making the smaller copies of
  an imported page's photos, whoever approves or publishes the page is told how many are missing. Nobody is stopped.
- **Going back works when a picture was deleted since.** The page comes back without it, and the question names
  the picture. The questions before publishing and restoring call the page by its title.
- **The status command names pages whose look an update could change**, because no valid copy of them is stored.
- Requires the Sunrice CMS 0.8.1 or newer. The editor uses classes that 0.8.0 doesn't have.
- **Compare and the review previews use the site's own fonts.** The browser kept them out of the preview, so text
  was a little narrower or wider there than on the page. They also keep the page's style attributes, which left
  small logos and menus 8 px too narrow.
- **The warning that a newer page is live can't be switched off by a request.** A draft counts as started from
  the live page only when that page was saved in it. Otherwise its reviewer and publisher are still warned.
- **One preview when nothing is proposed**, and a designer without a draft can start a layout of this site's own beside
  a page that came from another copy of the site.
- **Updating: run `php artisan migrate` in the same step as `composer update`.** In between, the editor's layout
  screens give an error 500. The public site keeps working. `visual-editor:preflight` now finds every missing column.
- **Publishing layouts on a live site**, as an explicit choice for each site:
  `SUNRICE_VISUAL_EDITOR_LAYOUT_PRODUCTION=true`, off by default. `php artisan visual-editor:preflight`
  checks the setup and says what to do about each problem. `php artisan visual-editor:status` tells a
  monitor what visitors get. Editing templates and importing HTML stay off there. See
  [Publish on a live site](docs/safe-layout-publishing.md#publish-on-a-live-site).
- **Layouts work with the CMS's page cache on.** Publishing and restoring show at once on kept pages, and
  switching publishing off works on them too. A publish that was interrupted before the cache heard
  of it is caught up when a publisher opens the screen. Needs `php artisan migrate` (one nullable
  column). When publishing isn't possible, publishers now read why.
- **Publishing layouts works on MySQL, MariaDB and PostgreSQL**, not only on SQLite. When several people
  publish, restore or save at the same moment, one wins and the others are told to reload. This is
  tried with real processes on MySQL 8.4, MariaDB 10.11, PostgreSQL 17 and SQLite.
- **Layouts for more than one page.** `layout.pages` adds pages and languages, each with its own drafts,
  approvals, releases and, where you say so, people. The layout screen gets a list of your pages,
  with what waits for your review or for publishing. A site with one page changes nothing.
- **Several people can review a page.** `layout.reviewers` takes a list beside `reviewer`. Any of them
  can approve, except for their own work, and a reviewer added later sees the open requests.
- **Imported websites look like the original.** The import looks at how the file is drawn on a computer, a tablet
  and a phone, and takes over its colours, text sizes, buttons, columns and spacing. Parts that lie on top of each
  other stay there, inside their own section, and no photo gets larger than it was. Tabs and slides become a strip
  to scroll, questions fold open, and the header keeps a menu on phones, all without a script. An imported page
  may use 1024 CSS selectors instead of 256. Pages imported earlier stay as they are.
- **The import says when a page does not look like its original.** The review shows your file and the new
  page beside each other on a computer, a tablet and a phone, and names the sections that differ most.
  It also says how many words stay behind in popups.
- **Autosaves no longer pile up.** Every pause in typing stored the whole page again, for good. A draft
  now keeps its 30 latest autosaves, and always what is live, published before, approved or sent for
  review. `php artisan visual-editor:clean-up` clears what older versions left behind, and with
  `--copies=90` private copies nobody touched for 90 days. One person can keep 100 drafts of a page.
  Needs `php artisan migrate` (one index).
- **Layout permissions no longer show template source.** Someone with only a layout permission could
  read every template, stylesheet and script. They now need `visual-editor.open` for that, as
  everyone else: **add it to roles that used both**. And the command palette no longer finds a
  page that is hidden from visitors, unless you may view its collection in the CMS.
- **Large layouts save on MySQL and MariaDB.** Drafts over 64 KB were refused there with a message to
  try again, which never helped. The columns now hold every layout the editor accepts
  (`php artisan migrate`), and a page that is too large says so.
- **Nobody undoes published work unasked.** A designer without a draft starts from the live page
  instead of the original one. A draft started before the live page was published says so, to
  its designer, the reviewer and the publisher, and publishing it needs an explicit confirmation.
  Needs `php artisan migrate` (one nullable column).
- **A published layout stays published.** A package update, a replaced or removed picture, or a
  text that became empty no longer drops the page back to the original one without a word.
  A release now stores its markup, styles and content (new nullable columns, run
  `php artisan migrate`); visitors get those, or the layout with the new content, and only
  what is gone is left out. Earlier versions can be restored after an update. When visitors
  don't see what was published, the layout screen says so with the reason, and so does the log.
- **Security:** someone with `visual-editor.edit` but not `visual-editor.code` could still
  bring a script into a template. Closed, through the editor and the MCP tools alike:
  - a `javascript:` address after a Blade echo or comment, or written with an unfinished
    entity (`&#106avascript:`), and a link that starts with a plain text field;
  - a title or other plain text printed as HTML (`{!! !!}`), by either operation that can do it;
  - a new address on `<base>`, and removing the attribute that keeps a `<script>` data or an
    `<iframe>` in its sandbox.

  Links to pages, files, link fields and menu items work as before, and so does rich text.
  See `docs/permissions.md`.
- **A reviewer can ask for changes.** With a note, which the designer sees on the canvas until the
  next request. An approval of that version is taken back; a published version can't be sent back.
  Needs `php artisan migrate` (three nullable columns).
- **Versions have names.** A designer can name a version when sending it for review. Every list,
  question and history entry shows the same name, time and person, and going back to an earlier page
  no longer starts on the original one.
- **One way in.** *Visual editor* in the panel's menu opens the canvas for those who work on a
  page's layout. Those of them who may open the template editor find it as *Template code*. For
  everyone else nothing changes.
- **Layout canvas: easier to work on.** The toolbar says and lets you choose whether a change is for
  one device or for all screens. A fixed line height follows the text size. In a small window or at
  200% zoom the canvas gets the room. Work that could not be saved offline is saved when the
  connection is back, and signed out, the message says so and what to do. Nobody can approve or
  publish a version before its preview has been drawn. Someone without access gets a page, not JSON.
- **Layout canvas: photos on imported pages in the right size.** They carry their dimensions and
  the media library's smaller copies, and those further down load when they come near: a phone
  gets about a third of the bytes. Words on a photo keep a colour that can be read there, and a
  “skip to content” link shows itself only to the keyboard. For pages imported from now on.
- **Layout canvas: a page keeps the look it was imported with.** Each import records the edition of
  the section styles it was made with. Pages imported before this are printed as they were, to
  the byte. A page of a newer edition than the package knows says so instead of looking different.
- **Layout canvas: the canvas shows the page as visitors get it.** Link colours, the height of
  headers and footers, the phone menu and where lines break were different on the canvas for
  imported pages. Nothing changes on published pages.
- **Layout canvas: import a website in three steps.** **Import a website folder** reads the
  folder, matches its photos with those of the site by what they show, and lists before
  anything is made what did not come along, where it was and what to do. Photos that are
  new to the site can be uploaded there, all at once. The import keeps buttons, card
  photos, tabs and text beside links that it used to drop, takes `@handles` and `<` in
  text, and up to 500 parts.
- **Layout canvas: real links.** An import keeps email, phone, WhatsApp and `https://` links,
  and **Link** in the toolbar adds or changes them on the canvas. Type an address, an email
  or a phone number; the editor stores its safe form, says what a visitor's press will do,
  and refuses every other scheme in the browser and on the server. Other sites open in a new
  tab without learning where the visitor came from.
- **Layout canvas: styles and images beside the layer.** Selecting a layer shows a toolbar
  next to it, for the device on the canvas: text size, weight, color, fill, alignment,
  spacing with drag handles, and corners; for images Replace, Alt text and Crop with a
  focus point. What is set for the device is outlined and can be reset. It works by
  keyboard (Alt+F10) and never covers the layer. Built-in sections offer their fixed choices.
- **Layout canvas: images from the media library.** Choose any picture of the library, or
  upload one, without leaving the canvas, with the panel's own dialog and permissions. A layout
  stores the media record, never an address, and it is checked again on every save, preview,
  approval, publication and rollback. A picture trashed later leaves the live page without it
  rather than taking the page down. The library lists the published layout under *Used by*.
- **Layout canvas, easier to use without knowing HTML:**
  - Removing a layer says so and offers **Undo**; the next layer is selected. Ctrl/Cmd+Z
    works right after it (the keyboard was left on nothing), and Delete removes the
    selected layer.
  - A new section goes under the selected one, no longer always at the bottom.
  - A dot on Desktop, Tablet or Phone when the selected layer has settings of its own there.
  - Layers and settings are named in words (Heading 1, Menu, *Follows the page*,
    *Same · Normal*); file names and IDs are under **For developers**.
  - The publishing screen names versions by when they were saved, says why one can't be
    published yet, and asks before **Restore this version** changes the live page.
  - **← Admin** leads back to the panel, and an entry's ⋮ menu has **Edit page layout**
    for the designers of that page.
  - **Fixed:** the text of **Add card** was white on white.
- Requires Sunrice 0.8 (`^0.8 || dev-main`): `^0.5` only allowed 0.5.x, so the editor couldn't be installed beside Sunrice 0.6 or later.
- **Fixed:** the **Undo** offered when a saved change breaks the page (or leaves something
  unpaired, or the page doesn't come back) could do nothing. It appears as the page comes
  back, which is also when the open template is read again, and an undo asked for during
  that read was dropped without a word: the page stayed broken. The button now waits,
  greyed, until the read is done (a fraction of a second).
- **Fields** tab laid out again: one heading for each place values come from (This
  template, Site-wide…) where every card repeated it; a global's or a menu's CMS links
  in its own card, not between it and the one above; the CMS links together in one
  compact **Edit in the CMS** block; one short line of help where there were two
  paragraphs; the search kept in view while the list scrolls; no empty gap under it;
  the field's type as a small tag; and **Copied** on the button that was pressed.
- Saving code that leaves something unpaired (an `@if` without `@endif`, a tag without
  its other half) still saves it as typed, and now says on which line and why, with an
  Undo: before, the page simply showed the Blade as text.
- The Layers tab says what its rows do (drag; Alt+↑/↓, Ctrl+D, Delete), which
  nothing on the screen said. With the page holding the keyboard (the code side
  folded), Ctrl+D and Alt+↑/↓ now duplicate and move the element selected there, as
  Delete already did, where Ctrl+D did nothing (or bookmarked the page).
- Typing an HTML comment (`<!-- … -->`) in the code no longer opens the whole list of
  fields: its `-->` was taken for PHP's `->`, and the list that came with the fields
  was shown as if Ctrl+Space had been pressed.
- **Licence:** MIT, as Sunrice (`LICENSE`).
- **Security:** someone with `visual-editor.edit` but not `visual-editor.code` could
  run script in visitors' browsers: an attribute value sent as Blade was written
  unescaped, and inside an element made a `<textarea>` (allowed without code),
  `title="</textarea><img onerror=…>"` ended the textarea. Without code, a Blade
  attribute value may now hold only `{{ }}` echoes and text with no `<`, `>`, `@` or
  `{!!`; through the editor and the MCP tools alike.
- **Requires** Sunrice 0.5 (`sunrice/admin` and `sunrice/cms` `^0.5 || dev-main`,
  was `^0.2 || dev-main`). Sunrice is tagged on Packagist now (0.5.0), and `^0.2`
  matched none of 0.3, 0.4 or 0.5: on a site running a tagged Sunrice, installing
  the editor failed or took Sunrice back to 0.2.0. Tested against 0.5.0.

- Keep automatically injected Custom JS out of authorized editor previews; public pages still load it.
- Clarify CSS edit permissions and add optional save-time CSS/JS syntax check commands.

- Make code editor scroll areas reachable by keyboard, with a visible focus indicator.
- Reduce Fields reference payloads and gzip their transfer when supported, preserving all recipes and source links.

### Review 4 follow-up

- F-097: list only templates the editor can open; names it can't address (`café-card`, `_hidden`) are left out instead of answering 404.
- F-098: search the Templates tab by path, name or role (case-insensitive, NFC), with an empty state, Clear and Esc.
- F-099: list the templates again when the tab is shown, the window is come back to, and after a save, copy or build (at most every 2 s).
- F-100: find templates in the command palette ("Open template … in the visual editor"); `?template=` opens one, found only among those listed, and says "Template not found" otherwise.
- F-095: check CSS by default with a built-in checker (balanced brackets, strings, comments), and JS with `node --check -` where Node.js is found; `false` turns a check off. The code editor marks problems as they are typed and asks before saving them.
- F-101: show a checker's own words only (no stack frames or Node version, at most 20 lines / 1000 bytes), laid out as printed, with the line it names and **Go to line N**.
- F-102: a checker that is missing, not executable or exits 126/127 answers `reason: checker` with the administrator message; details are logged.
- F-103: "Not saved." in the error box meets 4.5:1 in light and dark themes.
- F-104: Clear in the Templates empty state puts the keyboard back in the search field; its live region holds the words alone.
- F-105: the command palette's visual editor searches answer someone who may not open the editor with no results (200) instead of 403, so the palette logs no errors; the rest of the API still refuses them.
- Custom CSS and JS tabs are coloured by CodeMirror's CSS and JavaScript, fetched with the first of those tabs; in JS, lines the parser cannot read are marked (as warnings: the server's check decides). Gutter marks use `@codemirror/lint`.

### CMS Fields tab

- Browse and search scoped CMS variables, types and Blade recipes in a dedicated
  Fields tab, with copy actions and context caches loaded on demand.
- Open native CMS value and definition editors from permission-filtered source
  links, preserving locales and refreshing the catalog/preview on return.
- Support read-only package template catalogs and keep source/version conflicts.


### Reported findings follow-up

- F-083: link root homepage translations to the visual editor, preserving queries.
- F-082: require code for arbitrary inserts and executable markup; retain offered
  fragments, structural edits and exact undo/redo, and document CSP integration.
- F-086: use grouped pressed panel switches and full-contrast nested layer labels.
- F-084/F-089: document Git-based no-API installs and use path repositories in CI.
- F-085: show configured CSS/JS disk paths instead of a hard-coded theme folder.
- F-087: clear refused-save notices when reverting or loading saved code.
- F-090: defer the first completion catalog request until typing a field expression or pressing Ctrl+Space.

### Save and preview safety

- Typing that continues during a template, CSS or JS save stays unsaved when that request completes, including typing back to the original text.
- Template drafts retain their original source version across tab switches. External edits show a conflict instead of silently becoming the draft's save version.
- Preview manifests and selections identify the exact source version rendered. Stale byte offsets cannot select or change nodes in a newer tree; the preview refreshes first.
- Menu and other native-array presence conditions now render correctly, as Collection conditions do.
- A successful site build invalidates the CMS's cached pages, so visitor HTML can pick up new asset URLs.
- Vite's CSS checks drain the response before deciding whether a class exists, avoiding false failures from a closed pipe.

### Edit with Visual Editor, on entry pages again

- **Edit with Visual Editor** is back in the ⋮ menu of an entry's page in
  the admin: it opens the editor on the entry's page of the site, in the
  language being edited. It is there for people who may open the editor
  (`visual-editor.open`, or `edit` or `code`), while the entry has a live
  page (not a draft, an entry dated to come, one in the trash, or one of a
  collection without pages). The plugin adds it in its `boot()` with the
  CMS's `Cms::entryLinksUsing()`.
- The command palette's **Edit {page} in the visual editor** stays: it
  works from every page of the admin, not only an entry's.
- **Requires** Sunrice 0.2.0 or later (`sunrice/admin` and `sunrice/cms`
  `^0.2 || dev-main`), which has `Cms::entryLinksUsing()`.

### A tighter screen, for developers

- **The left side is two tabs**, **Templates** and **Layers**, in place of
  the two stacked: the layers get the whole height. Picking a template, in
  the list or on the page, shows its Layers.
- **No Fields tab.** What it listed is in the code's completions: as
  before while a value is typed (`$values['`, `$entry->`, `{{ `), and now
  on **Ctrl+Space** everything the template can read at the cursor, each
  in every way it can be written (an image as an `<img>` or a link to the
  file, a list as a loop or with commas), the usual first. A field only
  some of the collections sharing the template have says so.
- **Edit content ↗** in the top bar, beside View page, in place of the
  Content tab: the entry's page in the admin, in a tab of its own.
- The right side is **Template**, **Custom CSS** and **Custom JS**.
- Panels no longer fold to their titles (the sides still fold to the
  edges); the layout kept in the browser forgets what was folded.

### For the new Sunrice: the panel and the CMS (0.2)

The package now works with Sunrice 0.2
([Digital-Citra-Kreatif/sunrice](https://github.com/Digital-Citra-Kreatif/sunrice)),
where the admin is a panel (`sunrice/admin`) and the CMS (`sunrice/cms`)
is a plugin of it. It no longer works with the older `sunrice/cms`
(littleboy130491/sunrice-cms). To upgrade a site, see
[Installation](docs/installation.md).

- **A panel plugin.** `VisualEditorPlugin` is added to the app's panel
  provider after the CMS's (`php artisan sunrice:install --plugins` does
  it). It registers the permissions (`code` and `build` marked
  privileged), the sidebar entry (under Structure), the routes, the
  editor's page bundle and its AI tools; the service provider keeps the
  config, the published files and what is added to the site's pages.
- **Requires** PHP 8.4, `sunrice/admin` and `sunrice/cms` 0.2.
- **Where things are**: templates in `resources/views/cms/` (view names
  `cms.*`), the theme in `public/cms/` (`site.css`, `custom.css`,
  `custom.js`, `editor.css`), backups in
  `storage/app/sunrice-cms/template-backups/`, the editor at
  `/admin/visual-editor`. New setting `paths.theme_url`.
- **The CMS's templates**: page templates `collections/show`,
  `collections/{collection}/show`, `collections/index`, `taxonomies/show`,
  `taxonomies/index` and `search`, each with its role; the CMS's own page
  views (`entry`, `listing`, `term`, `taxonomy-index`, `search`) are the
  ones **Copy to site** copies, to those names.
- **Fields** are written the CMS's way: `$values['handle'] ?? ''` on a
  page, `$entry->values()['handle']` on an entry, `$block->handle` in a
  block, `cms_global('set')['field']`, `cms_menu('handle')`, `cms_page()`,
  images with `altIn()`, the block loop with
  `@includeFirst(['cms.blocks.'.$b->type, 'cms.partials.block'], …)`. The
  Insert list has the CMS's components (`<x-sunrice-cms::entries>`,
  `terms`, `search`, `form`, `seo`, `code`, `language-switcher`).
- **Content** opens the entry's page in the admin in a tab of its own (the
  panel can't be shown in a frame), and the page is drawn again on coming
  back.
- **Edit with Visual Editor** on entry pages is replaced by the panel's
  command palette: **Edit {page} in the visual editor**, on every page of
  the admin (a plugin's script runs only on its own pages).
- **Custom JS** is pushed onto `@stack('head')` (deferred), as the CMS's
  layout has no `scripts` stack; `custom_js.stack` defaults to `head`.
  The editor's scripts on the site carry the site's CSP nonce.
- **AI tools** are the panel's: `visual_editor_get_template_tree` and
  `visual_editor_edit_template`. Changing a template also needs the CMS's
  `sunrice-cms.ai.templates` on.
- Saves are in the panel's activity log, and drop the pages the CMS keeps
  for visitors.
- The editor's script uses the panel's React and Inertia
  (`window.Sunrice.modules`, runtime 3).
- Removed: `RegisteredPermissions` (the panel syncs a plugin's
  permissions), the admin launch script, the old Sunrice's
  `sunrice.mcp.templates` switch.
- The workbench's users sign in with `Sunrice-Demo-2026!`: the panel
  asks for a stronger password than `password`.

### A simpler screen

- **Three parts**: the tree on the left (templates on the page, and the
  open template's layers), the page in the middle, the code on the right.
  A click on a row selects it, outlines it and scrolls the page to it,
  and puts the code's cursor there; a click on the page does the same the
  other way. Saving the code (Ctrl+S) draws the page again.
- **Tabs on the right**: Template (the code), **Fields** (what the template
  can read at the cursor; a click writes it there), **Content** (Sunrice's
  own page for the entry the page shows, beside it; a save there draws the
  page again), **Custom CSS** and **Custom JS**.
- **Custom CSS**: `public/sunrice-theme/custom.css`, written in the editor
  and linked from every page of the site through the layout's
  `@stack('head')`, with no template changed for it. New settings
  `custom_css.file`, `custom_css.inject` and `custom_css.stack`. The link
  is added whether or not the editor is on.
- **Custom JS**: `public/sunrice-theme/custom.js`, loaded (deferred) on
  every page through the layout's `@stack('scripts')`. Writing it takes
  `visual-editor.code`. Settings `custom_js.file`, `custom_js.inject` and
  `custom_js.stack`.
- **Devices**: Fit, Desktop, Tablet, Mobile (the `widths` setting) or all
  of them side by side, from the top bar.
- **Sides fold to a strip** at the edge, named, and open again from it.
- **Edit with Visual Editor** on every entry's page in the admin, for
  people who may open the editor.
- Sunrice's own views say why they are read-only: a fallback offers Copy
  to site, a view Sunrice never looks for in the site says it can't be
  changed here.

### Taken off the screen

- The Settings, Insert, Style and CSS panels, Visual and Code modes, and
  sides flown out over the page. The API behind them, and the tools for
  AI agents, are unchanged.

### Fixed

- A change made from the tree, an undo, or a tab closed with unsaved text
  could leave the code editor's own undo able to take the file's new text
  back, leaving the code saying what the file no longer did, and later
  clicks on the page putting the cursor at the end of the file.

## 0.1.0 — not tagged yet

The first version: everything in the plan's seven phases. It is tagged once
it has been installed on a real project (see the end of
[EXECUTION_PLAN.md](EXECUTION_PLAN.md)).

### What it does

- **A screen in the Sunrice admin** that shows a page of the site in a
  frame and lists the Blade files that draw it. Pointing at the page
  outlines what each template drew; a click opens the template.
- **Templates as code**: the source of a template in a code editor, under
  the page or, in Code mode, beside it, with templates as tabs that keep
  unsaved text, a click on the page putting the cursor on that element, and
  the fields at the cursor listed beside it and offered as they are typed.
  Saved only when it compiles and only onto the version that was opened.
- **Templates as a tree**: layers, and settings for what is selected (tag,
  id, classes, attributes, text, echoes, conditions, loops, includes).
  Insert elements, Blade structures, Sunrice's components, the site's
  partials and pasted HTML. Move, duplicate, wrap, unwrap and delete, by
  dragging, by button or by key. Undo and redo.
- **Room for the page**: every panel and every titled group in one folds to
  its title; the two sides and the code hide from the top bar, and a
  hidden side flies out over the page when it is needed; the editor
  opens the way it was left.
- **Fields from lists**: what a template can read at each place (the entry
  with its collection's fields, a block's fields, loop items, what a
  partial is passed, global sets, menus), each written as the Blade that
  suits its type and is safe on an empty value. Conditions and loops built
  from choices; `<x-sunrice::entries>` set up from lists.
- **Styles**: the rules of the theme's CSS files for a class, changed in
  place, as rows of declarations or as controls. The page at several
  widths side by side, and a style written under the `@media` condition
  for the width being edited.
- **Sites that build their CSS** (Tailwind through Vite): a class added in
  the editor shows at once while `npm run dev` runs. Without a dev server,
  an opt-in preview shows it in the editor before a build, and a **Build**
  button runs the site's own build command, when one is set, and shows
  what it printed.
- **Permissions**: `visual-editor.open`, `visual-editor.edit`,
  `visual-editor.code`. Someone who may edit and not edit code can't make a
  template run PHP it did not run before. Apart from those,
  `visual-editor.build` for running the build command.
- **Tools for AI agents**: `get_template_tree` and `edit_template`, on
  Sunrice's MCP server (Sunrice from 11 October 2026 or later).
- **Copy to site** for Sunrice's own views, which are otherwise read-only.

### How it keeps files safe

- A template or stylesheet is the only copy. A change touches the bytes it
  names and no others; a file that can't be read back exactly is not
  edited as a tree.
- Nothing is written unless the result opens, compiles, and is for the
  version of the file that was read.
- The previous version of every file written is kept in
  `storage/app/sunrice/template-backups/`, and every save is in the
  activity log.
- Off unless `APP_ENV` is `local` or `SUNRICE_VISUAL_EDITOR=true`.

### Known limits

In [docs/limits.md](docs/limits.md). The ones to know first:

- Not installed on a real client project yet.
- Built against Sunrice's `main` branch; reads two things from Sunrice's
  internals until Sunrice has a public API for them.
- Plain CSS files only. A site that builds its CSS gets class editing.
- The line between `edit` and `code` has had no independent security
  review.
