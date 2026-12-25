<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Illuminate\Support\Facades\DB;
use stdClass;
use Sunrice\VisualEditor\Layout\CanvasProject;
use Throwable;

/** Removes one abandoned private copy: its draft, and the imported projects kept with it. */
final readonly class RemoveLayoutCopy
{
    /** @param stdClass $head the copy's row in sve_layout_heads as it was found to be abandoned */
    public function handle(stdClass $head): bool
    {
        return DB::transaction(static function () use ($head): bool {
            $copy = ['scope' => $head->scope, 'actor' => $head->actor, 'workspace' => $head->workspace];
            // Not when someone went on with it in the meantime.
            if (DB::table('sve_layout_heads')->where($copy)->where('revision', $head->revision)->delete() !== 1) {
                return false;
            }
            PruneLayoutDrafts::unused(DB::table('sve_layout_revisions')->where($copy))->delete();

            // As CanvasDraft::owner() names it.
            $owner = hash('sha256', serialize([$head->scope, $head->actor, $head->workspace]));
            foreach (range(0, 7) as $number) {
                $slot = CanvasProject::key($owner, $number);
                try {
                    $edits = hash('sha256', $slot.CanvasProject::load($slot)['source']);
                    DB::table('sve_canvas_history')->where('slot', $edits)->delete();
                    DB::table('sve_canvas_drafts')->where('slot', $edits)->delete();
                } catch (Throwable) {
                    // No project there, or one written with another application key.
                }
                DB::table('sve_canvas_projects')->where('slot', $slot)->delete();
            }

            return true;
        }, 3);
    }
}
