<?php

declare(strict_types=1);

use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Sunrice\VisualEditor\Actions\SaveLayoutDraft;
use Sunrice\VisualEditor\Tests\Support\WithEveryField;
use Sunrice\VisualEditor\Tests\Support\WithPublishedLayout;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;

pest()->group('databases');

uses(WithStarterSite::class, WithEveryField::class, WithPublishedLayout::class);

beforeEach(fn () => $this->setUpPublishedLayout());

it('stores every layout the editor accepts, and says when one is too large', function () {
    $tree = array_map(fn (int $n) => $this->liveSection(['title' => 'Section '.$n, 'caption' => str_repeat('Kebun ', 150)]), range(1, 220));
    $size = strlen(json_encode($tree));
    expect($size)->toBeGreaterThan(230000)->toBeLessThan(SaveLayoutDraft::LIMIT);
    $id = ($this->draft)($this->designer, null, $tree)->assertOk()->json('revision.id');
    expect(($this->props)($this->designer)['head']['tree'])->toHaveCount(220)
        ->and(strlen(DB::table('sve_layout_revisions')->where('id', $id)->value('tree')))->toBeGreaterThan(230000);

    $tree = [...$tree, ...array_map(fn () => $this->liveSection(['caption' => str_repeat('Kebun ', 150)]), range(1, 40))];
    ($this->draft)($this->designer, $id, $tree)->assertStatus(413)->assertSee('too large to save');
});

it('does not ask for another try when the database has no room for the value', function () {
    $refuse = true;
    DB::beforeExecuting(function (string $query) use (&$refuse): void {
        if ($refuse && str_starts_with($query, 'insert into') && str_contains($query, 'sve_layout_revisions')) {
            throw new QueryException('x', $query, [], tap(new PDOException('Data too long'), fn (PDOException $failure) => $failure->errorInfo = ['22001', 1406, 'Data too long']));
        }
    });
    ($this->draft)($this->designer, null, [$this->liveSection([])])->assertStatus(413)->assertDontSee('Retry')->assertDontSee('Data too long');
    $refuse = false;
    ($this->draft)($this->designer, null, [$this->liveSection([])])->assertOk();
});

it('keeps the operation of a save unique', function () {
    $body = ['operation' => (string) Str::uuid()];
    $tree = [$this->liveSection(['title' => 'Once'])];
    $id = ($this->draft)($this->designer, null, $tree, $body)->assertOk()->json('revision.id');
    ($this->draft)($this->designer, null, $tree, $body)->assertOk()->assertJsonPath('revision.id', $id);
});
