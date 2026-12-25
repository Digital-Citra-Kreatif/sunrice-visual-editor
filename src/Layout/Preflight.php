<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Contracts\Auth\Access\Authorizable;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Sunrice\Admin\Panel;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Support\SunriceBridge;
use Throwable;

/**
 * Whether a site is set up to publish layouts safely. Each check gives what
 * is wrong, in words that say what to do; an empty list is a pass.
 */
final readonly class Preflight
{
    /** The request attribute that keeps the page cache out of a request of the preflight's own. */
    public const PROBE = 'visual-editor.preflight';

    /** Every column that a migration added, and one of each table: a migration that is written down as done can be undone by hand. */
    private const COLUMNS = [
        'sve_layout_heads' => ['revision'], 'sve_layout_reviews' => ['requested_at', 'name', 'note', 'returned_at'], 'sve_layout_approvals' => ['fingerprint'],
        'sve_layout_audit' => ['action'], 'sve_layout_releases' => ['html', 'html_digest', 'content'],
        'sve_layout_revisions' => ['release', 'origin', 'origin_published_at'], 'sve_layout_active' => ['announced'],
    ];

    /** What a page's settings have to have (see Scope::make()). */
    private const COMPLETE = 'It needs site, host, path, locale, template, a number for translation, and a reviewer, and lists for `fields` and `initial` if it has them.';

    public function __construct(private Kernel $kernel) {}

    /** What stands for a request to the site: its host picks the pages. */
    public static function request(string $path = '/'): Request
    {
        $host = config('sunrice-visual-editor.layout.host');
        $scheme = parse_url((string) config('app.url'), PHP_URL_SCHEME) ?: 'https';

        return Request::create($scheme.'://'.(is_string($host) && $host !== '' ? $host : 'localhost').$path);
    }

    /** @return array<string, list<string>> by what was checked */
    public function run(): array
    {
        $scopes = Scope::all(self::request());
        $checks = ['Application' => self::application(), 'Pages' => $this->pages($scopes)];
        $database = $checks['Database'] = $this->database();
        $checks['People'] = $this->people($scopes);
        $checks['Limits and page cache'] = $this->caches($scopes);
        // The pages are asked for only on a site that can answer them.
        $checks['Template slot'] = $database === [] && $checks['Application'] === [] ? $this->slots($scopes) : ['Not checked: solve the problems above first.'];

        return $checks;
    }

    /**
     * What is asked again at every publish on a production site: these cost nothing.
     *
     * @return list<string>
     */
    public static function application(): array
    {
        $url = parse_url((string) config('app.url'));
        $host = config('sunrice-visual-editor.layout.host');
        $alone = SunriceBridge::layoutCacheAlone();

        return array_values(array_filter([
            Access::enabled() ? null : 'The visual editor is off: set SUNRICE_VISUAL_EDITOR=true.',
            Scope::writable() ? null : 'Changes are switched off: set SUNRICE_VISUAL_EDITOR_READ_ONLY=false.',
            is_array(config('sunrice-visual-editor.layout')) ? null : 'No page is set up: fill in `layout` in config/sunrice-visual-editor.php.',
            config('app.debug') ? 'Debug mode shows visitors the inside of the site: set APP_DEBUG=false.' : null,
            ($url['scheme'] ?? null) === 'https' ? null : 'Layouts are published on https sites only: APP_URL has to start with https://.',
            is_string($host) && ($url['host'] ?? null) === $host && config('sunrice-visual-editor.layout.verified_host') === $host ? null
                : '`layout.host`, `layout.verified_host` and the host in APP_URL have to be the same.',
            Releases::rendererVersion() === null ? '`layout.renderer_version` is missing: give the design a version name.' : null,
            SunriceBridge::layoutStylesBlocked() ? 'The content policy blocks the layout’s styles: turn on `site.csp.nonce` in config/sunrice-cms.php.' : null,
            // Another process would never hear that something was published.
            $alone !== null && ! app()->environment('testing') ? 'The site’s cache store “'.$alone.'” is kept by each process on its own. Use one they share.' : null,
        ]));
    }

    /** @return array<int, string> what is wrong with the settings of each page, by its place in them */
    public static function settings(): array
    {
        $problems = $translations = $paths = [];
        $host = self::request()->getHost();
        foreach (Scope::configured() as $index => $values) {
            $name = self::name($index, $values);
            $scope = Scope::make($values, $host);
            if ($scope === null) {
                $problems[$index] = $name.' is not complete. '.self::COMPLETE;

                continue;
            }
            if (isset($paths[$scope->path])) {
                $problems[$index] = $name.' has the same address as another page.';
            }
            if (isset($translations[$scope->translation])) {
                $problems[$index] ??= $name.' names the same translation as another page.';
            }
            $paths[$scope->path] = $translations[$scope->translation] = true;
        }

        return $problems;
    }

    /** @param array<mixed> $values a page's settings, right or wrong */
    private static function name(int $index, array $values): string
    {
        return 'Page '.($index + 1).(is_string($values['path'] ?? null) ? ' ('.$values['path'].')' : '');
    }

    /**
     * @param  list<Scope>  $scopes
     * @return list<string>
     */
    private function pages(array $scopes): array
    {
        $problems = array_values(self::settings());
        foreach ($scopes as $scope) {
            $problem = self::attempt(static fn (): ?string => SunriceBridge::visitorLayoutFields($scope) !== null ? null
                : $scope->path.' is not published in the CMS at this address, in this language and with the template '.$scope->template.'.', $scope->path);
            if ($problem !== null) {
                $problems[] = $problem;
            }
        }

        return $problems;
    }

    /**
     * @param  list<Scope>  $scopes
     * @return list<string>
     */
    private function people(array $scopes): array
    {
        $users = [];
        $find = static function (string $id) use (&$users): ?Authenticatable {
            return $users[$id] ??= Auth::createUserProvider(config('auth.guards.'.Access::guard().'.provider'))?->retrieveById($id);
        };
        $problems = [];
        // As on saving, approving and publishing one (SunriceBridge::mayUseLayoutMedia()).
        $pictures = config('sunrice-visual-editor.layout.inline') === true;
        foreach ($scopes as $scope) {
            try {
                $able = [];
                foreach (['designer' => $scope->designers, 'reviewer' => $scope->reviewers, 'publisher' => $scope->publishers] as $part => $ids) {
                    $able[$part] = [];
                    foreach ($ids as $id) {
                        $user = $find($id);
                        if ($user === null) {
                            $problems[] = $scope->path.': the '.$part.' with ID '.$id.' does not exist.';
                        } elseif (! $user instanceof Authorizable || ! $user->can(Panel::ACCESS)) {
                            $problems[] = $scope->path.': the '.$part.' with ID '.$id.' may not open the admin.';
                        } elseif (! $scope->{$part}($user) || SunriceBridge::layoutFields($scope, $user) === null) {
                            $problems[] = $scope->path.': the '.$part.' with ID '.$id.' is missing the layout permission for it, or may not view this entry in the CMS.';
                        } elseif ($pictures && ! SunriceBridge::mayPickMedia($user)) {
                            $problems[] = $scope->path.': the '.$part.' with ID '.$id.' may not view the media library (sunrice.media.view), which layouts with pictures need.';
                        } else {
                            $able[$part][] = $id;
                        }
                    }
                    if ($able[$part] === []) {
                        $problems[] = $scope->path.' has no '.$part.' who can do that.';
                    }
                }
                foreach ($able['designer'] as $id) {
                    if ($able['reviewer'] !== [] && array_diff($able['reviewer'], [$id]) === []) {
                        $problems[] = $scope->path.': nobody can review the work of the designer with ID '.$id.', who is the only reviewer.';
                    }
                }
            } catch (Throwable $failure) {
                $problems[] = $scope->path.': the people could not be checked ('.$failure::class.').';
            }
        }

        return $problems;
    }

    /** The table Laravel keeps the migrations in that ran. */
    private static function migrations(): string
    {
        $table = config('database.migrations');

        return is_array($table) ? $table['table'] ?? 'migrations' : $table ?? 'migrations';
    }

    /** @return list<string> */
    private function database(): array
    {
        if (! in_array(DB::connection()->getDriverName(), Releases::DATABASES, true)) {
            return ['The database '.DB::connection()->getDriverName().' is not supported. Use '.implode(', ', Releases::DATABASES).'.'];
        }
        try {
            // By name: a column can also be there in an earlier, smaller type.
            $names = array_map(static fn (string $file): string => basename($file, '.php'), glob(__DIR__.'/../../database/migrations/*.php') ?: []);
            if (array_diff($names, DB::table(self::migrations())->pluck('migration')->all()) !== []) {
                return ['A migration is missing: run php artisan migrate.'];
            }
            foreach (self::COLUMNS as $table => $columns) {
                if (! Schema::hasColumns($table, $columns)) {
                    return ['A migration is missing: run php artisan migrate.'];
                }
            }
            // A publish is all or nothing only where a transaction can be undone (not on MyISAM tables).
            $scope = 'preflight-'.Str::random(20);
            foreach (['sve_layout_active' => [], 'sve_layout_audit' => ['actor' => '', 'action' => 'preflight', 'elapsed_ms' => 0, 'occurred_at' => now()]] as $table => $row) {
                DB::beginTransaction();
                try {
                    DB::table($table)->insert(['scope' => $scope] + $row);
                } finally {
                    DB::rollBack();
                }
                if (DB::table($table)->where('scope', $scope)->exists()) {
                    DB::table($table)->where('scope', $scope)->delete();

                    return ['The table '.$table.' cannot undo a change that failed halfway. On MySQL and MariaDB, change it to InnoDB.'];
                }
            }
        } catch (Throwable $failure) {
            return ['The database could not be written to ('.$failure::class.', '.$failure->getCode().').'];
        }

        return [];
    }

    /**
     * @param  list<Scope>  $scopes
     * @return list<string>
     */
    private function caches(array $scopes): array
    {
        return array_values(array_filter([
            Releases::supportsRateLimiter() ? null : 'The cache store for rate limits forgets its counts. Use Redis, a file or a database, and on SQLite set `transaction_mode` to IMMEDIATE.',
            SunriceBridge::layoutCacheForeign() ? 'The page cache has a profile or hasher of its own, which would go on showing the old layout. Extend the visual editor’s PageCacheProfile and the CMS’s PageCacheHasher.' : null,
        ]));
    }

    /**
     * @param  list<Scope>  $scopes
     * @return list<string>
     */
    private function slots(array $scopes): array
    {
        return array_values(array_filter(array_map($this->slot(...), $scopes)));
    }

    /** Why visitors of a page can't get its layout, found by asking for it as one; null when they can. */
    public function slot(Scope $scope): ?string
    {
        // Nobody comes back for the session of this visitor.
        $session = config('session.driver');
        config(['session.driver' => 'array']);
        try {
            return self::attempt(function () use ($scope): ?string {
                $request = self::request($scope->path);
                $request->attributes->set(self::PROBE, true);
                $page = $this->kernel->handle($request);

                return match (true) {
                    $page->getStatusCode() === 503 && app()->isDownForMaintenance() => 'The site is in maintenance mode, so '.$scope->path.' could not be asked for. Run php artisan up, then check again.',
                    $page->getStatusCode() !== 200 => $scope->path.' answers visitors with '.$page->getStatusCode().'.',
                    $request->attributes->get(ActiveLayout::ASKED) === false => $scope->path.' is shown with another template or entry than its settings name, so it never gets the layout. Does the site choose templates with resolveTemplateUsing()?',
                    // Whether it prints one shows once something is published.
                    // A site may also keep what the slot printed, and not ask for it every time.
                    ($request->attributes->get(ActiveLayout::ASKED) !== true || $request->attributes->get(ActiveLayout::GIVEN) === true)
                        && ! str_contains((string) $page->getContent(), 'sve-layout') => $scope->path.' does not print the layout: add the slot to '.$scope->template.', as docs/safe-layout-publishing.md shows. If the site keeps this page in a cache of its own, clear that first.',
                    SunriceBridge::layoutStylesRefused($page) => 'The Content-Security-Policy sent with '.$scope->path.' blocks the layout’s styles. Let the CMS send it, with `site.csp.nonce` on in config/sunrice-cms.php, or allow inline styles in it.',
                    default => null,
                };
            }, $scope->path);
        } finally {
            config(['session.driver' => $session]);
        }
    }

    /** @param \Closure(): ?string $check */
    private static function attempt(\Closure $check, string $path): ?string
    {
        try {
            return $check();
        } catch (Throwable $failure) {
            return $path.' could not be checked ('.$failure::class.'). See the application log.';
        }
    }
}
