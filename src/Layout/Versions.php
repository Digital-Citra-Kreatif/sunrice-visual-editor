<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Closure;
use Illuminate\Support\Facades\DB;
use stdClass;
use Sunrice\VisualEditor\Support\Access;

/** What people call the versions of a page: their name, who made them and when, and what a reviewer said. */
final class Versions
{
    /** Characters a name may have. */
    public const NAME = 80;

    /** A name on one line, or null for none. */
    public static function name(string $name): ?string
    {
        $name = trim((string) preg_replace('/[\p{C}\s]+/u', ' ', $name));

        return $name === '' ? null : $name;
    }

    /**
     * @param  array<int, string|null>  $ids
     * @param  Closure(string): string  $time
     * @param  Closure(string): string  $person
     * @return array<string, array{savedAt: string, by: string, name: ?string, published: bool, returned: ?array{at: string, note: string}, origin: ?array{host: string, at: string}}>
     */
    public static function describe(Scope $scope, array $ids, Closure $time, Closure $person): array
    {
        $ids = array_values(array_unique(array_filter($ids)));
        if ($ids === []) {
            return [];
        }
        $reviews = Revisions::reviews($scope)->whereIn('revision', $ids)->get(['revision', 'name', 'note', 'returned_at'])->keyBy('revision');
        $published = Releases::all($scope)->whereIn('revision', $ids)->distinct()->pluck('revision')->flip();

        return Revisions::all($scope)->whereIn('id', $ids)->get(['id', 'actor', 'created_at', 'origin', 'origin_published_at'])->mapWithKeys(static function (stdClass $revision) use ($reviews, $published, $time, $person): array {
            $review = $reviews->get($revision->id);

            return [$revision->id => [
                'savedAt' => $time($revision->created_at), 'by' => $person($revision->actor), 'name' => $review?->name,
                'published' => $published->has($revision->id),
                'returned' => $review?->returned_at === null ? null : ['at' => $time($review->returned_at), 'note' => (string) $review->note],
                // Made on another copy of the site: which, and when it was published there.
                'origin' => $revision->origin === null ? null : ['host' => $revision->origin, 'at' => $time($revision->origin_published_at)],
            ]];
        })->all();
    }

    /** The version a designer has to change: the last one they sent for review, if it came back. */
    public static function returned(Scope $scope, string $actor, string $workspace): ?string
    {
        $last = self::sent($scope, $actor, $workspace);

        return $last?->returned_at === null ? null : $last->revision;
    }

    /** The last version a designer sent for review from one of their drafts. */
    public static function sent(Scope $scope, string $actor, string $workspace): ?stdClass
    {
        return DB::table('sve_layout_reviews as review')
            ->join('sve_layout_revisions as revision', 'revision.id', '=', 'review.revision')
            ->where(['review.scope' => $scope->key(), 'revision.scope' => $scope->key(), 'revision.actor' => $actor, 'revision.workspace' => $workspace])
            ->orderByDesc('review.requested_at')->orderByDesc('revision.created_at')
            ->first(['review.revision', 'review.returned_at', 'review.requested_at']);
    }

    /** @return Closure(string): string the name of an account, looked up once */
    public static function people(): Closure
    {
        $known = [];

        return static function (string $actor) use (&$known): string {
            return $known[$actor] ??= Access::name($actor);
        };
    }
}
