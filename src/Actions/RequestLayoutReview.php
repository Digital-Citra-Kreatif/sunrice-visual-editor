<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Carbon\CarbonImmutable;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use Sunrice\VisualEditor\Layout\Editions;
use Sunrice\VisualEditor\Layout\LiveLayout;
use Sunrice\VisualEditor\Layout\Releases;
use Sunrice\VisualEditor\Layout\Revisions;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Layout\Versions;

final readonly class RequestLayoutReview
{
    public function __construct(private LiveLayout $live) {}

    public function handle(Scope $scope, Authenticatable $user, string $revision, ?string $name = null): void
    {
        abort_unless(Scope::writable() && $scope->designer($user), 403);
        $draft = Revisions::get($scope, $revision);
        abort_unless($draft !== null && $draft->actor === Scope::actor($user), 404);
        // A draft from before such a page was refused.
        abort_unless(Editions::single(Revisions::tree($draft, $scope)), 422, SaveLayoutDraft::mixed());
        $reviewers = array_values(array_diff($scope->reviewers, [$draft->actor]));
        abort_if($reviewers === [], 422, __('Nobody else can review this page yet. Ask your developer to add another reviewer.'));
        $active = Releases::selected($scope);
        // One that is published but not shown has to be approved again.
        abort_if($active?->revision === $revision && $this->live->now($scope, $active)['state'] !== LiveLayout::ORIGINAL, 409, __('This version is live already. Change something first, then request a review.'));
        DB::transaction(static function () use ($scope, $draft, $revision, $reviewers, $name): void {
            // Under a lock: cleaning up old copies can't take the draft away in between.
            abort_unless(Revisions::head($scope, $draft->actor, $draft->workspace)->where('revision', $revision)->lockForUpdate()->exists(), 409, __('There is a newer draft than this one. Save it, then request a review.'));

            // Stored in whole seconds, and the last one sent is the one that counts.
            $last = Versions::sent($scope, $draft->actor, $draft->workspace);
            $now = CarbonImmutable::now()->startOfSecond();
            if ($last !== null && $last->revision !== $revision && $now->lessThanOrEqualTo($last->requested_at)) {
                $now = CarbonImmutable::parse($last->requested_at)->addSecond();
            }

            // Any reviewer of the page may take it. The column names the first of them.
            $inserted = DB::table('sve_layout_reviews')->insertOrIgnore([
                'scope' => $scope->key(), 'revision' => $revision, 'reviewer' => $reviewers[0], 'requested_at' => $now, 'name' => $name,
            ]);
            if ($inserted === 0) {
                // One that was sent back, or published before, is asked for again.
                Revisions::reviews($scope)->where('revision', $revision)
                    ->where(static fn (Builder $done) => $done->whereNotNull('returned_at')
                        ->orWhereExists(static fn (Builder $release) => $release->selectRaw('1')->from('sve_layout_releases')->whereColumn('sve_layout_releases.revision', 'sve_layout_reviews.revision')))
                    ->update(['requested_at' => $now, 'returned_at' => null]);
                if ($name !== null) {
                    Revisions::mark($scope, $revision, ['name' => $name]);
                }
            }
        }, 3);
    }
}
