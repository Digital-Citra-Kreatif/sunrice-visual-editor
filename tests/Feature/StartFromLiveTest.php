<?php

declare(strict_types=1);

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Tests\Support\WithEveryField;
use Sunrice\VisualEditor\Tests\Support\WithPublishedLayout;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;

/*
 * Two designers on one page: the second starts from what the first published,
 * and nobody undoes published work without having been told.
 */

pest()->group('databases');

uses(WithStarterSite::class, WithEveryField::class, WithPublishedLayout::class);

beforeEach(fn () => $this->setUpPublishedLayout());

it('starts a second designer from the live page', function () {
    $first = ($this->publish)($this->liveSection(['title' => 'Work of the first']))['release'];
    $props = ($this->props)($this->second);
    expect($props['head'])->toMatchArray(['id' => null, 'release' => $first])
        ->and($props['head']['tree'][0]['title'])->toBe('Work of the first')
        ->and($props['stage'])->toBeNull()->and($props['newer'])->toBeNull();
    // Who only publishes gets it once, to compare with.
    $other = ($this->props)($this->publisher);
    expect($other['base']['tree'][0]['title'])->toBe('Work of the first')->and($other['head']['tree'])->toBe([]);

    $tree = [...$props['head']['tree'], $this->liveSection(['title' => 'Added by the second'])];
    $id = ($this->draft)($this->second, null, $tree, ['release' => $props['head']['release']])->assertOk()->json('revision.id');
    expect(($this->approve)($id)['overtakes'])->toBeNull();
    ($this->activate)($id)->assertOk();
    ($this->page)()->assertSee('Work of the first')->assertSee('Added by the second');
});

it('refuses to undo a newer live page until the publisher says so', function () {
    // Started before anything was live, as every draft from before this version.
    $old = ($this->draft)($this->second, null, [$this->liveSection(['title' => 'Old draft'])])->assertOk()->json('revision.id');
    expect(($this->props)($this->second)['newer'])->toBeNull();
    $live = ($this->publish)($this->liveSection(['title' => 'Published since']))['release'];

    $props = ($this->props)($this->second);
    expect($props['newer'])->toMatchArray(['url' => null, 'here' => true])->and($props['newer']['at'])->toBeString()
        ->and($props['head']['release'])->toBeNull()->and($props['base']['tree'][0]['title'])->toBe('Published since');

    // The reviewer and the publisher are both told.
    expect(($this->approve)($old)['overtakes']['release'])->toBe($live);
    ($this->activate)($old)->assertConflict()->assertSee('newer than the start of this version');
    ($this->activate)($old, ['replace' => (string) Str::uuid()])->assertConflict();
    ($this->page)()->assertSee('Published since');
    expect(DB::table('sve_layout_active')->value('epoch'))->toBe($this->epoch)
        ->and(DB::table('sve_layout_releases')->count())->toBe(1);

    ($this->activate)($old, ['replace' => $live])->assertOk();
    ($this->page)()->assertSee('Old draft')->assertDontSee('Published since');
    expect(DB::table('sve_layout_audit')->latest('id')->value('action'))->toBe('activate-over');
});

it('lets a designer take the live page over into the draft', function () {
    $old = ($this->draft)($this->second, null, [$this->liveSection(['title' => 'Old draft'])])->assertOk()->json('revision.id');
    $live = ($this->publish)($this->liveSection(['title' => 'Published since']))['release'];
    // An autosave of a tab that was open all along changes nothing about where it started.
    $old = ($this->draft)($this->second, $old, [$this->liveSection(['title' => 'Old draft, more'])], ['release' => null])->assertOk()->assertJsonPath('revision.release', null)->json('revision.id');
    $old = ($this->draft)($this->second, $old, [$this->liveSection(['title' => 'Old client'])])->assertOk()->json('revision.id');
    expect(($this->props)($this->second)['newer'])->not->toBeNull();

    $new = ($this->draft)($this->second, $old, ($this->props)($this->second)['base']['tree'], ['release' => $live])->assertOk()->assertJsonPath('revision.release', $live)->json('revision.id');
    expect(($this->props)($this->second)['newer'])->toBeNull();
    // And an older client that doesn't say keeps it.
    $new = ($this->draft)($this->second, $new, [$this->liveSection(['title' => 'Goes on'])])->assertOk()->assertJsonPath('revision.release', $live)->json('revision.id');
    ($this->approve)($new);
    ($this->activate)($new)->assertOk();
});

it('does not ask a designer about their own published work', function () {
    ($this->publish)($this->liveSection(['title' => 'One']));
    ($this->publish)($this->liveSection(['title' => 'Two']));
    expect(($this->props)($this->designer)['newer'])->toBeNull();
    // Published by the other in between.
    $props = ($this->props)($this->second);
    $id = ($this->draft)($this->second, null, [$this->liveSection(['title' => 'Three'])], ['release' => $props['head']['release']])->assertOk()->json('revision.id');
    ($this->approve)($id);
    $this->epoch = ($this->activate)($id)->assertOk()->json('epoch');
    expect(($this->props)($this->designer)['newer'])->not->toBeNull();
});

it('refuses an origin that is no release of this page', function () {
    ($this->draft)($this->second, null, [$this->liveSection([])], ['release' => (string) Str::uuid()])->assertUnprocessable();
    ($this->draft)($this->second, null, [$this->liveSection([])], ['release' => 'x'])->assertUnprocessable();
});

it('goes on from an imported live page in a draft that can hold it', function () {
    app()->instance('env', 'local');
    config(['cache.limiter' => 'file', 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true, 'sunrice-visual-editor.layout.import_release' => true]);
    session()->start();
    $this->withHeader('X-CSRF-TOKEN', session()->token());
    $old = ($this->draft)($this->second, null, [$this->liveSection(['title' => 'Sections'])])->assertOk()->json('revision.id');
    $workspace = 'f5ed1700-'.substr((string) Str::uuid(), 9);
    $tree = [['element' => 'h1', 'type' => 'fragment', 'id' => 'f5ed1700-'.substr((string) Str::uuid(), 9), 'title' => 'Imported page', 'paint' => []] + $this->liveSection([])];
    $id = ($this->draft)($this->designer, null, $tree, ['workspace' => $workspace])->assertOk()->json('revision.id');
    ($this->approve)($id);
    $live = ($this->activate)($id)->assertOk()->json();
    $this->epoch = $live['epoch'];

    // The designer's own import opens again; someone new gets a draft of their own of it.
    $this->actingAs($this->designer)->get($this->url)->assertRedirect(route('sunrice.admin.visual-editor.layout.show', ['copy' => $workspace]));
    $url = ($this->props)($this->second)['newer']['url'];
    expect($url)->toContain('copy=f5ed1700-');
    $props = $this->get($url)->assertOk()->viewData('page')['props'];
    expect($props['head']['id'])->toBeNull()->and($props['head']['tree'][0]['title'])->toBe('Imported page');
    $new = ($this->draft)($this->second, null, $props['head']['tree'], ['workspace' => $props['workspace'], 'release' => $live['release']])->assertOk()->json('revision.id');
    expect(($this->approve)($new)['overtakes'])->toBeNull();

    // Where it can't be opened, a draft of sections starts from what visitors get then: the original page.
    foreach (['?copy=main' => true, '' => false] as $query => $enabled) {
        config(['sunrice-visual-editor.layout.import_release' => $enabled]);
        $first = $this->livePerson('third'.(int) $enabled.'@example.com', Access::DRAFT);
        config(['sunrice-visual-editor.layout.designers' => [(string) $first->id, (string) $this->designer->id, (string) $this->second->id]]);
        expect(($this->props)($first, $query)['head'])->toMatchArray(['release' => null, 'tree' => []]);
    }
    config(['sunrice-visual-editor.layout.import_release' => true]);

    // A new import is made to replace the page as it is.
    $import = ($this->draft)($this->designer, null, $tree, ['workspace' => 'f5ed1700-'.substr((string) Str::uuid(), 9)])->assertOk();
    expect($import->json('revision.release'))->toBe($live['release']);
});
