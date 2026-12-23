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

    /** @return list<array<string, mixed>> */
    public static function tree(?stdClass $revision, Scope $scope): array
    {
        if ($revision === null) {
            return $scope->initial;
        }
        abort_unless($revision->digest === hash('sha256', $revision->tree), 409, 'Stored layout content changed. Restore a verified revision.');

        return json_decode($revision->tree, true, flags: JSON_THROW_ON_ERROR);
    }

    /** @return array<string, mixed> */
    public static function describe(?stdClass $revision, Scope $scope): array
    {
        return [
            'id' => $revision?->id,
            'parent' => $revision?->parent,
            'savedAt' => $revision?->created_at,
            'tree' => self::tree($revision, $scope),
        ];
    }
}
