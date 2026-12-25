# Publishing layouts in production: design

Every part described here is built, and off until a site turns it on. A site that changes nothing
keeps working as it does. How to set it up and use it is in
[Safe layout publishing](safe-layout-publishing.md#publish-on-a-live-site). This page says why it
works the way it does.

Before, publishing worked on a local or staging site only, with SQLite, one page in one
language, one reviewer, and the CMS's page cache off.

## Rules that stay

1. Visitors always get an answer: the published layout, or the page as the developer built it.
   No switch, check or failed publish takes down a layout that is live.
2. Nobody approves their own work. The approver is never the author, on any site.
3. An approval counts for one version, one state of the live page and one state of the content,
   for 24 hours.
4. No template file is written. A release is a row in the database.
5. Checks that protect visitors stop new publishing. They do not stop showing what is live.

## Many pages and languages

`layout` keeps describing one page. A new list, `layout.pages`, adds more. A page takes
everything it leaves out from `layout`, so most entries are three lines:

```php
'layout' => [
    // … site, host, path, locale, translation, template, designers, reviewer, publishers, fields
    'pages' => [
        ['path' => '/id', 'locale' => 'id', 'translation' => 2],
        ['path' => '/about', 'translation' => 7, 'designers' => ['5']],
    ],
],
```

- One language of one entry is one page, with its own drafts, approvals, releases and history.
  Its people can differ from the other pages'.
- The identity of a page (`Scope::key()`) does not change, so stored drafts and releases of the
  first page stay valid.
- **Layout drafts** gets a page list with only the pages the person works on. Requests name the
  page. A page the person has no part in answers 404, as an unknown one does.
- Two entries with the same address, or an entry with a mistake in it, are reported by the
  preflight. A broken entry does not take the other pages down.
- `initial` and `kit_pages` belong to the first page and are not inherited.

## Several reviewers and publishers

`layout.reviewers` is a list beside `reviewer`, which stays valid. A review request goes to
every reviewer except the author, and the first to approve decides. Losing the permission, or
the place in the list, ends an approval that has not been published. Publishers are a list
already. The publisher may be the author, because someone else has approved exactly that version.

## MySQL, MariaDB and PostgreSQL

Publishing takes a lock by changing the page's row only if its `epoch` is still the one the
publisher saw, and does the rest in the same transaction. That holds on all four databases.
What was missing is proof: the `databases` job runs the whole path on MySQL 8.4, MariaDB 10.11
and PostgreSQL 17, with two processes that publish at the same moment. One wins and the other
is told to reload.

**Use MySQL, MariaDB or PostgreSQL for a client's site.** SQLite is for a local copy, staging or a
site one person works on: it lets one write at a time, so saving in the CMS can fail with "database is
locked" while someone publishes. Nothing is half-written then, and saving again works. If a site has
to run on SQLite, set `'transaction_mode' => 'IMMEDIATE'` on its connection in `config/database.php`.

## The CMS's page cache

The cache is keyed by the CMS's content version. Publishing and restoring raise that version
(`SiteCache::changed()`, public API) after the transaction commits, so the next visit renders
the new layout. Replacing a picture or a text in the CMS already does this.

- While publishing is switched off, layout pages are neither served from the cache nor kept, so
  the emergency switch works at once.
- The reply keeps `Cache-Control: no-store` for proxies and CDNs, which this package cannot
  clear.
- A site with its own cache profile that does not extend the CMS's fails the preflight.

## A publish that is interrupted

Release, pointer and audit line are one transaction: after a crash either all or none is there.
The one step after it is the cache. The page's row therefore remembers which epoch the cache was
told about. If that step fails, the publisher reads that visitors may see the earlier page for a
while. It is done again when the publishing screen opens and by the monitoring command.

## Production is an explicit opt-in

Both have to be true on a site whose environment is not local, testing or staging:

- `SUNRICE_VISUAL_EDITOR_LAYOUT_ACTIVATION=true`, as on staging.
- `SUNRICE_VISUAL_EDITOR_LAYOUT_PRODUCTION=true`, new and off by default.

`php artisan visual-editor:preflight` checks the site and refuses with the reason and what to do.
It ends with an error code, so a deployment can stop on it. The checks that cost nothing also run
on every publish, so a setting that changed later stops new publishing with the same words.

| Checked | Refused when |
| --- | --- |
| Pages | an entry is missing, not published, on another address or template, or listed twice |
| People | a page has no designer, reviewer or publisher with the permission, or no reviewer besides an only designer |
| Database | a migration is missing, or a test write inside a transaction does not roll back |
| Rate limiter | it is kept per process, or on SQLite without `IMMEDIATE` transactions |
| Page cache | another cache profile answers, or its store is kept per process |
| Content policy | inline styles are blocked without a nonce |
| Application | debug mode is on, `APP_URL` is not https, or its host is not `verified_host` |
| Slot | the page's template does not print the layout |

## Imported projects

Importing HTML stays off in production, also with the opt-in. The importer starts a
separate process, writes fonts and reads files that nobody has reviewed. That belongs on a local
copy.

Approved work arrives from staging as a file instead:

1. On staging, `visual-editor:export-layout` writes the live release of a page to a file: its
   sections, the pictures they use and a signature made with a key both sites have.
2. In production, `visual-editor:receive-layout` checks the signature, the page and every section
   with the same rules as a draft that is saved in the browser. It adds missing pictures to the
   media library, stores the layout as a draft of one of the page's designers and sends it for review.
3. A reviewer and a publisher in production approve and publish it there, because the content
   around it differs from staging. Receiving never publishes anything.

Imported pages show in production only with `SUNRICE_VISUAL_EDITOR_LAYOUT_RECEIVE=true`. They are read
only there: a save from the browser that holds imported elements is refused, whatever is set.

## Backup and rollback

- Everything is in the database tables `sve_*` and the media library. The normal database backup
  covers it. Keep `APP_KEY` with it: with another key, stored markup is drawn again from its
  sections.
- Going back is choosing an earlier version or the original page under **Go back to**. It needs
  no approval, since the version was published before, and it is one transaction.
- When nobody can sign in, `SUNRICE_VISUAL_EDITOR_LAYOUT_ACTIVATION=false` brings back the page as
  the developer built it.
- `SUNRICE_VISUAL_EDITOR_READ_ONLY=true` stops every change and leaves what is live.

## Monitoring

`php artisan visual-editor:status` lists each page with what visitors get (`shown`, `partial`,
`outdated`, `original`), why, and when it was published. It ends with an error code when a published layout
is not shown as published. `--json` is for a monitor. Run it every five minutes: a publish that was
interrupted at the last moment shows once it runs. The log has the same reasons already.

## Upgrades

Migrations only add. Run them before the new code serves requests: the earlier code works with
the added columns. A new package version changes nothing about what is live, and approvals given
under the earlier look have to be given again. Run the preflight after each deployment.

## How a site turns it on

1. Publish and restore a page on staging, on the same database and cache as production.
2. Deploy with the migrations, the page's slot in the template and the permissions.
3. Set the pages and people in the config, with both switches off. Run the preflight.
4. Take a backup and try restoring it. Turn on both switches and run the preflight again.
5. Publish one page, look at it signed out, restore the original page, and publish again.
6. Run `visual-editor:status` every five minutes, from the scheduler or a monitor.

## Steps

| Step | Pull request |
| --- | --- |
| Several reviewers | safety8 |
| Pages and languages | safety9 |
| MySQL, MariaDB and PostgreSQL | safety10 |
| Page cache and interrupted publish | safety11 |
| Preflight, status and the production switch | safety12 |
| Approved projects from staging | safety13 |

The production switch comes after everything it depends on.

## Decided by the owner

On 25 December 2026, as built:

- **An author may publish their own version** after someone else approved it. A second person has seen
  it by then.
- **An approval is valid for 24 hours.**
- **Going back to an earlier published version needs no approval.** It is what people need in a hurry,
  and that version was approved before.
