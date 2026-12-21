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
        abort_if($draft->actor === $scope->reviewer, 422, 'Assign a different reviewer.');
        abort_unless(Revisions::head($scope, $draft->actor, $draft->workspace)->where('revision', $revision)->exists(), 409, 'Save and request review for the current draft.');

        $assignment = ['reviewer' => $scope->reviewer, 'requested_at' => now()];
        $inserted = DB::table('sve_layout_reviews')->insertOrIgnore([
            'scope' => $scope->key(), 'revision' => $revision, ...$assignment,
        ]);
        if ($inserted === 0) {
            Revisions::reviews($scope)->where('revision', $revision)
                ->where('reviewer', '<>', $scope->reviewer)
                ->update($assignment);
        }
    }
}
