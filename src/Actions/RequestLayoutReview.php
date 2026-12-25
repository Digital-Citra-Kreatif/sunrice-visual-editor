<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\DB;
use Sunrice\VisualEditor\Layout\Revisions;
use Sunrice\VisualEditor\Layout\Scope;

final class RequestLayoutReview
{
    public function handle(Scope $scope, Authenticatable $user, string $revision): void
    {
        abort_unless(Scope::writable() && $scope->designer($user), 403);
        $draft = Revisions::get($scope, $revision);
        abort_unless($draft !== null && $draft->actor === Scope::actor($user), 404);
        $reviewers = array_values(array_diff($scope->reviewers, [$draft->actor]));
        abort_if($reviewers === [], 422, 'Nobody else can review this page yet. Ask your developer to add another reviewer.');
        DB::transaction(static function () use ($scope, $draft, $revision, $reviewers): void {
            // Under a lock: cleaning up old copies can't take the draft away in between.
            abort_unless(Revisions::head($scope, $draft->actor, $draft->workspace)->where('revision', $revision)->lockForUpdate()->exists(), 409, 'Save and request review for the current draft.');

            // Any reviewer of the page may take it. The column names the first of them.
            DB::table('sve_layout_reviews')->insertOrIgnore([
                'scope' => $scope->key(), 'revision' => $revision, 'reviewer' => $reviewers[0], 'requested_at' => now(),
            ]);
        }, 3);
    }
}
