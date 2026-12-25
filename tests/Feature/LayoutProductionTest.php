<?php

declare(strict_types=1);

use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Sunrice\Admin\Panel;
use Sunrice\Cms\Actions\Entries\UnpublishEntry;
use Sunrice\Cms\Content;
use Sunrice\VisualEditor\Layout\ActiveLayout;
use Sunrice\VisualEditor\Layout\FragmentImport;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Support\SourceWrites;
use Sunrice\VisualEditor\Tests\Support\WithEveryField;
use Sunrice\VisualEditor\Tests\Support\WithPageCache;
use Sunrice\VisualEditor\Tests\Support\WithPublishedLayout;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;

/*
 * Publishing on a live site: only when it is switched on there and set up
 * for it, and what is wrong is said by the preflight and at the publish.
 */

pest()->group('databases');

uses(WithPageCache::class, WithStarterSite::class, WithEveryField::class, WithPublishedLayout::class);

beforeEach(function () {
    config(['app.url' => 'https://localhost', 'app.debug' => false]);
    $this->setUpPublishedLayout();
    // Of this test alone: what is kept names entries by IDs another test had too.
    $this->cache = sys_get_temp_dir().'/sve-cache-'.Str::random(8);
    $this->live = function (): void {
        // Only an app in testing goes without its token, and this one is not any more.
        $this->withoutMiddleware(PreventRequestForgery::class);
        app()->detectEnvironment(fn (): string => 'production');
        config(['sunrice-visual-editor.layout_production' => true, 'cache.limiter' => 'file', 'cache.stores.shared' => ['driver' => 'file', 'path' => $this->cache], 'sunrice-cms.cache.store' => 'shared']);
    };
    $this->preflight = function (): array {
        $code = Artisan::call('visual-editor:preflight');

        return [$code, Artisan::output()];
    };
});

afterEach(function () {
    File::deleteDirectory($this->cache);
    // Taking the tables down again would ask for a yes on a live site.
    app()->detectEnvironment(fn (): string => 'testing');
});

it('publishes on a live site only when that is switched on there', function () {
    ($this->live)();
    config(['sunrice-visual-editor.layout_production' => false]);
    $id = ($this->draft)($this->designer, null, [$this->liveSection(['title' => 'Kebun'])])->assertOk()->json('revision.id');
    ($this->approve)($id);
    ($this->activate)($id)->assertConflict()->assertSee('not switched on for this live site');
    expect(($this->props)($this->publisher)['release'])->toMatchArray(['available' => false, 'refusal' => 'Publishing from here is not switched on for this live site.'])
        ->and(($this->props)($this->designer)['release']['refusal'])->toBeNull();

    config(['sunrice-visual-editor.layout_production' => true]);
    ($this->activate)($id)->assertOk();
    ($this->page)()->assertSee('Kebun');
    // Anything but `true`, as a string from the environment, is not on.
    config(['sunrice-visual-editor.layout_production' => 'true']);
    ($this->page)()->assertSee('Original page');
});

it('refuses the next publish when the setup changed, and keeps what is live', function (array $change, string $says) {
    ($this->live)();
    ($this->publish)($this->liveSection(['title' => 'Kebun']));
    $id = ($this->draft)($this->designer, $this->head, [$this->liveSection(['title' => 'Next'])])->assertOk()->json('revision.id');
    ($this->approve)($id);
    config($change);
    ($this->activate)($id)->assertConflict()->assertSee($says, false);
    ($this->page)()->assertSee('Kebun');
})->with([
    'debug mode' => [['app.debug' => true], 'APP_DEBUG=false'],
    'plain http' => [['app.url' => 'http://localhost'], 'APP_URL has to start with https'],
    'another host' => [['app.url' => 'https://www.example.com'], 'have to be the same'],
    'no design version' => [['sunrice-visual-editor.layout.renderer_version' => null], 'design is missing'],
    'forgetful limiter' => [['cache.limiter' => 'array'], 'how often people try'],
    'a cache nobody shares' => [['sunrice-cms.cache.store' => 'array'], 'kept by each process on its own'],
]);

it('leaves importing and source edits off on a live site', function () {
    ($this->live)();
    config(['sunrice-visual-editor.source_writes' => true, 'sunrice-visual-editor.layout.import' => true, 'sunrice-visual-editor.layout.library' => true]);
    expect(FragmentImport::enabled(request()))->toBeFalse()->and(SourceWrites::allowed())->toBeFalse();
});

it('passes a site that is ready, with the switches off or on', function () {
    ($this->live)();
    config(['sunrice-visual-editor.layout_production' => false, 'sunrice-visual-editor.layout_activation' => false]);
    [$code, $output] = ($this->preflight)();
    expect($output)->toContain('Ready')->toContain('SUNRICE_VISUAL_EDITOR_LAYOUT_ACTIVATION=true and SUNRICE_VISUAL_EDITOR_LAYOUT_PRODUCTION=true')->not->toContain('REFUSED')->and($code)->toBe(0);
    config(['sunrice-visual-editor.layout_production' => true, 'sunrice-visual-editor.layout_activation' => true]);
    [$code, $output] = ($this->preflight)();
    expect($code)->toBe(0)->and($output)->toContain('Layouts can be published')->toContain('run visual-editor:status after the first publish')
        ->and(DB::table('sve_layout_active')->count() + DB::table('sve_layout_audit')->count())->toBe(0);
});

it('refuses a site that is not, and says what to do', function (Closure $break, string $says) {
    ($this->live)();
    $break->call($this);
    [$code, $output] = ($this->preflight)();
    expect($code)->toBe(1)->and(preg_replace('/\s+/', ' ', $output))->toContain('REFUSED')->toContain($says);
})->with([
    'editor off' => [fn () => config(['sunrice-visual-editor.enabled' => false]), 'SUNRICE_VISUAL_EDITOR=true'],
    'nothing set up' => [fn () => config(['sunrice-visual-editor.layout' => null]), 'No page is set up'],
    'entry not published' => [fn () => app(UnpublishEntry::class)->handle($this->translation->refresh()), '/things/everything is not published'],
    'a page with a mistake' => [fn () => config(['sunrice-visual-editor.layout.pages' => [['path' => 'about', 'translation' => 1]]]), 'Page 2 (about) is not complete'],
    'a page twice' => [fn () => config(['sunrice-visual-editor.layout.pages' => [['locale' => 'en']]]), 'Page 2 (/things/everything) has the same address'],
    'someone left' => [fn () => config(['sunrice-visual-editor.layout.publishers' => ['99999']]), 'the publisher with ID 99999 does not exist'],
    'no permission' => [fn () => $this->publisher->revokePermissionTo(Access::PUBLISH), 'has no publisher who can do that'],
    'only their own reviewer' => [function (): void {
        $this->designer->givePermissionTo(Access::REVIEW);
        config(['sunrice-visual-editor.layout.reviewer' => (string) $this->designer->id]);
    }, 'who is the only reviewer'],
    'no slot in the template' => [fn () => file_put_contents($this->templates.'/collections/show.blade.php', '<body>Only this</body>'), 'does not print the layout'],
    'another template' => [function (): void {
        copy($this->templates.'/collections/show.blade.php', $this->templates.'/collections/other.blade.php');
        Content::resolveTemplateUsing(fn (): string => 'cms.collections.other');
    }, 'is shown with another template'],
    'a page without its brackets' => [fn () => config(['sunrice-visual-editor.layout.pages' => ['path' => '/about', 'translation' => 7]]), 'Page 2 is not complete'],
    'pages that are no list' => [fn () => config(['sunrice-visual-editor.layout.pages' => '/about']), 'Page 2 is not complete'],
    'a template that fails' => [fn () => file_put_contents($this->templates.'/collections/show.blade.php', '{{ throw new RuntimeException("x") }}'), 'answers visitors with 500'],
    'someone kept out of the admin' => [fn () => $this->publisher->revokePermissionTo(Panel::ACCESS), 'may not open the admin'],
    'someone who may not see pictures' => [function (): void {
        config(['sunrice-visual-editor.layout.inline' => true]);
        $this->reviewer->revokePermissionTo('sunrice.media.view');
    }, 'may not view the media library'],
    'changes switched off' => [fn () => config(['sunrice-visual-editor.read_only' => true]), 'READ_ONLY=false'],
    'a cache nobody shares' => [fn () => config(['sunrice-cms.cache.store' => 'array']), 'kept by each process on its own'],
]);

it('refuses a database where any migration of the package did not run', function (string $file) {
    DB::table('migrations')->where('migration', $file)->delete();
    [$code, $output] = ($this->preflight)();
    expect($code)->toBe(1)->and($output)->toContain('php artisan migrate');
})->with(fn (): array => array_map(fn (string $file): string => basename($file, '.php'), glob(__DIR__.'/../../database/migrations/*.php')));

it('refuses a database that lacks a migration', function () {
    ($this->live)();
    // Every column a migration added to a table of layouts, whichever of them somebody took out by hand.
    $added = [];
    foreach (glob(__DIR__.'/../../database/migrations/*.php') as $file) {
        preg_match_all("/Schema::table\\('(sve_layout_\\w+)'.*?\n        }\\);/s", file_get_contents($file), $changes, PREG_SET_ORDER);
        foreach ($changes as [$change, $table]) {
            preg_match_all("/^(?!.*->change\\(\\)).*\\\$table->\\w+\\('(\\w+)'.*;/m", str_replace('$table->dropColumn', '', $change), $columns);
            $added = [...$added, ...array_map(fn (string $column): array => [$table, $column], $columns[1])];
        }
    }
    expect($added)->toContain(['sve_layout_revisions', 'origin_published_at'], ['sve_layout_releases', 'content'], ['sve_layout_reviews', 'returned_at'], ['sve_layout_active', 'announced']);
    $answers = [];
    foreach ($added as $gone) {
        Schema::shouldReceive('hasColumns')->andReturnUsing(fn (string $table, array $columns): bool => $table !== $gone[0] || ! in_array($gone[1], $columns, true));
        $answers[implode('.', $gone)] = str_contains(($this->preflight)()[1], 'A migration is missing: run php artisan migrate.');
        // The real one again, to take the tables down with.
        app()->forgetInstance('db.schema');
        Schema::clearResolvedInstance('db.schema');
    }
    expect(array_keys($answers, false, true))->toBe([]);
});

it('tells a monitor what visitors get', function () {
    $status = function (): array {
        $code = Artisan::call('visual-editor:status', ['--json' => true]);

        return [$code, json_decode(Artisan::output(), true, flags: JSON_THROW_ON_ERROR)];
    };
    [$code, $report] = $status();
    expect($code)->toBe(0)->and($report['pages'][0])->toMatchArray(['path' => '/things/everything', 'state' => 'not published', 'release' => null]);

    $release = ($this->publish)(($this->photo)())['release'];
    [$code, $report] = $status();
    expect($code)->toBe(0)->and($report['healthy'])->toBeTrue()->and($report['pages'][0])->toMatchArray(['state' => 'shown', 'release' => $release]);

    // Also what an interrupted publish left behind.
    DB::table('sve_layout_active')->update(['announced' => null]);
    expect($status()[0])->toBe(0)->and(DB::table('sve_layout_active')->value('announced'))->toBe($this->epoch);

    ($this->editEntry)(['cover' => null]);
    [$code, $report] = $status();
    expect($code)->toBe(1)->and($report['pages'][0]['state'])->toBe('partial')->and($report['pages'][0]['notes'])->not->toBe([]);
    config(['sunrice-visual-editor.layout_activation' => false]);
    [$code, $report] = $status();
    expect($code)->toBe(1)->and($report['pages'][0]['state'])->toBe('original');
    expect(Artisan::call('visual-editor:status'))->toBe(1)->and(Artisan::output())->toContain('switched off');
    // The whole package off: visitors get the original page then too.
    config(['sunrice-visual-editor.layout_activation' => true, 'sunrice-visual-editor.enabled' => false]);
    [$code, $report] = $status();
    expect($code)->toBe(1)->and($report['pages'][0]['state'])->toBe('original')->and($report['pages'][0]['notes'][0])->toContain('visual editor is switched off');
});

it('tells a monitor when the settings or the template lost a published page', function (Closure $break, string $says) {
    ($this->live)();
    ($this->publish)($this->liveSection(['title' => 'Kebun']));
    expect(Artisan::call('visual-editor:status'))->toBe(0);
    $break->call($this);
    app('view.engine.resolver')->resolve('blade')->forgetCompiledOrNotExpired();
    ($this->page)()->assertDontSee('Kebun');
    expect(Artisan::call('visual-editor:status', ['--json' => true]))->toBe(1);
    expect(Artisan::call('visual-editor:status'))->toBe(1)->and(preg_replace('/[\s|]+/', ' ', Artisan::output()))->toContain($says);
})->with([
    'a number that became text' => [fn () => config(['sunrice-visual-editor.layout.translation' => (string) $this->translation->id]), 'is not complete'],
    'no page left' => [fn () => config(['sunrice-visual-editor.layout' => null]), 'belong to no page'],
    'another site name' => [fn () => config(['sunrice-visual-editor.layout.site' => 'renamed']), 'belong to no page'],
    'no slot in the template' => [fn () => file_put_contents($this->templates.'/collections/show.blade.php', '<body>Only this</body>'), 'does not print the layout'],
    'a slot that is never printed' => [fn () => file_put_contents($this->templates.'/collections/show.blade.php', '<body>@php($layout = app(\\'.ActiveLayout::class.'::class)->render())</body>'), 'does not print the layout'],
    'another template' => [function (): void {
        copy($this->templates.'/collections/show.blade.php', $this->templates.'/collections/other.blade.php');
        Content::resolveTemplateUsing(fn (): string => 'cms.collections.other');
    }, 'is shown with another template'],
]);

it('tells a monitor when a mistake in the settings lost one of several pages', function (Closure $break) {
    ($this->live)();
    ($this->publish)($this->liveSection(['title' => 'Kebun']));
    $second = DB::table('sve_layout_releases')->value('id');
    DB::table('sve_layout_active')->insert(['scope' => 'second', 'epoch' => $epoch = (string) Str::uuid(), 'announced' => $epoch, 'release' => $second]);
    config(['sunrice-visual-editor.layout.pages' => $break->call($this)]);
    expect(Artisan::call('visual-editor:status', ['--json' => true]))->toBe(1)->and(json_decode(Artisan::output(), true)['healthy'])->toBeFalse();
})->with([
    'brackets left out' => [fn (): array => ['path' => '/about', 'translation' => 7]],
    'brackets left out, with fields' => [fn (): array => ['path' => '/about', 'fields' => ['title' => 'text']]],
]);

it('leaves the page as visitors get it to a cache of the site’s own', function () {
    file_put_contents($this->templates.'/collections/show.blade.php', '<body>{!! cache()->store("array")->rememberForever("slot", fn () => (string) (app(\\'.ActiveLayout::class.'::class)->render() ?? "Original page")) !!}</body>');
    ($this->live)();
    ($this->preflight)();
    ($this->page)()->assertSee('Original page');
    ($this->publish)($this->liveSection(['title' => 'Kebun']));
    cache()->store('array')->flush();
    expect(Artisan::call('visual-editor:status'))->toBe(0);
    ($this->page)()->assertSee('Kebun');
    // From that cache now: the slot is not asked again.
    expect(Artisan::call('visual-editor:status'))->toBe(0);
});

it('says what visitors really get of a page that is set up twice', function () {
    ($this->live)();
    ($this->publish)($this->liveSection(['title' => 'Kebun']));
    config(['sunrice-visual-editor.layout.pages' => [['locale' => 'en']]]);
    expect(Artisan::call('visual-editor:status', ['--json' => true]))->toBe(1);
    $pages = json_decode(Artisan::output(), true)['pages'];
    expect($pages)->toHaveCount(1)->and($pages[0]['state'])->toBe('shown')->and($pages[0]['notes'][0])->toContain('has the same address');
});

it('says so when the site is in maintenance mode', function () {
    ($this->live)();
    app()->maintenanceMode()->activate([]);
    try {
        [$code, $output] = ($this->preflight)();
    } finally {
        app()->maintenanceMode()->deactivate();
    }
    expect($code)->toBe(1)->and(preg_replace('/\s+/', ' ', $output))->toContain('Run php artisan up, then check again');
});

it('does not alarm about a page that was taken out on purpose', function () {
    ($this->live)();
    ($this->publish)($this->liveSection(['title' => 'Kebun']));
    DB::table('sve_layout_active')->insert(['scope' => 'gone', 'epoch' => $epoch = (string) Str::uuid(), 'announced' => $epoch, 'release' => DB::table('sve_layout_releases')->value('id')]);
    expect(Artisan::call('visual-editor:status', ['--json' => true]))->toBe(0)->and(json_decode(Artisan::output(), true)['lost'])->toBe(1);
});

it('reads the content policy as browsers do', function (string $policy, bool $refused) {
    ($this->live)();
    config(['sunrice-cms.site.headers' => ['Content-Security-Policy' => $policy]]);
    [$code, $output] = ($this->preflight)();
    expect($code)->toBe($refused ? 1 : 0);
    $refused && expect($output)->toContain('blocks the layout’s styles');
})->with([
    ["default-src 'self'; style-src 'self'", true],
    ["default-src 'self'", true],
    ["style-src 'self' 'unsafe-inline' 'nonce-abc'", true],
    ["default-src 'self'; style-src 'self' 'unsafe-inline'", false],
    ["style-src 'self'; style-src-elem 'unsafe-inline'", false],
    ["script-src 'self'", false],
]);

it('passes the policy the CMS sends with its nonce', function () {
    ($this->live)();
    config(['sunrice-cms.site.csp.enabled' => true]);
    expect(($this->preflight)()[0])->toBe(0);
});

it('leaves no session behind', function () {
    ($this->live)();
    file_put_contents($this->templates.'/collections/show.blade.php', '<body><form>@csrf</form>{{ app(\\'.ActiveLayout::class.'::class)->render() }}</body>');
    File::ensureDirectoryExists($sessions = $this->cache.'/sessions');
    config(['session.driver' => 'file', 'session.files' => $sessions]);
    app('session')->forgetDrivers();
    expect(($this->preflight)()[0])->toBe(0)->and(File::files($sessions))->toBe([])->and(config('session.driver'))->toBe('file');
});
