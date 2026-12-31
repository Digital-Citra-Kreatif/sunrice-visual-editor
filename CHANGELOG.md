# Changelog

Versions follow [semantic versioning](https://semver.org). Before 1.0, a
minor version may change behaviour; what changes is said here.

## 0.1.3 (2026-12-31)

- The sidebar now shows **Template code** with a file icon. The full developer label stays on the editor page.
- Publishing, restoring, closing unsaved code and saving with errors now ask inside the panel. The layout editor uses panel dialogs and dropdowns, with larger buttons in both editors.
- Requires Sunrice Admin 0.8.32 or newer for dialog close actions and unsaved changes.

## 0.1.2 (2026-12-31)

- **The layout canvas speaks Indonesian**, for people who use the panel in Indonesian: the canvas and its dialogs, the review and publishing screen, the menu, the command palette, the names of the permissions and what the server answers. What is saved, published and written into templates is the same in both languages.
- **The template editor is called "Template code (for developers)"** in the menu, in the ⋮ menu of an entry, in the command palette and in the names of its permissions. The layout canvas is the one called "Visual editor". The permissions themselves have not changed.
- **No code words on the layout canvas.** Layers, styles and messages are named by what they do. What only a developer can use is under **For developers**.
- **The template code editor speaks Indonesian too**: its panels, the list of fields, what is wrong in the code and why a change was refused. What AI agents read stays English, and so do the names of code. A template comes out the same in both languages.
- On the canvas the smallest screen is called **Mobile**.
- In the template code editor the button to pick something on the page is called **Choose** (it was **Select**).

## 0.1.1 (2026-12-30)

After updating, publish the assets again: `php artisan sunrice:assets`. There is nothing to migrate.

- **The layout canvas and the review screen follow the panel's colours.** In dark mode the bars, panels and dialogs are dark. The page keeps the look visitors see, and what is saved and published does not depend on it. Buttons and what is selected use the brand colour from **Settings → Branding**.
- The frame, the handles and the drop line on the canvas show on light and on dark websites, and text being typed keeps the page's own colours.
- The smallest text in both editors is 12 px, and floating parts have the panel's shadow.

## 0.1.0 (2026-12-26)

The first release: a visual editor for the pages of a site built with Sunrice CMS, as a plugin of the Sunrice panel. It needs PHP 8.4 and Sunrice 0.8 (0.8.1 or newer). How to install it: [Installation](docs/installation.md).

### What it does

- **Templates.** Open a page of the site, see which Blade files draw it, and click through them. Change a template as code beside the page, or move, duplicate and delete its layers in a tree. The code completes the CMS's fields, and the **Fields** tab lists them with Blade to copy.
- **Your files stay yours.** The editor changes the Blade file itself, and only the bytes a change names. It refuses a change that would stop a template from compiling, and one made to a file that has changed since it was opened. The previous version of every file it writes is kept.
- **Custom CSS and JS.** One stylesheet and one script for the whole site, written in the editor. The page can be seen at computer, tablet and phone width, side by side too.
- **Page layouts.** A canvas where a designer builds a page from sections: texts, pictures from the media library, links, and styles for each device. Another person approves the page before it can be published, and earlier versions can be restored. A site can have several pages, languages, designers and reviewers. A developer sets this up first: the pages and people in the settings, and a place for the layout in the template. See [Safe layout publishing](docs/safe-layout-publishing.md).
- **Importing a finished HTML design** as a draft of a page layout, on a developer's own computer. The review shows the file and the new page beside each other and lists what did not come along.
- **Moving a published page** from a staging copy to the live site in a signed file. It arrives as a draft, and is reviewed and published again there.
- **Permissions** for looking, editing, writing code, building, and for designing, reviewing and publishing layouts. Someone who may edit but not write code can't make a template run PHP it did not run before. See [Permissions](docs/permissions.md).
- **Two tools for AI agents**, to read a template as a tree and to change it, with the same permissions as in the editor. See [AI agents](docs/agents.md).

### Off until you turn it on

- **The editor itself** is on only where `APP_ENV` is `local`. Elsewhere it needs `SUNRICE_VISUAL_EDITOR=true`. Templates can't be changed on a live site, whatever is set.
- **Publishing layouts** is off by default: `SUNRICE_VISUAL_EDITOR_LAYOUT_ACTIVATION`.
- **Publishing layouts on a live site** needs a second switch as well, also off by default: `SUNRICE_VISUAL_EDITOR_LAYOUT_PRODUCTION`. `php artisan visual-editor:preflight` checks the site first and says what to do about each problem.
- **Importing HTML** is off by default and works only on a local copy, opened from the same computer, on Linux with PHP at `/usr/bin/php8.4`. It can't be turned on for a staging or live site.
- **Showing imported pages that were moved to a live site** is off by default: `SUNRICE_VISUAL_EDITOR_LAYOUT_RECEIVE`.

### Installing and updating

**Run `php artisan migrate` in the same step as `composer require` or `composer update`.** In between, the editor's layout screens can give an error 500. The public site keeps working. Then publish the assets again and sync the permissions, as [Installation](docs/installation.md#updating) says.

### Know this before you use it

- **An import is good for a first draft that a person tidies up, not for a finished page.** Compare every imported page with its file on a computer and on a phone, and open its phone menu, also when the review names no large difference. Forms, popups and what a script writes don't come along. See [what the import does not do well](docs/safe-layout-publishing.md#what-the-import-does-not-do-well).
- **A page imported in the newest format can show links without an address in its phone menu**, once it is drawn again after its content has changed. Open the phone menu after such a change.
- **Not tested on a real client server.** The one-day trial on a client's staging site that was planned before this release has not been done. Try it on a staging copy first.
- **Not tested on a real iPhone or in Safari, nor with a screen reader.** The tests run in Chrome.
- The line between editing and writing code has had no independent security review.
- More in [Limits](docs/limits.md).

### If you used `dev-main` before this release

Change the requirement to `^0.1`, then follow [Updating](docs/installation.md#updating). Someone with only a layout permission can no longer read templates: add `visual-editor.open` to roles that need both. What changed on the way here is in the [changelog from before the release](https://github.com/Digital-Citra-Kreatif/sunrice-visual-editor/blob/077bebc24034b2acf184b0880338fae1b43e640f/CHANGELOG.md).
