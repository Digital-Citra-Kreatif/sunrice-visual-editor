<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use stdClass;

final class Revisions
{
    public static function head(Scope $scope, string $actor, string $workspace): Builder
    {
        return DB::table('sve_layout_heads')->where(['scope' => $scope->key(), 'actor' => $actor, 'workspace' => $workspace]);
    }

    public static function all(Scope $scope): Builder
    {
        return DB::table('sve_layout_revisions')->where('scope', $scope->key());
    }

    public static function get(Scope $scope, ?string $id): ?stdClass
    {
        return $id === null ? null : self::all($scope)->where('id', $id)->first();
    }

    public static function reviews(Scope $scope): Builder
    {
        return DB::table('sve_layout_reviews')->where('scope', $scope->key());
    }

    /**
     * The versions waiting for one of the page's reviewers, newest first: other people's.
     *
     * @return list<string>
     */
    public static function requested(Scope $scope, string $reviewer): array
    {
        return self::reviews($scope)->whereIn('revision', self::all($scope)->where('actor', '<>', $reviewer)->select('id'))
            ->latest('requested_at')->limit(50)->pluck('revision')->all();
    }

    /** @return list<array<string, mixed>> */
    public static function tree(?stdClass $revision, Scope $scope): array
    {
        if ($revision === null) {
            return $scope->initial;
        }
        abort_unless($revision->digest === hash('sha256', $revision->tree), 409, 'Stored layout content changed. Restore a verified revision.');

        return json_decode($revision->tree, true, flags: JSON_THROW_ON_ERROR);
    }

    /**
     * Where a person goes on with a release that can't be opened in their main
     * draft: imported pages and layouts of sections don't mix.
     */
    public static function workspace(Scope $scope, string $actor, stdClass $release): string
    {
        $hash = hash('sha256', serialize([$scope->key(), $actor, $release->id]));
        $import = str_starts_with((string) $release->workspace, 'f5ed1700-');

        return implode('-', [$import ? 'f5ed1700' : substr($hash, 0, 8), substr($hash, 8, 4), '4'.substr($hash, 12, 3), 'a'.substr($hash, 15, 3), substr($hash, 18, 12)]);
    }

    /** @return array<string, mixed> */
    public static function describe(?stdClass $revision, Scope $scope): array
    {
        return [
            'id' => $revision?->id,
            'parent' => $revision?->parent,
            'savedAt' => $revision?->created_at,
            'release' => $revision?->release,
            'tree' => self::tree($revision, $scope),
        ];
    }
}
