<?php

declare(strict_types=1);

use Illuminate\Support\Facades\DB;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Tests\Support\WithEveryField;
use Sunrice\VisualEditor\Tests\Support\WithPublishedLayout;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;

/*
 * Several reviewers for a page: any of them may approve, nobody approves
 * their own work, and leaving the list ends an approval that isn't published.
 */

pest()->group('databases');

uses(WithStarterSite::class, WithEveryField::class, WithPublishedLayout::class);

beforeEach(function () {
    $this->setUpPublishedLayout();
    $this->both = $this->livePerson('both@example.com', Access::DRAFT, Access::REVIEW);
    config([
        'sunrice-visual-editor.layout.reviewer' => null,
        'sunrice-visual-editor.layout.reviewers' => [$this->reviewer->id, (string) $this->both->id],
        'sunrice-visual-editor.layout.designers' => [(string) $this->designer->id, (string) $this->both->id],
    ]);
    $this->request = function ($by, string $title): string {
        $id = ($this->draft)($by, null, [$this->liveSection(['title' => $title])])->assertOk()->json('revision.id');
        $this->postJson($this->url.'/review', ['revision' => $id])->assertOk();

        return $id;
    };
    $this->receipt = function ($by, string $id): ?string {
        $link = $this->actingAs($by)->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');

        return $this->getJson($link)->assertOk()->json('approvalReceipt');
    };
});

it('lets any reviewer approve, and publishes it', function () {
    $id = ($this->request)($this->designer, 'Kebun');
    expect(($this->props)($this->reviewer)['inbox'])->toBe([$id])->and(($this->props)($this->both)['inbox'])->toBe([$id]);
    $this->actingAs($this->both)->postJson($this->url.'/approve', ['revision' => $id, 'expected' => null, 'receipt' => ($this->receipt)($this->both, $id)])->assertOk();
    ($this->activate)($id)->assertOk();
    ($this->page)()->assertSee('Kebun');
});

it('never lets a reviewer approve their own work', function () {
    $id = ($this->request)($this->both, 'Mine');
    expect(($this->props)($this->both)['inbox'])->toBe([])->and(($this->props)($this->reviewer)['inbox'])->toBe([$id])
        ->and(($this->receipt)($this->both, $id))->toBeNull();
    // Not with someone else's receipt either.
    $receipt = ($this->receipt)($this->reviewer, $id);
    $this->actingAs($this->both)->postJson($this->url.'/approve', ['revision' => $id, 'expected' => null, 'receipt' => $receipt])->assertForbidden();
    $this->actingAs($this->reviewer)->postJson($this->url.'/approve', ['revision' => $id, 'expected' => null, 'receipt' => ($this->receipt)($this->reviewer, $id)])->assertOk();
});

it('says so when the author is the only reviewer', function () {
    config(['sunrice-visual-editor.layout.reviewers' => [(string) $this->both->id]]);
    $id = ($this->draft)($this->both, null, [$this->liveSection(['title' => 'Alone'])])->assertOk()->json('revision.id');
    $this->postJson($this->url.'/review', ['revision' => $id])->assertUnprocessable()->assertSee('Nobody else can review this page yet');
});

it('keeps the first approval while it counts, and takes the next when it does not', function () {
    $id = ($this->request)($this->designer, 'Kebun');
    $approve = fn ($by) => $this->actingAs($by)->postJson($this->url.'/approve', ['revision' => $id, 'expected' => null, 'receipt' => ($this->receipt)($by, $id)])->assertOk();
    $by = fn (): string => (string) DB::table('sve_layout_approvals')->where('revision', $id)->value('reviewer');
    $approve($this->reviewer);
    $approve($this->both);
    expect($by())->toBe((string) $this->reviewer->id)->and(DB::table('sve_layout_audit')->count())->toBe(1);
    // The first one may not approve any more: the second takes over.
    config(['sunrice-visual-editor.layout.reviewers' => [(string) $this->both->id]]);
    $approve($this->both);
    expect($by())->toBe((string) $this->both->id);
    ($this->activate)($id)->assertOk();
});

it('ends the approval of someone who left the list', function () {
    $id = ($this->request)($this->designer, 'Kebun');
    $this->actingAs($this->both)->postJson($this->url.'/approve', ['revision' => $id, 'expected' => null, 'receipt' => ($this->receipt)($this->both, $id)])->assertOk();
    config(['sunrice-visual-editor.layout.reviewers' => [(string) $this->reviewer->id]]);
    ($this->activate)($id)->assertConflict()->assertSee('Who approved this version may no longer do so');
});

it('needs at least one reviewer, and takes one and a list together', function () {
    $people = function (mixed $one, mixed $list): ?array {
        config(['sunrice-visual-editor.layout.reviewer' => $one, 'sunrice-visual-editor.layout.reviewers' => $list]);

        return Scope::forRequest(request())?->reviewers;
    };
    expect($people('3', null))->toBe(['3'])->and($people('3', ['3', 4]))->toBe(['3', '4'])
        ->and($people(null, []))->toBeNull()->and($people(null, ['', null, []]))->toBeNull();
});
