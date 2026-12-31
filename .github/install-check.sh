#!/usr/bin/env bash
# Does what docs/installation.md says on a new Laravel application, then
# checks the result with .github/install/InstalledTest.php, run inside it.
#
#   .github/install-check.sh [directory for the site]
#
# The package is required from this checkout, at the commit checked out, in
# through the path repository documented for monorepos and CI. INSTALL_SKIP_CREATE=1 takes a site that has Laravel and Sunrice
# already, to try the rest again.
set -euo pipefail

package=$(pwd)
site=${1:-${RUNNER_TEMP:-/tmp}/sunrice-site}
step() { printf '\n=== %s\n' "$1"; }

step "What Composer will be given: the built script, and none of the tests"
shipped=$(git archive --format=tar HEAD | tar -t)
for needed in composer.json src/VisualEditorServiceProvider.php config/sunrice-visual-editor.php routes/admin.php dist/visual-editor.js dist/visual-editor.css dist/bridge.js dist/code-editor.js docs/installation.md database/migrations/2026_12_20_000001_create_visual_editor_layout_drafts.php database/migrations/2026_12_20_000002_create_visual_editor_layout_releases.php resources/views/layout/hero.blade.php; do
    echo "$shipped" | grep -qx "$needed" || { echo "Not in the archive: $needed"; exit 1; }
done
for chunk in code-chunk- code-languages-; do
    echo "$shipped" | grep -qE "^dist/${chunk}[A-Z0-9]+\.js$" || { echo "Not in the archive: dist/${chunk}*.js"; exit 1; }
done
for kept_out in tests/ workbench/ spike/ node_modules/ resources/js/; do
    ! echo "$shipped" | grep -q "^$kept_out" || { echo "In the archive, and should not be: $kept_out"; exit 1; }
done
echo "$(echo "$shipped" | grep -vc '/$') files"

if [ -z "${INSTALL_SKIP_CREATE:-}" ]; then
    step "A new Laravel application, and the Sunrice panel and CMS as their installation page says"
    "$package/.github/new-site.sh" "$site"
fi
cd "$site"

step "docs/installation.md: Install"
repository=$(php -r 'echo json_encode(["type" => "path", "url" => $argv[1], "options" => ["symlink" => false, "versions" => ["sunrice/visual-editor" => "0.1.0"]]], JSON_THROW_ON_ERROR);' "$package")
composer config repositories.sunrice-visual-editor "$repository"
COMPOSER_AUTH='{}' composer require 'sunrice/visual-editor:^0.1' --no-interaction --no-ansi
php artisan migrate --force --no-ansi
# DialogClose and the guard for unsaved dialog fields require Admin 0.8.32.
php -r 'require "vendor/autoload.php"; $v = Composer\InstalledVersions::getVersion("sunrice/admin"); exit($v === "dev-main" || version_compare($v, "0.8.32", ">=") ? 0 : 1);'
php artisan sunrice:install --plugins --no-user --no-interaction --no-ansi
grep -q 'VisualEditorPlugin::make()' app/Providers/AdminPanelProvider.php
php artisan vendor:publish --tag=sunrice-visual-editor-assets --force --no-ansi
php artisan sunrice:sync-permissions --no-ansi
# A second time: a sync with the package's permissions there already changes nothing.
php artisan sunrice:sync-permissions --no-ansi

step "docs/installation.md: Updating"
COMPOSER_AUTH='{}' composer update sunrice/visual-editor --no-interaction --no-ansi
php artisan migrate --force --no-ansi
php artisan vendor:publish --tag=sunrice-visual-editor-assets --force --no-ansi
php artisan sunrice:sync-permissions --no-ansi

step "docs/installation.md: Where it is on"
routes() { php artisan route:list --json | { grep -o '"uri":"[^"]*visual-editor' || true; } | wc -l; }
on=$(APP_ENV=local routes)
elsewhere=$(APP_ENV=production routes)
asked=$(APP_ENV=production SUNRICE_VISUAL_EDITOR=true routes)
refused=$(APP_ENV=local SUNRICE_VISUAL_EDITOR=false routes)
echo "routes: local $on, production $elsewhere, production and asked for $asked, local and turned off $refused"
[ "$on" -gt 0 ] && [ "$elsewhere" -eq 0 ] && [ "$asked" -eq "$on" ] && [ "$refused" -eq 0 ]

step "docs/installation.md: publishing layouts on a live site, off until asked for"
publishes() { php artisan tinker --execute='echo "layouts:".json_encode(config("sunrice-visual-editor.layout_production"));' | grep -o 'layouts:[a-z]*'; }
[ "$(APP_ENV=production publishes)" = layouts:false ]
[ "$(APP_ENV=production SUNRICE_VISUAL_EDITOR_LAYOUT_PRODUCTION=true publishes)" = layouts:true ]
# The preflight stops a deployment on a site that is not set up.
if APP_ENV=production SUNRICE_VISUAL_EDITOR=true php artisan visual-editor:preflight --no-ansi; then
    echo "The preflight passed a site that is not set up."
    exit 1
fi

step "The site as installed"
mkdir -p tests/Feature
cp "$package/.github/install/InstalledTest.php" tests/Feature/InstalledTest.php
# As a test run (Laravel checks no CSRF token then), with the editor asked for, on the site's own database.
SUNRICE_VISUAL_EDITOR=true DB_CONNECTION=sqlite DB_DATABASE="$site/database/database.sqlite" vendor/bin/phpunit --no-coverage --colors=never tests/Feature/InstalledTest.php | tee "$site/storage/logs/installed-test.log"
tests=$(grep -E '^OK \(' "$site/storage/logs/installed-test.log")

step "docs/installation.md: Removing"
sed -i '/VisualEditorPlugin/d' app/Providers/AdminPanelProvider.php
sed -i 's/->plugin(CmsPlugin::make())$/->plugin(CmsPlugin::make());/' app/Providers/AdminPanelProvider.php
composer remove sunrice/visual-editor --no-interaction --no-ansi
rm -rf public/vendor/sunrice-visual-editor tests/Feature/InstalledTest.php
[ "$(routes)" -eq 0 ]
php artisan sunrice:sync-permissions --no-ansi
echo "Removed, and the site still answers its commands."

# Said where it can be read without the job's log: on the run's page.
summary="Laravel $(php artisan --version --no-ansi | grep -o '[0-9][0-9.]*' | head -n 1), PHP $(php -r 'echo PHP_VERSION;'). Routes: local $on, production $elsewhere, production and asked for $asked, local and turned off $refused. The site as installed: $tests. Removed cleanly."
echo "$summary"
[ -z "${GITHUB_ACTIONS:-}" ] || echo "::notice title=Installed on a new site::$summary"
