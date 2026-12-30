<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Carbon\CarbonImmutable;
use Illuminate\Contracts\Auth\Authenticatable;
use Sunrice\VisualEditor\Layout\Releases;
use Sunrice\VisualEditor\Layout\Revisions;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Layout\Versions;

/** A reviewer asks for changes: the version goes back to its designer with a note, and any approval of it is gone. */
final class ReturnLayoutRevision
{
    public function handle(Scope $scope, Authenticatable $user, string $revision, string $note): CarbonImmutable
    {
        $started = hrtime(true);
        abort_unless(Scope::writable() && $scope->reviewer($user), 403);
        $actor = Scope::actor($user);
        $draft = Revisions::get($scope, $revision);
        abort_if($draft === null, 404);

        return Releases::alone($scope, function () use ($scope, $actor, $draft, $note, $started): CarbonImmutable {
            // Alone, so that a version is either published or sent back.
            $review = Revisions::reviews($scope)->where('revision', $draft->id)->lockForUpdate()->first();
            abort_if($review === null, 404);
            abort_if($draft->actor === $actor, 403);
            abort_if(Releases::all($scope)->where('revision', $draft->id)->exists(), 409,
                __('This version has been published, so it can’t be sent back. Ask the designer for a new version instead.'));
            if ($review->returned_at !== null) {
                // The first to send it back is heard: a second note would take the place of theirs.
                abort_if($review->note !== $note, 409, __('Another reviewer has already sent this version back. Reload the page to read their note.'));

                return CarbonImmutable::parse($review->returned_at);
            }
            // The designer looks at the last version they sent. A note on an older one would reach nobody.
            abort_if(Versions::sent($scope, $draft->actor, $draft->workspace)?->revision !== $draft->id, 409,
                __('The designer has sent a newer version for review since. Reload the page and ask for changes on that one.'));

            $now = CarbonImmutable::now();
            Revisions::mark($scope, $draft->id, ['note' => $note, 'returned_at' => $now]);
            Releases::approvals($scope)->where('revision', $draft->id)->delete();
            Releases::record($scope, $actor, 'return', $draft->id, null, null, $started);

            return $now;
        });
    }
}
