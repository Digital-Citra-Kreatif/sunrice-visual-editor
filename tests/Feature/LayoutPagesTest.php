<?php

declare(strict_types=1);

use Illuminate\Support\Facades\DB;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\PermissionRegistrar;
use Sunrice\Admin\Media\MediaUsages;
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
    // A damaged one hides no page, and is not offered.
    $tree = DB::table('sve_layout_revisions')->where('id', $id)->value('tree');
    foreach (['{damaged', '["changed"]', '[]'] as $damaged) {
        DB::table('sve_layout_revisions')->where('id', $id)->update(['tree' => $damaged]);
        expect($tasks($this->publisher)['/id/things/semuanya'])->toBeNull();
    }
    DB::table('sve_layout_revisions')->where('id', $id)->update(['tree' => $tree]);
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

it('reads the content of the page once to say what visitors get', function () {
    ($this->live)(0, $this->designer, 'Halo');
    DB::enableQueryLog();
    $props = ($this->props)($this->publisher, '?page='.$this->keys[0]);
    expect($props['release']['live']['state'])->toBe('shown')
        ->and(array_filter(DB::getQueryLog(), fn (array $query): bool => preg_match('~from .sunrice_media.~', $query['query']) === 1))->toHaveCount(1);
});

it('links a picture in the media library to the page that uses it', function () {
    ($this->to)($this->other, 'save', 2, ['workspace' => 'main', 'base' => null, 'operation' => (string) Str::uuid(), 'tree' => []]);
    SunriceBridge::reportLayoutMedia(Scope::all(request())[2], [$this->replacement->id]);
    expect(app(MediaUsages::class)->of($this->replacement)[0]['url'])->toContain($this->keys[2]);
});

it('asks for another review when who approved may not review any more', function (string $lost) {
    $extra = $this->livePerson('r2@example.com', Access::REVIEW);
    config(['sunrice-visual-editor.layout.reviewers' => [(string) $extra->id]]);
    $tasks = fn ($by): array => array_column(($this->props)($by)['pages'], 'task', 'path');
    $id = ($this->to)($this->designer, 'save', 1, ['workspace' => 'main', 'base' => null, 'operation' => (string) Str::uuid(), 'tree' => [$this->liveSection(['type' => 'image', 'field' => '@media/'.$this->cover->id, 'media' => $this->cover->id])]])->assertOk()->json('revision.id');
    ($this->to)($this->designer, 'review', 1, ['revision' => $id])->assertOk();
    $link = $this->actingAs($this->reviewer)->getJson($this->url.'/preview-link?page='.$this->keys[1].'&revision='.$id)->json('url');
    ($this->to)($this->reviewer, 'approve', 1, ['revision' => $id, 'expected' => null, 'receipt' => $this->getJson($link)->json('approvalReceipt')])->assertOk();
    $this->reviewer->revokePermissionTo($lost);
    app(PermissionRegistrar::class)->forgetCachedPermissions();
    $path = '/id/things/semuanya';
    ($this->to)($this->publisher, 'activate', 1, ['target' => $id, 'expected' => null, 'rollback' => false])->assertConflict();
    expect($tasks($extra)[$path])->toBe('review')->and($tasks($this->publisher)[$path])->toBeNull();
})->with([Access::REVIEW, 'sunrice.media.view', 'cms.entries.view']);

it('offers a version that was approved again after going back', function () {
    $tasks = fn ($by): array => array_column(($this->props)($by)['pages'], 'task', 'path');
    ($this->live)(1, $this->designer, 'Halo');
    $path = '/id/things/semuanya';
    $a = DB::table('sve_layout_active')->where('scope', $this->keys[1])->sole();
    $id = DB::table('sve_layout_releases')->value('revision');
    // What visitors see is not asked for again. Published but not shown, it is.
    $this->travel(1)->minutes();
    ($this->to)($this->designer, 'review', 1, ['revision' => $id])->assertConflict()->assertJsonPath('message', 'This version is live already. Change something first, then request a review.');
    expect($tasks($this->reviewer)[$path])->toBeNull();
    $digest = DB::table('sve_layout_releases')->value('css_digest');
    DB::table('sve_layout_releases')->update(['css_digest' => 'damaged']);
    ($this->to)($this->designer, 'review', 1, ['revision' => $id])->assertOk();
    expect($tasks($this->reviewer)[$path])->toBe('review');
    DB::table('sve_layout_releases')->update(['css_digest' => $digest]);
    $stage = fn (): ?string => ($this->props)($this->designer, '?page='.$this->keys[1])['stage'];
    expect($stage())->toBe('Active');
    $epoch = ($this->to)($this->publisher, 'activate', 1, ['target' => null, 'expected' => $a->epoch, 'rollback' => true])->assertOk()->json('epoch');
    // The button that asks for a review is only there for a draft.
    $this->travel(1)->minutes();
    ($this->to)($this->designer, 'review', 1, ['revision' => $id])->assertOk();
    // Gone back to while it waited: live again, and nothing to review.
    $this->travel(1)->minutes();
    $epoch = ($this->to)($this->publisher, 'activate', 1, ['target' => $a->release, 'expected' => $epoch, 'rollback' => true])->assertOk()->json('epoch');
    expect($tasks($this->reviewer)[$path])->toBeNull()->and($stage())->toBe('Active');
    $epoch = ($this->to)($this->publisher, 'activate', 1, ['target' => null, 'expected' => $epoch, 'rollback' => true])->assertOk()->json('epoch');
    expect($stage())->toBe('Draft');
    $this->travel(1)->minutes();
    ($this->to)($this->designer, 'review', 1, ['revision' => $id])->assertOk();
    expect($tasks($this->reviewer)[$path])->toBe('review')->and($stage())->toBe('In review');
    $link = $this->actingAs($this->reviewer)->getJson($this->url.'/preview-link?page='.$this->keys[1].'&revision='.$id)->json('url');
    ($this->to)($this->reviewer, 'approve', 1, ['revision' => $id, 'expected' => $epoch, 'receipt' => $this->getJson($link)->json('approvalReceipt')])->assertOk();
    expect($tasks($this->publisher)[$path])->toBe('publish');
});

it('keeps an address on its page when someone gets a part in an earlier one', function () {
    $copy = (string) Str::uuid();
    $this->actingAs($this->other)->get($this->url)->assertRedirect(url($this->url).'?page='.$this->keys[2]);
    ($this->to)($this->other, 'save', 2, ['workspace' => $copy, 'base' => null, 'operation' => $copy, 'tree' => [$this->liveSection(['title' => 'Mine'])]])->assertOk();
    expect(($this->props)($this->other, '?copy='.$copy)['head']['tree'][0]['title'])->toBe('Mine');
    config(['sunrice-visual-editor.layout.designers' => [(string) $this->designer->id, (string) $this->other->id]]);
    $props = ($this->props)($this->other, '?copy='.$copy);
    expect($props['page'])->toBe('/about');
});

it('opens no other page for a private copy whose page is unpublished', function () {
    $copy = (string) Str::uuid();
    ($this->to)($this->designer, 'save', 0, ['workspace' => $copy, 'base' => null, 'operation' => $copy, 'tree' => [$this->liveSection(['title' => 'Mine'])]])->assertOk();
    app(UnpublishEntry::class)->handle($this->translation->refresh());
    $this->actingAs($this->designer)->getJson($this->url.'?copy='.$copy)->assertNotFound();
    expect(($this->props)($this->designer)['page'])->toBe('/id/things/semuanya');
});

it('gives the pages of a site kit to people of the first page only', function () {
    app()->instance('env', 'local');
    config(['sunrice-visual-editor.layout_activation' => false, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true,
        'sunrice-visual-editor.layout.kit_pages' => ['index.html' => ['path' => '/things/everything', 'translation' => $this->translation->id]]]);
    $this->actingAs($this->other)->getJson($this->url.'/kit-pages?page='.$this->keys[0])->assertNotFound();
    $this->getJson($this->url.'/kit-pages')->assertNotFound();
});
