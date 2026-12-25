<?php

declare(strict_types=1);

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Sunrice\VisualEditor\Actions\PruneLayoutDrafts;
use Sunrice\VisualEditor\Actions\RemoveLayoutCopy;
use Sunrice\VisualEditor\Actions\SaveLayoutDraft;
use Sunrice\VisualEditor\Layout\CanvasPayload;
use Sunrice\VisualEditor\Tests\Support\WithEveryField;
use Sunrice\VisualEditor\Tests\Support\WithPublishedLayout;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;

pest()->group('databases');

uses(WithStarterSite::class, WithEveryField::class, WithPublishedLayout::class);

beforeEach(function () {
    $this->setUpPublishedLayout();
    $this->scope = fn (): string => DB::table('sve_layout_heads')->value('scope');
    /** Autosaves of a draft as an earlier version left them, the first the oldest. Gives their ids. */
    $this->autosaves = function (int $count, string $workspace = 'main', int $daysAgo = 0): array {
        $rows = [];
        foreach (range(1, $count) as $n) {
            $rows[] = ['id' => (string) Str::uuid(), 'scope' => ($this->scope)(), 'actor' => (string) $this->designer->id, 'workspace' => $workspace,
                'operation' => (string) Str::uuid(), 'parent' => null, 'schema_version' => 1, 'digest' => hash('sha256', '[]'), 'tree' => '[]',
                'created_at' => now()->subDays($daysAgo)->subMinutes($count + 10 - $n)->toDateTimeString()];
        }
        DB::table('sve_layout_revisions')->insert($rows);

        return array_column($rows, 'id');
    };
    $this->left = fn (array $ids): int => DB::table('sve_layout_revisions')->whereIn('id', $ids)->count();
});

it('keeps a bounded number of autosaves and everything that is in use', function () {
    $head = ($this->draft)($this->designer, null, [$this->liveSection(['title' => 'Start'])])->assertOk()->json('revision.id');
    $old = ($this->autosaves)(40);
    [$reviewed, $approved, $released] = $old;
    $scope = ($this->scope)();
    DB::table('sve_layout_reviews')->insert(['revision' => $reviewed, 'scope' => $scope, 'reviewer' => '9', 'requested_at' => now()]);
    DB::table('sve_layout_approvals')->insert(['revision' => $approved, 'scope' => $scope, 'reviewer' => '9', 'fingerprint' => 'f', 'expires_at' => now()->subYear()]);
    DB::table('sve_layout_releases')->insert(['id' => (string) Str::uuid(), 'scope' => $scope, 'revision' => $released, 'schema_version' => 1, 'renderer_version' => 'v1', 'css' => '', 'css_digest' => '', 'created_at' => now()]);
    $other = ($this->autosaves)(40, (string) Str::uuid());

    // One is just saved by hand, so what was the draft is an autosave now.
    $next = ($this->draft)($this->designer, $head, [$this->liveSection(['title' => 'Next'])])->assertOk()->json('revision.id');
    expect(($this->left)([$reviewed, $approved, $released]))->toBe(3)
        ->and(($this->left)([$next, $head]))->toBe(2)
        // The 30 latest that nothing points to: the one before, and 29 of these.
        ->and(($this->left)(array_slice($old, 3)))->toBe(PruneLayoutDrafts::KEEP - 1)
        ->and(($this->left)(array_slice($old, -29)))->toBe(29)
        ->and(($this->left)($other))->toBe(40);
});

it('answers a save that is sent again, and never drops the draft itself', function () {
    $operation = ['operation' => (string) Str::uuid()];
    $first = ($this->draft)($this->designer, null, [$this->liveSection([])])->assertOk()->json('revision.id');
    // Clocks differ: the draft is the oldest of all by its date.
    DB::table('sve_layout_revisions')->update(['created_at' => now()->subYear()]);
    ($this->autosaves)(60);
    app(PruneLayoutDrafts::class)->handle(($this->scope)(), (string) $this->designer->id, 'main');
    expect(($this->left)([$first]))->toBe(1);
    $tree = [$this->liveSection(['title' => 'Again'])];
    $saved = ($this->draft)($this->designer, $first, $tree, $operation)->assertOk()->json();
    ($this->draft)($this->designer, $first, $tree, $operation)->assertOk()->assertExactJson($saved);
});

it('keeps a save that worked when cleaning up fails', function () {
    $head = ($this->draft)($this->designer, null, [$this->liveSection([])])->assertOk()->json('revision.id');
    $old = ($this->autosaves)(40);
    $refuse = true;
    DB::beforeExecuting(function (string $query) use (&$refuse): void {
        if ($refuse && str_starts_with($query, 'delete')) {
            throw new RuntimeException('locked');
        }
    });
    $id = ($this->draft)($this->designer, $head, [$this->liveSection(['title' => 'Kept'])])->assertOk()->json('revision.id');
    $refuse = false;
    expect(DB::table('sve_layout_heads')->value('revision'))->toBe($id)->and(($this->left)($old))->toBe(40);
});

it('says so when someone has as many copies as one person can keep', function () {
    $head = ($this->draft)($this->designer, null, [$this->liveSection([])])->assertOk()->json('revision.id');
    DB::table('sve_layout_heads')->insert(array_map(fn () => ['scope' => ($this->scope)(), 'actor' => (string) $this->designer->id, 'workspace' => (string) Str::uuid(), 'revision' => null], range(2, SaveLayoutDraft::COPIES)));
    ($this->draft)($this->designer, null, [$this->liveSection([])], ['workspace' => (string) Str::uuid()])->assertConflict()->assertSee('Ask your developer');
    ($this->draft)($this->designer, $head, [$this->liveSection(['title' => 'Goes on'])])->assertOk();
    ($this->draft)($this->second, null, [$this->liveSection([])])->assertOk();
});

it('cleans up a whole site, and copies only when asked', function () {
    $live = ($this->draft)($this->designer, null, [$this->liveSection(['title' => 'Live'])])->assertOk()->json('revision.id');
    DB::table('sve_layout_releases')->insert(['id' => $release = (string) Str::uuid(), 'scope' => ($this->scope)(), 'revision' => $live, 'schema_version' => 1, 'renderer_version' => 'v1', 'css' => '', 'css_digest' => '', 'created_at' => now()]);
    $old = ($this->autosaves)(50);
    $copy = function (int $daysAgo): string {
        $workspace = (string) Str::uuid();
        $id = ($this->draft)($this->designer, null, [$this->liveSection(['title' => $workspace])], ['workspace' => $workspace])->assertOk()->json('revision.id');
        DB::table('sve_layout_revisions')->where('id', $id)->update(['created_at' => now()->subDays($daysAgo)->toDateTimeString()]);

        return $workspace;
    };
    [$stale, $reviewed, $recent] = [$copy(200), $copy(200), $copy(40)];
    DB::table('sve_layout_reviews')->insert(['revision' => DB::table('sve_layout_heads')->where('workspace', $reviewed)->value('revision'), 'scope' => ($this->scope)(), 'reviewer' => '9', 'requested_at' => now()]);
    $slot = hash('sha256', serialize([($this->scope)(), (string) $this->designer->id, $stale]));
    $edits = hash('sha256', $slot.'source');
    DB::table('sve_canvas_projects')->insert(['slot' => $slot, 'revision' => (string) Str::uuid(), 'updated_at' => now()->subDays(200),
        'payload' => CanvasPayload::seal(json_encode(['owner' => $slot, 'source' => 'source', 'files' => []]))]);
    DB::table('sve_canvas_drafts')->insert(['slot' => $edits, 'revision' => (string) Str::uuid(), 'payload' => 'x', 'updated_at' => now()->subDays(200)]);
    DB::table('sve_canvas_drafts')->insert(['slot' => str_repeat('a', 64), 'revision' => (string) Str::uuid(), 'payload' => 'x', 'updated_at' => now()]);
    // Someone's only draft, however old.
    $only = ($this->draft)($this->second, null, [$this->liveSection([])], ['workspace' => $lonely = (string) Str::uuid()])->assertOk()->json('revision.id');
    DB::table('sve_layout_revisions')->where('id', $only)->update(['created_at' => now()->subYears(2)->toDateTimeString()]);

    $workspaces = fn (): array => DB::table('sve_layout_heads')->pluck('workspace')->sort()->values()->all();
    $before = $workspaces();
    $this->artisan('visual-editor:clean-up', ['--copies' => '7'])->assertExitCode(2);
    $this->artisan('visual-editor:clean-up', ['--dry-run' => true, '--copies' => '90'])->expectsOutputToContain('Would remove 20 older autosaves and 1 private copies')->assertSuccessful();
    expect($workspaces())->toBe($before)->and(($this->left)($old))->toBe(50);

    $this->artisan('visual-editor:clean-up')->expectsOutputToContain('Removed 20 older autosaves.')->assertSuccessful();
    expect($workspaces())->toBe($before)->and(($this->left)($old))->toBe(30);

    $this->artisan('visual-editor:clean-up', ['--copies' => '90'])->expectsOutputToContain('1 private copies')->assertSuccessful();
    expect($workspaces())->toBe(collect(['main', $reviewed, $recent, $lonely])->sort()->values()->all())
        ->and(DB::table('sve_layout_revisions')->where('workspace', $stale)->count())->toBe(0)
        ->and(DB::table('sve_canvas_projects')->count())->toBe(0)
        ->and(DB::table('sve_canvas_drafts')->pluck('slot')->all())->toBe([str_repeat('a', 64)])
        ->and(DB::table('sve_layout_releases')->where('id', $release)->exists())->toBeTrue();
});

it('keeps an old copy whose imported project was worked on since, or that went to review meanwhile', function (Closure $since, int $left) {
    $workspace = (string) Str::uuid();
    $id = ($this->draft)($this->designer, null, [$this->liveSection([])], ['workspace' => $workspace])->assertOk()->json('revision.id');
    DB::table('sve_layout_revisions')->update(['created_at' => now()->subDays(200)->toDateTimeString()]);
    ($this->draft)($this->designer, null, [$this->liveSection([])])->assertOk();
    $slot = hash('sha256', serialize([($this->scope)(), (string) $this->designer->id, $workspace]));
    $project = ['slot' => $slot, 'revision' => (string) Str::uuid(), 'updated_at' => now()->subDays(200), 'payload' => CanvasPayload::seal(json_encode(['owner' => $slot, 'source' => 'source', 'files' => []]))];
    $edits = ['slot' => hash('sha256', $slot.'source'), 'revision' => (string) Str::uuid(), 'payload' => 'x', 'updated_at' => now()->subDays(200)];
    $found = DB::table('sve_layout_heads')->where('workspace', $workspace)->sole();
    $since($project, $edits, $id, ($this->scope)());
    DB::table('sve_canvas_projects')->insert($project);
    DB::table('sve_canvas_drafts')->insert($edits);

    // As the command found it before that.
    foreach ([true, false] as $pretend) {
        expect(app(RemoveLayoutCopy::class)->handle($found, now()->subDays(90), $pretend))->toBe($left === 0);
    }
    expect(DB::table('sve_layout_heads')->where('workspace', $workspace)->count())->toBe($left)
        ->and(DB::table('sve_canvas_projects')->count() + DB::table('sve_canvas_drafts')->count())->toBe($left * 2);
})->with([
    'nothing since' => [fn () => null, 0],
    'its name or files' => [function (array &$project): void {
        $project['updated_at'] = now()->subDay();
    }, 1],
    'its texts and pictures' => [function (array &$project, array &$edits): void {
        $edits['updated_at'] = now()->subDay();
    }, 1],
    'another application key' => [function (array &$project): void {
        $project['payload'] = 'unreadable';
    }, 1],
    'sent for review' => [fn (array &$project, array &$edits, string $id, string $scope) => DB::table('sve_layout_reviews')->insert(['revision' => $id, 'scope' => $scope, 'reviewer' => '9', 'requested_at' => now()]), 1],
]);
