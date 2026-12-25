<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Removes a draft's older autosaves. Each one holds the whole page, and one
 * is written at every pause in typing. What anything else points to stays,
 * whatever its age: the draft as it is, and every version that was sent for
 * review, approved or published (so whatever is live or can be restored).
 */
final readonly class PruneLayoutDrafts
{
    /** The autosaves a draft keeps. A save that is sent again is recognised among these. */
    public const KEEP = 30;

    /** Removed at a time, so that no save waits long for it. */
    private const BATCH = 100;

    /** @return int how many were removed, or would be */
    public function handle(string $scope, string $actor, string $workspace, bool $all = false, bool $pretend = false): int
    {
        $draft = ['scope' => $scope, 'actor' => $actor, 'workspace' => $workspace];
        $older = static fn (): Builder => self::unused(DB::table('sve_layout_revisions')->where($draft));
        // Counted among those only that may go: versions in use don't use up the places of autosaves.
        if ($pretend) {
            return max(0, $older()->count() - self::KEEP);
        }
        $removed = 0;
        do {
            $ids = $older()->orderByDesc('created_at')->orderByDesc('id')->offset(self::KEEP)->limit(self::BATCH)->pluck('id')->all();
            // Asked again as they go: one may have been sent for review since.
            $gone = $ids === [] ? 0 : self::unused(DB::table('sve_layout_revisions')->whereIn('id', $ids))->delete();
            $removed += $gone;
        } while ($all && $gone > 0);

        return $removed;
    }

    /** The revisions among these that no draft, review, approval or release points to. */
    public static function unused(Builder $revisions): Builder
    {
        foreach (['sve_layout_heads', 'sve_layout_reviews', 'sve_layout_approvals', 'sve_layout_releases'] as $table) {
            $revisions->whereNotExists(static fn (Builder $query) => $query->selectRaw('1')->from($table)->whereColumn($table.'.revision', 'sve_layout_revisions.id'));
        }

        return $revisions;
    }
}
