<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Carbon\CarbonImmutable;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\DB;
use Sunrice\VisualEditor\Layout\Revisions;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Layout\Versions;

final class RequestLayoutReview
{
    public function handle(Scope $scope, Authenticatable $user, string $revision, ?string $name = null): void
    {
        abort_unless(Scope::writable() && $scope->designer($user), 403);
        $draft = Revisions::get($scope, $revision);
        abort_unless($draft !== null && $draft->actor === Scope::actor($user), 404);
        $reviewers = array_values(array_diff($scope->reviewers, [$draft->actor]));
        abort_if($reviewers === [], 422, 'Nobody else can review this page yet. Ask your developer to add another reviewer.');
        DB::transaction(static function () use ($scope, $draft, $revision, $reviewers, $name): void {
            // Under a lock: cleaning up old copies can't take the draft away in between.
            abort_unless(Revisions::head($scope, $draft->actor, $draft->workspace)->where('revision', $revision)->lockForUpdate()->exists(), 409, 'Save and request review for the current draft.');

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
                // One that was sent back is asked for again.
                Revisions::reviews($scope)->where('revision', $revision)->whereNotNull('returned_at')
                    ->update(['requested_at' => $now, 'returned_at' => null]);
                if ($name !== null) {
                    Revisions::mark($scope, $revision, ['name' => $name]);
                }
            }
        }, 3);
    }
}
