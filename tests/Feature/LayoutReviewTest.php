<?php

declare(strict_types=1);

use Illuminate\Support\Facades\DB;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Tests\Support\WithEveryField;
use Sunrice\VisualEditor\Tests\Support\WithPublishedLayout;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;

/*
 * A reviewer can say no, and every version can be told from the others: by
 * its name, by who made it and when.
 */

uses(WithStarterSite::class, WithEveryField::class, WithPublishedLayout::class);

beforeEach(function () {
    $this->setUpPublishedLayout();
    $this->designer->forceFill(['name' => 'Rina'])->save();
    $this->publisher->forceFill(['name' => 'Bayu'])->save();
    $this->saved = fn (string $title = 'January', ?string $base = null): string => ($this->draft)($this->designer, $base, [$this->liveSection(['title' => $title])])->assertOk()->json('revision.id');
    $this->send = fn (string $revision, ?string $name = null) => $this->actingAs($this->designer)->postJson($this->url.'/review', ['revision' => $revision, 'name' => $name]);
    $this->sendBack = fn (string $revision, ?string $note = 'The price is wrong.') => $this->actingAs($this->reviewer)->postJson($this->url.'/return', ['revision' => $revision, 'note' => $note]);
});

it('sends a version back with a note the designer keeps in sight until the next request', function () {
    $first = ($this->saved)();
    ($this->send)($first, 'January prices')->assertOk();
    ($this->sendBack)($first, "The price is wrong.\n<b>Use</b> the new one.")->assertOk();

    $props = ($this->props)($this->designer);
    expect($props['stage'])->toBe('Changes asked for')->and($props['returned'])->toBe($first);
    $version = ((array) $props['versions'])[$first];
    expect($version['returned']['note'])->toBe("The price is wrong.\n<b>Use</b> the new one.")
        ->and($version['name'])->toBe('January prices')->and($version['by'])->toBe('Rina')->and($version['published'])->toBeFalse();
    // Printed in the page as data, never as markup.
    $this->actingAs($this->designer)->get($this->url)->assertOk()->assertDontSee('<b>Use</b>', false);

    $second = ($this->saved)('February', $first);
    expect(($this->props)($this->designer)['returned'])->toBe($first);
    $this->travel(5)->seconds();
    ($this->send)($second)->assertOk();
    expect(($this->props)($this->designer)['returned'])->toBeNull()
        ->and(DB::table('sve_layout_audit')->where('action', 'return')->sole()->actor)->toBe((string) $this->reviewer->id);
})->group('databases');

it('takes back an approval, so that the version can’t be published', function () {
    $id = ($this->saved)();
    ($this->approve)($id);
    ($this->sendBack)($id)->assertOk();
    expect(DB::table('sve_layout_approvals')->count())->toBe(0);
    ($this->activate)($id)->assertConflict();
    expect(DB::table('sve_layout_releases')->count())->toBe(0);
});

it('refuses once the version is published, live or earlier, and keeps the approval', function () {
    ($this->publish)($this->liveSection(['title' => 'First']));
    $first = $this->head;
    $release = DB::table('sve_layout_releases')->value('id');
    ($this->sendBack)($first)->assertConflict()->assertSee('has been published');
    ($this->publish)($this->liveSection(['title' => 'Second']));
    ($this->sendBack)($first)->assertConflict();
    expect(DB::table('sve_layout_approvals')->where('revision', $first)->exists())->toBeTrue()
        ->and(DB::table('sve_layout_reviews')->whereNotNull('returned_at')->exists())->toBeFalse();
    ($this->restore)($release)->assertOk();
});

it('lets only a reviewer of the page send it back', function () {
    $id = ($this->saved)();
    ($this->sendBack)($id)->assertNotFound();
    ($this->send)($id)->assertOk();
    foreach ([$this->designer, $this->second, $this->publisher] as $person) {
        $this->actingAs($person)->postJson($this->url.'/return', ['revision' => $id, 'note' => 'No'])->assertForbidden();
    }
    $other = $this->livePerson('other-reviewer@example.com', Access::REVIEW);
    $this->actingAs($other)->postJson($this->url.'/return', ['revision' => $id, 'note' => 'No'])->assertNotFound();
    config(['sunrice-visual-editor.read_only' => true]);
    ($this->sendBack)($id)->assertForbidden();
    expect(DB::table('sve_layout_reviews')->value('returned_at'))->toBeNull();
});

it('asks for a note of a sensible length', function (?string $note, bool $fits) {
    ($this->send)($id = ($this->saved)())->assertOk();
    $answer = ($this->sendBack)($id, $note);
    $fits ? $answer->assertOk() : $answer->assertUnprocessable();
})->group('databases')->with([[null, false], ['   ', false], [str_repeat('é', 1000), true], [str_repeat('é', 1001), false]]);

it('changes nothing when the note, the approval or the history can’t be written', function () {
    $id = ($this->saved)();
    ($this->approve)($id);
    DB::unprepared("create trigger sve_interrupted_return before insert on sve_layout_audit when new.action = 'return' begin select raise(abort, 'simulated interruption'); end");
    try {
        ($this->sendBack)($id)->assertStatus(503)->assertDontSee('simulated');
    } finally {
        DB::unprepared('drop trigger sve_interrupted_return');
    }
    expect(DB::table('sve_layout_approvals')->count())->toBe(1)->and(DB::table('sve_layout_reviews')->value('returned_at'))->toBeNull();
    ($this->activate)($id)->assertOk();
});

it('can be sent again unchanged, and approved after all', function () {
    ($this->send)($id = ($this->saved)(), 'January prices')->assertOk();
    ($this->sendBack)($id)->assertOk();
    ($this->send)($id)->assertOk();
    $props = ($this->props)($this->designer);
    expect($props['stage'])->toBe('In review')->and($props['returned'])->toBeNull()->and(((array) $props['versions'])[$id]['name'])->toBe('January prices');
    ($this->sendBack)($id)->assertOk();
    $link = $this->actingAs($this->reviewer)->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');
    $answer = ['revision' => $id, 'expected' => null, 'receipt' => $this->getJson($link)->json('approvalReceipt')];
    // Not by someone who doesn't know that it was sent back, or why.
    $this->postJson($this->url.'/approve', $answer)->assertConflict()->assertSee('Another reviewer has asked for changes');
    $this->postJson($this->url.'/approve', $answer + ['returned' => '2020-01-01T00:00:00+00:00'])->assertConflict();
    $this->postJson($this->url.'/approve', $answer + ['returned' => 20200101])->assertStatus(422);
    expect(DB::table('sve_layout_approvals')->count())->toBe(0);
    $seen = ((array) ($this->props)($this->reviewer)['versions'])[$id]['returned']['at'];
    $this->postJson($this->url.'/approve', $answer + ['returned' => $seen])->assertOk();
    expect(DB::table('sve_layout_reviews')->value('returned_at'))->toBeNull()
        ->and(DB::table('sve_layout_approvals')->count())->toBe(1);
})->group('databases');

it('keeps the note of the reviewer who sent it back first', function () {
    $other = $this->livePerson('other-reviewer@example.com', Access::REVIEW);
    config(['sunrice-visual-editor.layout.reviewers' => [(string) $other->id]]);
    ($this->send)($id = ($this->saved)())->assertOk();
    $sent = DB::table('sve_layout_reviews')->value('requested_at');
    $this->travel(5)->seconds();
    $at = ($this->sendBack)($id, "Wrong price\0\r\nand photo")->assertOk()->json('returned.at');
    ($this->sendBack)($id, "Wrong price\nand photo")->assertOk()->assertJsonPath('returned.at', $at);
    $this->actingAs($other)->postJson($this->url.'/return', ['revision' => $id, 'note' => 'Wrong colour'])->assertConflict()->assertSee('already sent this version back');
    expect(DB::table('sve_layout_reviews')->sole())->note->toBe("Wrong price\nand photo")->requested_at->toBe($sent)
        ->and(DB::table('sve_layout_audit')->where('action', 'return')->count())->toBe(1);
    ($this->sendBack)($id, "\0")->assertUnprocessable();
})->group('databases');

it('takes no note on a version the designer has replaced, which nobody would read', function (int $between) {
    $this->freezeSecond();
    ($this->send)($first = ($this->saved)())->assertOk();
    $this->travel($between)->seconds();
    ($this->send)($second = ($this->saved)('February', $first))->assertOk();
    ($this->sendBack)($first)->assertConflict()->assertSee('newer version for review');
    // Saving more is no reason to refuse: the designer still sees it.
    ($this->saved)('March', $second);
    ($this->sendBack)($second)->assertOk();
    expect(($this->props)($this->designer)['returned'])->toBe($second);
})->with([5, 0])->group('databases');

it('names versions the same way for everyone, with the people behind them', function () {
    $this->head = $first = ($this->saved)('First');
    ($this->send)($first, "  Launch\u{202E}  page \n")->assertOk();
    ($this->approve)($first);
    $this->epoch = ($this->activate)($first)->assertOk()->json('epoch');
    ($this->publish)($this->liveSection(['title' => 'Second']));

    $props = ($this->props)($this->publisher);
    $versions = (array) $props['versions'];
    expect($versions[$first]['name'])->toBe('Launch page')->and($versions[$first]['by'])->toBe('Rina')->and($versions[$first]['published'])->toBeTrue()
        ->and(array_column($props['release']['history'], 'by'))->toBe(['Bayu', 'Bayu'])
        ->and($props['release']['audit'][0]['by'])->toBe('Bayu')
        ->and(array_diff(array_column($props['release']['history'], 'revision'), array_keys($versions)))->toBe([]);

    $this->designer->delete();
    expect(((array) ($this->props)($this->publisher)['versions'])[$first]['by'])->toBe('a former account');
    ($this->send)($first, str_repeat('n', 81))->assertUnprocessable();
});

it('lets any reviewer send a version back, also after another one approved it', function () {
    $other = $this->livePerson('other-reviewer@example.com', Access::REVIEW);
    config(['sunrice-visual-editor.layout.reviewers' => [(string) $other->id]]);
    $id = ($this->saved)();
    ($this->send)($id)->assertOk();
    ($this->approve)($id);
    $this->actingAs($other)->postJson($this->url.'/return', ['revision' => $id, 'note' => 'The price is old.'])->assertOk();
    expect(DB::table('sve_layout_approvals')->where('revision', $id)->exists())->toBeFalse()
        ->and(DB::table('sve_layout_audit')->where('action', 'return')->value('actor'))->toBe((string) $other->id);
})->group('databases');
