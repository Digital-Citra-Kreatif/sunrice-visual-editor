<?php

declare(strict_types=1);

use Illuminate\Support\Facades\DB;
use Spatie\Permission\Models\Permission;
use Sunrice\Cms\Actions\Entries\CreateTranslation;
use Sunrice\Cms\Actions\Entries\PublishEntry;
use Sunrice\Cms\Actions\Entries\UnpublishEntry;
use Sunrice\Cms\Models\EntryTranslation;
use Sunrice\Cms\Site\EntryVisibility;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Support\SunriceBridge;
use Sunrice\VisualEditor\Tests\Support\WithEveryField;
use Sunrice\VisualEditor\Tests\Support\WithPublishedLayout;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;

/*
 * Several pages and languages: each with its own drafts, people, approvals
 * and releases, and the first page as it was before there were more.
 */

pest()->group('databases');

uses(WithStarterSite::class, WithEveryField::class, WithPublishedLayout::class);

beforeEach(function () {
    config(['sunrice-cms.locales' => ['en', 'id']]);
    $this->setUpPublishedLayout();
    $this->first = Scope::forRequest(request())->key();
    $indonesian = app(CreateTranslation::class)->handle($this->everything, 'id');
    $indonesian->forceFill(['draft_title' => 'Semuanya', 'draft_slug' => 'semuanya'])->save();
    app(PublishEntry::class)->handle($indonesian->refresh());
    $this->indonesian = $indonesian->refresh();
    $this->about = EntryTranslation::query()->where('title', 'About')->firstOrFail();
    $this->other = $this->livePerson('other@example.com', Access::DRAFT);
    config(['sunrice-visual-editor.layout.pages' => [
        ['path' => SunriceBridge::pagePath($this->indonesian), 'locale' => 'id', 'translation' => $this->indonesian->id],
        ['path' => '/about', 'translation' => $this->about->id, 'designers' => [(string) $this->other->id], 'fields' => ['title' => 'text']],
    ]]);
    $this->keys = array_map(fn (Scope $scope): string => $scope->key(), Scope::all(request()));
    /** @param array<string, mixed> $data */
    $this->to = fn ($by, string $action, int $page, array $data) => $this->actingAs($by)->postJson($this->url.'/'.$action.'?page='.$this->keys[$page], $data);
    /** Through review and approval on one of the pages. */
    $this->live = function (int $page, $by, string $title): void {
        $id = ($this->to)($by, 'save', $page, ['workspace' => 'main', 'base' => null, 'operation' => (string) Str::uuid(), 'tree' => [$this->liveSection(['title' => $title])]])->assertOk()->json('revision.id');
        ($this->to)($by, 'review', $page, ['revision' => $id])->assertOk();
        $link = $this->actingAs($this->reviewer)->getJson($this->url.'/preview-link?page='.$this->keys[$page].'&revision='.$id)->assertOk()->json('url');
        $receipt = $this->getJson($link)->assertOk()->json('approvalReceipt');
        // Approved for one page is not approved for another.
        ($this->to)($this->reviewer, 'approve', $page === 0 ? 1 : 0, ['revision' => $id, 'expected' => null, 'receipt' => $receipt])->assertNotFound();
        ($this->to)($this->reviewer, 'approve', $page, ['revision' => $id, 'expected' => null, 'receipt' => $receipt])->assertOk();
        ($this->to)($this->publisher, 'activate', $page, ['target' => $id, 'expected' => null, 'rollback' => false])->assertOk();
    };
    $this->visit = function (string $path): string {
        auth(Access::guard())->logout();

        return (string) $this->get($path)->assertOk()->getContent();
    };
});

it('keeps what the first page had when pages are added', function () {
    expect($this->keys)->toHaveCount(3)->and($this->keys[0])->toBe($this->first);
    $props = ($this->props)($this->designer);
    expect($props['page'])->toBe('/things/everything')->and(array_column($props['pages'], 'path'))->toBe(['/things/everything', '/id/things/semuanya'])
        ->and(array_column($props['pages'], 'title'))->toBe(['Everything', 'Semuanya']);
    config(['sunrice-visual-editor.layout.pages' => null]);
    $props = ($this->props)($this->designer);
    expect($props['pages'])->toBe([])->and($props['endpoints']['save'])->toBe($this->url.'/save');
});

it('publishes each page and language on its own', function () {
    ($this->live)(1, $this->designer, 'Selamat datang');
    ($this->live)(2, $this->other, 'About us now');
    expect(($this->visit)('/id/things/semuanya'))->toContain('Selamat datang')
        ->and(($this->visit)('/things/everything'))->toContain('Original page')->not->toContain('Selamat')
        ->and(($this->visit)('/about'))->toContain('About us now')
        ->and(DB::table('sve_layout_active')->whereNotNull('release')->pluck('scope')->sort()->values()->all())->toBe(collect([$this->keys[1], $this->keys[2]])->sort()->values()->all());
});

it('shows people only the pages they have a part in', function () {
    expect(($this->props)($this->other)['page'])->toBe('/about')->and(($this->props)($this->other)['pages'])->toBe([]);
    foreach ([$this->keys[0], $this->keys[1], str_repeat('a', 64)] as $key) {
        $this->actingAs($this->other)->getJson($this->url.'?page='.$key)->assertNotFound();
        $this->postJson($this->url.'/save?page='.$key, ['workspace' => 'main', 'base' => null, 'operation' => (string) Str::uuid(), 'tree' => []])->assertNotFound();
    }
    $this->getJson($this->url.'?page[]=x')->assertNotFound();
    expect(DB::table('sve_layout_revisions')->count())->toBe(0)
        ->and(array_column(($this->props)($this->reviewer)['pages'], 'path'))->toHaveCount(3);
});

it('fills cards with each page’s own settings', function () {
    app()->instance('env', 'local');
    [$indonesian, $about] = config('sunrice-visual-editor.layout.pages');
    config([
        'sunrice-visual-editor.layout_activation' => false, 'sunrice-visual-editor.layout.library' => true,
        'sunrice-visual-editor.layout.import' => true, 'sunrice-visual-editor.layout.bindings' => true,
        'sunrice-visual-editor.layout.fields' => ['steps' => 'cards', 'recent' => 'cards'],
        'sunrice-visual-editor.layout.cards' => ['steps' => ['title' => 'missing']],
        'sunrice-visual-editor.layout.collections' => ['recent' => ['collection' => 'articles', 'limit' => 1]],
        'sunrice-visual-editor.layout.pages' => [
            ['cards' => ['steps' => ['title' => 'label']]] + $indonesian,
            ['fields' => ['recent' => 'cards'], 'collections' => ['recent' => ['collection' => 'articles', 'limit' => 2]]] + $about,
        ],
    ]);
    [$first, $cards, $collections] = array_map(fn (Scope $scope): ?array => SunriceBridge::layoutFields($scope, $this->reviewer), Scope::all(request()));
    expect($first)->not->toHaveKey('steps')->and($first['recent'])->toHaveCount(1)
        ->and(array_column($cards['steps'], 'title'))->toContain('Cut', 'Sand')
        ->and($collections['recent'])->toHaveCount(2);
});

it('names no page someone may not open', function () {
    $titles = fn (): array => array_column(($this->props)($this->reviewer)['pages'], 'title');
    expect($titles())->toBe(['Everything', 'Semuanya', 'About']);

    // Hidden from everyone by the site, then a person without the rights to its collection.
    $hide = true;
    app(EntryVisibility::class)->add(function ($query) use (&$hide) {
        if ($hide) {
            $query->whereKeyNot($this->about->id);
        }
    }, fn (): string => '');
    expect($titles())->toBe(['Everything', 'Semuanya']);
    $hide = false;
    $this->reviewer->revokePermissionTo('cms.entries.view');
    $this->reviewer->givePermissionTo(Permission::findOrCreate('cms.entries.'.$this->everything->collection->handle.'.view', Access::guard()));
    expect($titles())->toBe(['Everything', 'Semuanya']);
    $this->actingAs($this->reviewer)->getJson($this->url.'?page='.$this->keys[2])->assertNotFound();
});

it('names what waits on each page', function () {
    $tasks = fn ($by): array => array_column(($this->props)($by)['pages'], 'task', 'path');
    $id = ($this->to)($this->designer, 'save', 1, ['workspace' => 'main', 'base' => null, 'operation' => (string) Str::uuid(), 'tree' => [$this->liveSection(['title' => 'Halo'])]])->json('revision.id');
    expect($tasks($this->reviewer)['/id/things/semuanya'])->toBeNull();
    ($this->to)($this->designer, 'review', 1, ['revision' => $id])->assertOk();
    expect($tasks($this->reviewer))->toBe(['/things/everything' => null, '/id/things/semuanya' => 'review', '/about' => null])
        ->and($tasks($this->publisher)['/id/things/semuanya'])->toBeNull();
    // Sent back, on its own page only, it waits for the designer. Asked again, for the reviewer.
    ($this->to)($this->reviewer, 'return', 0, ['revision' => $id, 'note' => 'Shorter, please'])->assertNotFound();
    ($this->to)($this->reviewer, 'return', 1, ['revision' => $id, 'note' => 'Shorter, please'])->assertOk();
    expect(array_filter($tasks($this->reviewer)))->toBe([]);
    ($this->to)($this->designer, 'review', 1, ['revision' => $id])->assertOk();
    expect($tasks($this->reviewer)['/id/things/semuanya'])->toBe('review');
    $link = $this->actingAs($this->reviewer)->getJson($this->url.'/preview-link?page='.$this->keys[1].'&revision='.$id)->json('url');
    ($this->to)($this->reviewer, 'approve', 1, ['revision' => $id, 'expected' => null, 'receipt' => $this->getJson($link)->json('approvalReceipt')])->assertOk();
    expect($tasks($this->reviewer)['/id/things/semuanya'])->toBeNull()->and($tasks($this->publisher)['/id/things/semuanya'])->toBe('publish');
    ($this->to)($this->publisher, 'activate', 1, ['target' => $id, 'expected' => null, 'rollback' => false])->assertOk();
    expect(array_filter($tasks($this->publisher)))->toBe([]);
});

it('keeps the other pages when one is unpublished or wrong', function () {
    app(UnpublishEntry::class)->handle($this->translation->refresh());
    expect(($this->props)($this->designer)['page'])->toBe('/id/things/semuanya');
    $this->actingAs($this->designer)->getJson($this->url.'?page='.$this->keys[0])->assertNotFound();

    $pages = config('sunrice-visual-editor.layout.pages');
    // A path that isn't one, no translation, settings that are no lists, an address that is taken.
    config(['sunrice-visual-editor.layout.pages' => [['path' => 'about', 'translation' => 1], 'x', ['path' => '/lost', 'translation' => null],
        ['fields' => 'title'] + $pages[0], ['initial' => 'none'] + $pages[0], ...$pages, ['translation' => 999] + $pages[0]]]);
    expect(array_map(fn (Scope $scope): string => $scope->key(), Scope::all(request())))->toBe($this->keys);
});

it('asks the database the same number of questions for many pages', function () {
    $count = function (): int {
        DB::flushQueryLog();
        DB::enableQueryLog();
        ($this->props)($this->reviewer);

        return count(DB::getQueryLog());
    };
    $count();
    $three = $count();
    $pages = config('sunrice-visual-editor.layout.pages');
    config(['sunrice-visual-editor.layout.pages' => [$pages[0]]]);
    expect($count())->toBe($three);
    config(['sunrice-visual-editor.layout.pages' => $pages]);
    config(['sunrice-visual-editor.layout.pages' => array_merge(config('sunrice-visual-editor.layout.pages'), array_map(
        fn (int $n): array => ['path' => '/page-'.$n, 'translation' => 1000 + $n], range(1, 60)))]);
    expect($count())->toBe($three);
});
