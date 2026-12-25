<?php

declare(strict_types=1);

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Sunrice\VisualEditor\Actions\ActivateLayoutRelease;
use Sunrice\VisualEditor\Actions\ReturnLayoutRevision;
use Sunrice\VisualEditor\Actions\SaveLayoutDraft;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Tests\Support\WithEveryField;
use Sunrice\VisualEditor\Tests\Support\WithPublishedLayout;
use Sunrice\VisualEditor\Tests\Support\WithSharedDatabase;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;
use Symfony\Component\HttpKernel\Exception\HttpException;

/*
 * People who publish, restore or save at the same moment: real processes,
 * each with its own connection, on the database the tests run on.
 */

pest()->group('databases');

uses(WithSharedDatabase::class, WithStarterSite::class, WithEveryField::class, WithPublishedLayout::class);

/**
 * Each job in a process of its own, all let go at once.
 *
 * @param  list<Closure>  $jobs
 * @return list<string> what each ended with: `ok`, an HTTP status, or its failure
 */
function atOnce(array $jobs): array
{
    DB::disconnect();
    $directory = sys_get_temp_dir().'/sve-at-once-'.Str::random(8);
    mkdir($directory);
    $children = [];
    foreach ($jobs as $index => $job) {
        $child = pcntl_fork();
        if ($child === 0) {
            while (! is_file($directory.'/go')) {
                usleep(500);
                clearstatcache();
            }
            try {
                $job();
                $result = 'ok';
            } catch (HttpException $refusal) {
                $result = (string) $refusal->getStatusCode();
            } catch (Throwable $failure) {
                $result = $failure::class.': '.$failure->getMessage();
            }
            file_put_contents($directory.'/'.$index, $result);
            // Without PHPUnit's and the test case's own endings, which belong to the parent.
            posix_kill(getmypid(), SIGKILL);
        }
        $children[] = $child;
    }
    usleep(100000);
    touch($directory.'/go');
    foreach ($children as $child) {
        pcntl_waitpid($child, $status);
    }
    $results = array_map(static fn (int $index): string => (string) @file_get_contents($directory.'/'.$index), array_keys($jobs));
    array_map('unlink', glob($directory.'/*') ?: []);
    rmdir($directory);

    return $results;
}

beforeEach(function () {
    $this->setUpPublishedLayout();
    ($this->publish)($this->liveSection(['title' => 'First']));
    $this->started = $this->epoch;
    $this->second = ($this->draft)($this->designer, $this->head, [$this->liveSection(['title' => 'Second'])])->assertOk()->json('revision.id');
    ($this->approve)($this->second);
    $this->page = Scope::forRequest(request());
    // The other processes have to see it; the next test migrates again.
    DB::commit();
});

it('lets one of several people publish or restore, and tells the others', function () {
    $publish = fn () => app(ActivateLayoutRelease::class)->handle($this->page, $this->publisher, $this->second, $this->started, false);
    $restore = fn () => app(ActivateLayoutRelease::class)->handle($this->page, $this->publisher, null, $this->started, true);
    $results = atOnce([$publish, $restore, $publish, $restore, $publish, $restore]);
    sort($results);
    expect($results)->toBe(['409', '409', '409', '409', '409', 'ok']);

    $active = DB::table('sve_layout_active')->sole();
    $last = DB::table('sve_layout_audit')->latest('id')->first();
    expect($active->epoch)->not->toBe($this->started)->and($last->to_release)->toBe($active->release)
        // One line for the first publish, one for the winner, and no release without one.
        ->and(DB::table('sve_layout_audit')->whereIn('action', ['activate', 'rollback'])->count())->toBe(2)
        ->and(DB::table('sve_layout_releases')->count())->toBe($active->release === null ? 1 : 2);
});

it('keeps one draft when several tabs save at once', function () {
    $save = fn (string $title) => function () use ($title): void {
        $result = app(SaveLayoutDraft::class)->handle($this->page, $this->designer, 'main', $this->second, (string) Str::uuid(), [$this->liveSection(['title' => $title])]);
        abort_if(isset($result['conflict']), 409);
    };
    $results = atOnce(array_map($save, ['a', 'b', 'c', 'd', 'e']));
    sort($results);
    expect($results)->toBe(['409', '409', '409', '409', 'ok'])
        ->and(DB::table('sve_layout_revisions')->where('parent', $this->second)->count())->toBe(1);
});

it('keeps one draft when the same save is sent several times at once', function () {
    $operation = (string) Str::uuid();
    $tree = [$this->liveSection(['title' => 'Once'])];
    $save = fn () => app(SaveLayoutDraft::class)->handle($this->page, $this->designer, 'main', $this->second, $operation, $tree);
    expect(atOnce([$save, $save, $save, $save]))->toBe(['ok', 'ok', 'ok', 'ok'])
        ->and(DB::table('sve_layout_revisions')->where('operation', $operation)->count())->toBe(1);
});

it('publishes a version or sends it back, never both', function (int $delay) {
    $publish = fn () => app(ActivateLayoutRelease::class)->handle($this->page, $this->publisher, $this->second, $this->started, false);
    $return = fn (string $note) => function () use ($note, $delay): void {
        usleep($delay);
        app(ReturnLayoutRevision::class)->handle($this->page, $this->reviewer, $this->second, $note);
    };
    $results = atOnce([$return('Wrong price'), $publish, $return('Wrong photo'), $publish]);
    sort($results);
    expect($results)->toBe(['409', '409', '409', 'ok']);

    $returned = DB::table('sve_layout_reviews')->where('revision', $this->second)->value('returned_at') !== null;
    $published = DB::table('sve_layout_releases')->where('revision', $this->second)->exists();
    expect($returned)->toBe(! $published)
        // What is published keeps its approval, which going back to it needs. What is sent back has none.
        ->and(DB::table('sve_layout_approvals')->where('revision', $this->second)->exists())->toBe($published)
        ->and(DB::table('sve_layout_audit')->where('action', 'return')->count())->toBe($returned ? 1 : 0);
    // Publishing draws the page first: with a head start for it, either may win.
})->with([0, 30000, 60000]);

it('takes one note when many reviewers send a version back at once', function () {
    $return = fn (int $number) => fn () => app(ReturnLayoutRevision::class)->handle($this->page, $this->reviewer, $this->second, 'Note '.$number);
    $results = atOnce(array_map($return, range(1, 8)));
    sort($results);
    expect($results)->toBe(['409', '409', '409', '409', '409', '409', '409', 'ok'])
        ->and(DB::table('sve_layout_audit')->where('action', 'return')->count())->toBe(1);
});
