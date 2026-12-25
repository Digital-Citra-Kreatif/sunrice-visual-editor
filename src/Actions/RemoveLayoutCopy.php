<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Carbon\CarbonInterface;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use stdClass;
use Sunrice\VisualEditor\Layout\CanvasProject;
use Throwable;

/** Removes one abandoned private copy: its draft, and the imported projects kept with it. */
final readonly class RemoveLayoutCopy
{
    /**
     * @param  stdClass  $head  the copy's row in sve_layout_heads as it was found
     * @param  CarbonInterface  $since  kept when anything in it was changed after this
     */
    public function handle(stdClass $head, CarbonInterface $since, bool $pretend = false): bool
    {
        return DB::transaction(static function () use ($head, $since, $pretend): bool {
            $copy = ['scope' => $head->scope, 'actor' => $head->actor, 'workspace' => $head->workspace];
            // Someone may have gone on with it since it was found. A save and a request for
            // review take this lock too, and what they wrote shows only after it was given.
            $same = static fn (): Builder => DB::table('sve_layout_heads as head')->where($copy)->where('head.revision', $head->revision);
            if (! $same()->lockForUpdate()->exists() || ! self::unused($same())->exists()) {
                return false;
            }

            // As CanvasDraft::owner() names it. Imported projects keep dates of their own.
            $owner = hash('sha256', serialize([$head->scope, $head->actor, $head->workspace]));
            $projects = array_map(static fn (int $number): string => CanvasProject::key($owner, $number), range(0, 7));
            $edits = [];
            foreach (DB::table('sve_canvas_projects')->whereIn('slot', $projects)->pluck('slot') as $slot) {
                try {
                    $edits[] = hash('sha256', $slot.CanvasProject::load($slot)['source']);
                } catch (Throwable) {
                    // Written with another application key: when it was last worked on can't be known.
                    return false;
                }
            }
            foreach (['sve_canvas_projects' => $projects, 'sve_canvas_drafts' => $edits] as $table => $slots) {
                $latest = DB::table($table)->whereIn('slot', $slots)->lockForUpdate()->pluck('updated_at')->max();
                if ($latest !== null && $since->lessThanOrEqualTo($latest)) {
                    return false;
                }
            }
            if ($pretend) {
                return true;
            }

            DB::table('sve_layout_heads')->where($copy)->delete();
            PruneLayoutDrafts::unused(DB::table('sve_layout_revisions')->where($copy))->delete();
            DB::table('sve_canvas_history')->whereIn('slot', $edits)->delete();
            DB::table('sve_canvas_drafts')->whereIn('slot', $edits)->delete();
            DB::table('sve_canvas_projects')->whereIn('slot', $projects)->delete();

            return true;
        }, 3);
    }

    /** The drafts among `sve_layout_heads as head` of which nothing was ever sent for review, approved or published. */
    public static function unused(Builder $heads): Builder
    {
        foreach (['sve_layout_reviews', 'sve_layout_approvals', 'sve_layout_releases'] as $table) {
            $heads->whereNotExists(static fn (Builder $used) => $used->selectRaw('1')->from($table)
                ->join('sve_layout_revisions as version', 'version.id', '=', $table.'.revision')
                ->whereColumn('version.scope', 'head.scope')->whereColumn('version.actor', 'head.actor')
                ->whereColumn('version.workspace', 'head.workspace'));
        }

        return $heads;
    }
}
