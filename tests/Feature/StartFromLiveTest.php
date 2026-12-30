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

    $id = ($this->draft)($this->second, null, $props['head']['tree'], ['release' => $props['head']['release']])->assertOk()->json('revision.id');
    $tree = [...$props['head']['tree'], $this->liveSection(['title' => 'Added by the second'])];
    $id = ($this->draft)($this->second, $id, $tree, ['release' => $props['head']['release']])->assertOk()->json('revision.id');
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
    $id = ($this->draft)($this->second, null, $props['head']['tree'], ['release' => $props['head']['release']])->assertOk()->json('revision.id');
    $id = ($this->draft)($this->second, $id, [$this->liveSection(['title' => 'Three'])], ['release' => $props['head']['release']])->assertOk()->json('revision.id');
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

it('keeps warning when a request only says that old work starts from the live page', function (Closure $change) {
    $part = fn (string $title): array => $this->liveSection(['title' => $title]);
    $page = [$part('Welcome'), $part('Prices of June'), $part('Visit us')];
    $first = ($this->publish)(...$page)['release'];
    $old = ($this->draft)($this->second, null, $page, ['release' => $first])->assertOk()->json('revision.id');
    // The live page goes on: another price, and a section more.
    $live = ($this->publish)($page[0], ['title' => 'Prices of July'] + $page[1], $page[2], $part('Opening hours'))['release'];
    $liveTree = ($this->props)($this->second)['base']['tree'];
    $fresh = fn (array $tree): array => array_map(fn (array $node): array => ['id' => (string) Str::uuid()] + $node, $tree);
    $save = fn (?string $base, array $tree, array $more = []): array => ($this->draft)($this->second, $base, $tree, $more + ['release' => $live])->assertOk()->json('revision');

    $saved = $change($save, $old, $page, $liveTree, $fresh);
    expect(DB::table('sve_layout_revisions')->where('id', $saved['id'])->value('release'))->toBe(str_contains($saved['copy'] ?? '', 'f5ed1700') ? null : $first);
    // Who made it, who reviews it and who publishes it.
    expect(($this->props)($this->second, $saved['copy'] ?? '')['newer'])->not->toBeNull();
    $this->actingAs($this->second);
    expect(($this->approve)($saved['id'])['overtakes']['release'])->toBe($live);
    // A copy that only looks like an import can't be published at all.
    ($this->activate)($saved['id'])->assertConflict()->assertSee(str_contains($saved['copy'] ?? '', 'f5ed1700') ? 'can\u2019t be published from here' : 'newer than the start of this version');
    str_contains($saved['copy'] ?? '', 'f5ed1700') || ($this->activate)($saved['id'], ['replace' => $live])->assertOk();
})->with([
    'the same page again' => [fn (Closure $save, string $old, array $page): array => $save($old, $page)],
    'with a word more' => [fn (Closure $save, string $old, array $page): array => $save($old, [['title' => 'Welcome!'] + $page[0], $page[1], $page[2]])],
    'with another text where the live page changed' => [fn (Closure $save, string $old, array $page): array => $save($old, [$page[0], ['title' => 'Prices of June.'] + $page[1], $page[2]])],
    'with new names for its sections' => [fn (Closure $save, string $old, array $page, array $live, Closure $fresh): array => $save($old, $fresh($page))],
    'with the new section of the live page' => [fn (Closure $save, string $old, array $page, array $live): array => $save($old, [...$page, $live[3]])],
    'with new names and a section of the live page' => [fn (Closure $save, string $old, array $page, array $live, Closure $fresh): array => $save($old, [...$fresh($page), $live[0]])],
    'naming another draft of theirs that is' => [function (Closure $save, string $old, array $page, array $live): array {
        $copy = (string) Str::uuid();
        expect($save(null, $live, ['workspace' => $copy])['release'])->not->toBeNull();

        return $save($old, $page, ['source' => $copy]);
    }],
    'after the live page was saved in between' => [fn (Closure $save, string $old, array $page, array $live): array => $save($save($old, $live)['id'], $page)],
    'the same, with new names' => [fn (Closure $save, string $old, array $page, array $live, Closure $fresh): array => $save($save($old, $live)['id'], $fresh($page))],
    ...array_map(fn (Closure $tree): array => [function (Closure $save, string $old, array $page, array $live, Closure $fresh) use ($tree): array {
        $copy = (string) Str::uuid();

        return $save(null, $tree($page, $fresh), ['workspace' => $copy, 'source' => 'main']) + ['copy' => '?copy='.$copy];
    }], [
        'as a new copy' => fn (array $page): array => $page,
        'as a new copy with new names' => fn (array $page, Closure $fresh): array => $fresh($page),
        'as a new copy with another text' => fn (array $page): array => [$page[0], ['title' => 'Prices of June.'] + $page[1], $page[2]],
    ]),
    'as a copy that is said to be an import' => [function (Closure $save, string $old, array $page): array {
        $copy = 'f5ed1700-'.substr((string) Str::uuid(), 9);

        return $save(null, $page, ['workspace' => $copy]) + ['copy' => '?copy='.$copy];
    }],
]);

it('believes a draft that was started again from the live page, whatever is changed in it then', function (Closure $edit) {
    $part = fn (string $title): array => $this->liveSection(['title' => $title]);
    $page = [$part('Welcome'), $part('Prices of June'), $part('Visit us')];
    $first = ($this->publish)(...$page)['release'];
    $old = ($this->draft)($this->second, null, [...$page, $part('Mine')], ['release' => $first])->assertOk()->json('revision.id');
    $live = ($this->publish)($page[0], ['title' => 'Prices of July'] + $page[1], $page[2], $part('Opening hours'), $part('Parking'))['release'];
    $liveTree = ($this->props)($this->second)['base']['tree'];
    // The editor saves the live page first, and then what was made of it.
    foreach ([$liveTree, $edit($liveTree, $part), [...$edit($liveTree, $part), $part('And more')]] as $tree) {
        $old = ($this->draft)($this->second, $old, $tree, ['release' => $live])->assertOk()->assertJsonPath('revision.release', $live)->json('revision.id');
    }
    expect(($this->props)($this->second)['newer'])->toBeNull()->and(($this->approve)($old)['overtakes'])->toBeNull();
    // A copy of it is of the same start, whatever is in it.
    ($this->draft)($this->second, null, [$part('In a copy')], ['workspace' => (string) Str::uuid(), 'release' => $live, 'source' => 'main'])->assertOk()->assertJsonPath('revision.release', $live);
    // Undo brings the old draft back, with the version it was started from.
    ($this->draft)($this->second, $old, [...$page, $part('Mine')], ['release' => $first])->assertOk()->assertJsonPath('revision.release', $first);
    expect(($this->props)($this->second)['newer'])->not->toBeNull();
})->with([
    'nothing' => [fn (array $live): array => $live],
    'a new text where the live page changed' => [fn (array $live): array => [$live[0], ['title' => 'Prices of August'] + $live[1], ...array_slice($live, 2)]],
    'a section less' => [fn (array $live): array => array_slice($live, 1)],
    'one of the new sections less' => [fn (array $live): array => array_slice($live, 0, 4)],
    'all of it' => [fn (array $live): array => []],
    'another section for a new one, and a new text' => [fn (array $live, Closure $part): array => [$live[0], ['title' => 'August'] + $live[1], $live[2], $part('Hours'), $part('Cars')]],
    'another order' => [fn (array $live): array => array_reverse($live)],
]);

it('has nothing to ask about a draft whose own version is live', function () {
    $one = ($this->publish)($this->liveSection(['title' => 'One']))['release'];
    $id = DB::table('sve_layout_revisions')->value('id');
    $tree = json_decode(DB::table('sve_layout_revisions')->value('tree'), true);
    $two = ($this->publish)(['title' => 'Two'] + $tree[0])['release'];
    // The words of before, typed again.
    ($this->draft)($this->designer, $this->head, $tree, ['release' => $two])->assertOk()->assertJsonPath('revision.release', $two);
    // Nor about a copy of it.
    ($this->draft)($this->designer, null, $tree, ['workspace' => (string) Str::uuid(), 'release' => $two, 'source' => 'main'])->assertOk()->assertJsonPath('revision.release', $two);
    expect(($this->props)($this->designer)['newer'])->toBeNull()->and($one)->not->toBe($two)->and($id)->not->toBeNull();
});

it('saves new work beside an earlier version that is damaged', function () {
    $page = [$this->liveSection(['title' => 'Mine'])];
    $old = ($this->draft)($this->second, null, $page)->assertOk()->json('revision.id');
    $live = ($this->publish)($this->liveSection(['title' => 'Published since']))['release'];
    DB::table('sve_layout_revisions')->where('id', $old)->update(['digest' => str_repeat('0', 64)]);
    ($this->draft)($this->second, null, $page, ['workspace' => (string) Str::uuid(), 'release' => $live])->assertOk();
});

it('keeps warning when the live page only lost or moved a section', function (Closure $live) {
    $page = [$this->liveSection(['title' => 'One']), $this->liveSection(['title' => 'Two']), $this->liveSection(['title' => 'Three'])];
    $first = ($this->publish)(...$page)['release'];
    $old = ($this->draft)($this->second, null, $page, ['release' => $first])->assertOk()->json('revision.id');
    $now = ($this->publish)(...$live($page))['release'];
    $old = ($this->draft)($this->second, $old, $page, ['release' => $now])->assertOk()->assertJsonPath('revision.release', $first)->json('revision.id');
    // Saved in between, and put back.
    $new = ($this->draft)($this->second, $old, $live($page), ['release' => $now])->assertOk()->assertJsonPath('revision.release', $now)->json('revision.id');
    ($this->draft)($this->second, $new, $page, ['release' => $now])->assertOk();
    expect(DB::table('sve_layout_revisions')->where(['parent' => $new])->value('release'))->toBe($first);
})->with([
    'lost' => [fn (array $page): array => [$page[0], $page[2]]],
    'moved' => [fn (array $page): array => [$page[1], $page[0], $page[2]]],
]);

it('warns no longer once a text that was the old one for a moment is finished', function () {
    $page = [$this->liveSection(['title' => 'June'])];
    $first = ($this->publish)(...$page)['release'];
    $id = ($this->draft)($this->second, null, $page, ['release' => $first])->assertOk()->json('revision.id');
    $live = ($this->publish)(['title' => 'July'] + $page[0])['release'];
    // Saved at every pause in typing.
    foreach (['July' => $live, 'June' => $first, 'June and July' => $live] as $title => $start) {
        $id = ($this->draft)($this->second, $id, [['title' => $title] + $page[0]], ['release' => $live])->assertOk()->assertJsonPath('revision.release', $live)->json('revision.id');
        expect(DB::table('sve_layout_revisions')->where('id', $id)->value('release'))->toBe($start);
    }
});

it('doesn’t make an editor that was open during the update save again and again', function () {
    $live = ($this->publish)($this->liveSection(['title' => 'Live']))['release'];
    $save = ['workspace' => 'main', 'base' => null, 'operation' => (string) Str::uuid(), 'tree' => [$this->liveSection(['title' => 'Mine'])], 'release' => $live];
    // It takes an answer that differs from what it said for a change that is still to be saved.
    $id = $this->actingAs($this->second)->postJson($this->url.'/save', $save)->assertOk()->assertJsonPath('revision.release', $live)->json('revision.id');
    expect(DB::table('sve_layout_revisions')->where('id', $id)->value('release'))->toBeNull();
    ($this->draft)($this->second, $id, $save['tree'], ['release' => $live])->assertOk()->assertJsonPath('revision.release', null);
});
