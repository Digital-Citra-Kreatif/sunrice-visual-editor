<?php

declare(strict_types=1);

use Illuminate\Cache\ArrayStore;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Spatie\ResponseCache\CacheProfiles\CacheAllSuccessfulGetRequests;
use Spatie\ResponseCache\Middlewares\CacheResponse;
use Sunrice\Cms\Site\PageCache;
use Sunrice\Cms\Site\PageCacheProfile;
use Sunrice\Cms\Support\SiteCache;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Tests\Support\WithEveryField;
use Sunrice\VisualEditor\Tests\Support\WithPageCache;
use Sunrice\VisualEditor\Tests\Support\WithPublishedLayout;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;

/*
 * Published layouts and the CMS's page cache: publishing shows at once, an
 * interruption is caught up, and switching off leaves nothing behind.
 */

pest()->group('databases');

uses(WithPageCache::class, WithStarterSite::class, WithEveryField::class, WithPublishedLayout::class);

$needsCache = [fn (): bool => ! class_exists(CacheResponse::class), 'Needs spatie/laravel-responsecache, as sites with a page cache have. The `databases` job installs it.'];

beforeEach(function () {
    $this->setUpPublishedLayout();
    $this->version = fn (): int => app(SiteCache::class)->version(SiteCache::PAGES);
    $this->state = fn (): object => DB::table('sve_layout_active')->sole();
});

it('raises the version kept pages belong to with every publish and restore', function () {
    $before = ($this->version)();
    expect(($this->publish)($this->liveSection(['title' => 'One']))['visible'])->toBeTrue();
    $published = ($this->version)();
    expect($published)->toBeGreaterThan($before)->and(($this->state)()->announced)->toBe($this->epoch);
    ($this->restore)(null)->assertOk()->assertJsonPath('visible', true);
    expect(($this->version)())->toBeGreaterThan($published);
    // A refused one changes nothing.
    $after = ($this->version)();
    ($this->restore)(null)->assertConflict();
    expect(($this->version)())->toBe($after);
});

it('publishes when the cache is out of reach, says so, and catches up', function () {
    ($this->publish)($this->liveSection(['title' => 'One']));
    Log::spy();
    Cache::extend('broken', fn () => Cache::repository(new class extends ArrayStore
    {
        public function increment($key, $value = 1): int
        {
            throw new RuntimeException('Connection refused');
        }
    }));
    config(['cache.stores.broken' => ['driver' => 'broken'], 'sunrice-cms.cache.store' => 'broken']);
    $result = ($this->publish)($this->liveSection(['title' => 'Two']));
    expect($result['visible'])->toBeFalse()->and(($this->state)()->release)->toBe($result['release'])->and(($this->state)()->announced)->not->toBe($result['epoch']);
    Log::shouldHaveReceived('error')->once()->withArgs(fn (string $message): bool => str_contains($message, 'page cache could not be told'));

    config(['sunrice-cms.cache.store' => null]);
    $before = ($this->version)();
    // Someone who only designs changes nothing by looking.
    ($this->props)($this->designer);
    expect(($this->state)()->announced)->not->toBe($result['epoch']);
    ($this->props)($this->publisher);
    expect(($this->state)()->announced)->toBe($result['epoch'])->and(($this->version)())->toBeGreaterThan($before);
    $settled = ($this->version)();
    ($this->props)($this->publisher);
    expect(($this->version)())->toBe($settled);
});

it('keeps no page while layouts are switched off, and only those', function () {
    $keeps = fn (string $path): bool => app(PageCache::class)->keeps(Request::create('http://localhost'.$path), null);
    config(['app.url' => 'http://localhost']);
    expect($keeps('/things/everything'))->toBeTrue()->and($keeps('/about'))->toBeTrue();
    config(['sunrice-visual-editor.layout_activation' => false]);
    expect($keeps('/things/everything'))->toBeFalse()->and($keeps('/about'))->toBeTrue();
    config(['sunrice-visual-editor.layout_activation' => true, 'sunrice-visual-editor.enabled' => false]);
    expect($keeps('/things/everything'))->toBeFalse();
});

it('serves nothing kept under other settings', function (Closure $change) {
    $before = config('sunrice-visual-editor');
    ($this->publish)($this->liveSection(['title' => 'One']));
    ($this->page)()->assertSee('One');
    $change();
    ($this->page)()->assertSee('Original page');
    ($this->page)()->assertSee('Original page');
    config(['sunrice-visual-editor' => $before]);
    ($this->page)()->assertSee('One');
})->with([
    'the page is taken out' => [fn () => config(['sunrice-visual-editor.layout.path' => '/other'])],
    'its reviewer is gone' => [fn () => config(['sunrice-visual-editor.layout.reviewer' => null])],
    'no page is left' => [fn () => config(['sunrice-visual-editor.layout' => null])],
    'publishing is switched off' => [fn () => config(['sunrice-visual-editor.layout_activation' => false])],
])->skip(...$needsCache);

it('keeps imported pages apart by the switches they need', function () {
    $this->withoutMiddleware(PreventRequestForgery::class);
    app()->detectEnvironment(fn (): string => 'local');
    config(['cache.limiter' => 'file', 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true, 'sunrice-visual-editor.layout.import_release' => true]);
    $id = 'f5ed1700-'.substr((string) Str::uuid(), 9);
    $part = ['element' => 'section', 'paint' => [], 'id' => $id, 'children' => [
        ['element' => 'h1', 'paint' => [], 'id' => 'f5ed1700-'.substr((string) Str::uuid(), 9), 'title' => 'Imported'] + $this->liveSection(['type' => 'fragment']),
    ]] + $this->liveSection(['type' => 'fragment']);
    $revision = ($this->draft)($this->designer, null, [$part], ['workspace' => $id])->assertOk()->json('revision.id');
    ($this->approve)($revision);
    ($this->activate)($revision)->assertOk();
    ($this->page)()->assertSee('Imported');
    config(['sunrice-visual-editor.layout.import_release' => false]);
    ($this->page)()->assertSee('Original page');
    config(['sunrice-visual-editor.layout.import_release' => true]);
    ($this->page)()->assertSee('Imported');
    app()->detectEnvironment(fn (): string => 'testing');
});

it('shows a picture again that was out of reach for a moment', function () {
    ($this->publish)(($this->photo)());
    $disk = Storage::disk('public');
    $disk->delete($this->cover->path);
    ($this->page)()->assertDontSee('<img', false);
    $disk->put($this->cover->path, 'x', 'public');
    ($this->page)()->assertSee('<img', false);
});

it('catches up every page of the publisher, whichever they open', function () {
    config(['sunrice-visual-editor.layout.pages' => [['path' => '/about', 'translation' => 999]]]);
    $second = Scope::all(Request::create('http://localhost/'))[1];
    $epoch = (string) Str::uuid();
    DB::table('sve_layout_active')->insert(['scope' => $second->key(), 'epoch' => $epoch]);
    ($this->props)($this->publisher);
    expect(DB::table('sve_layout_active')->where('scope', $second->key())->value('announced'))->toBe($epoch);
});

it('does not take silence of the cache for a yes', function () {
    ($this->publish)($this->liveSection(['title' => 'One']));
    Cache::extend('down', fn () => Cache::repository(new class extends ArrayStore
    {
        public function increment($key, $value = 1): bool
        {
            return false;
        }
    }));
    config(['cache.stores.down' => ['driver' => 'down'], 'sunrice-cms.cache.store' => 'down']);
    expect(($this->publish)($this->liveSection(['title' => 'Two']))['visible'])->toBeFalse();
});

it('opens for publishers while the migration is still to run', function () {
    ($this->publish)($this->liveSection(['title' => 'One']));
    Schema::table('sve_layout_active', fn (Blueprint $table) => $table->dropColumn('announced'));
    try {
        ($this->props)($this->publisher);
    } finally {
        Schema::table('sve_layout_active', fn (Blueprint $table) => $table->uuid('announced')->nullable());
    }
})->skip(fn (): bool => DB::connection()->getDriverName() === 'pgsql', 'PostgreSQL ends the transaction this test runs in at the first error. A request has none.');

it('never keeps the original page that stands in for a layout in trouble', function (Closure $break) {
    config(['app.url' => 'http://localhost']);
    ($this->publish)($this->liveSection(['title' => 'One']));
    auth(Access::guard())->logout();
    $broken = true;
    $break($broken);
    $this->get('/things/everything')->assertOk()->assertSee('Original page');
    $broken = false;
    expect(app(PageCache::class)->keeps(request(), null))->toBeFalse();
})->with([
    'the database fails for a moment' => [function (bool &$broken): void {
        DB::listen(function ($query) use (&$broken): void {
            if ($broken && str_contains($query->sql, 'sve_layout_active')) {
                throw new RuntimeException('Gone away');
            }
        });
    }],
    'what was stored is damaged' => [fn () => DB::table('sve_layout_releases')->update(['css' => '/* other */'])],
]);

it('serves kept pages with the newest layout', function () {
    $visit = function (): array {
        auth(Access::guard())->logout();
        $renders = 0;
        DB::listen(function ($query) use (&$renders): void {
            $renders += str_contains($query->sql, 'sve_layout_active') ? 1 : 0;
        });
        $page = (string) $this->get('/things/everything')->assertOk()->getContent();

        return [$page, $renders > 0];
    };
    expect(PageCache::enabled())->toBeTrue()->and(Scope::forPage(Request::create('http://localhost/things/everything')))->not->toBeNull();
    ($this->publish)($this->liveSection(['title' => 'One']));
    [$page, $rendered] = $visit();
    expect($page)->toContain('One')->and($rendered)->toBeTrue();
    [$page, $rendered] = $visit();
    expect($page)->toContain('One')->and($rendered)->toBeFalse();

    ($this->publish)($this->liveSection(['title' => 'Two']));
    expect($visit()[0])->toContain('Two');
    ($this->editEntry)(['cover' => $this->replacement->id]);
    expect($visit()[1])->toBeTrue();
    $visit();
    // The emergency switch works on kept pages too, and on again shows what is live.
    config(['sunrice-visual-editor.layout_activation' => false]);
    expect($visit()[0])->toContain('Original page');
    config(['sunrice-visual-editor.layout_activation' => true]);
    expect($visit()[0])->toContain('Two');
    ($this->restore)(null)->assertOk();
    expect($visit()[0])->toContain('Original page');

    // Kept in another way, publishing would not show.
    config(['responsecache.cache_profile' => CacheAllSuccessfulGetRequests::class]);
    ($this->restore)(DB::table('sve_layout_releases')->latest('created_at')->value('id'))->assertConflict()->assertSee('go on showing the old layout');
    // The package goes on keeping pages with the CMS's own setting off.
    config(['sunrice-cms.cache.pages' => false]);
    ($this->restore)(DB::table('sve_layout_releases')->latest('created_at')->value('id'))->assertConflict()->assertSee('go on showing the old layout');
    // One that extends the CMS's asks for it, and keeps nothing.
    config(['responsecache.cache_profile' => (new class extends PageCacheProfile {})::class]);
    $this->epoch = ($this->state)()->epoch;
    ($this->restore)(DB::table('sve_layout_releases')->latest('created_at')->value('id'))->assertOk();
})->skip(...$needsCache);

it('does not count on a version the CMS can’t keep', function () {
    ($this->publish)($this->liveSection(['title' => 'One']));
    config(['cache.stores.null' => ['driver' => 'null'], 'sunrice-cms.cache.store' => 'null']);
    expect(PageCache::enabled())->toBeTrue()->and(($this->publish)($this->liveSection(['title' => 'Two']))['visible'])->toBeFalse();
})->skip(...$needsCache);
