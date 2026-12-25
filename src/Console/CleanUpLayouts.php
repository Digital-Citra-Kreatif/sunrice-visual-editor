<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Console;

use Carbon\CarbonInterface;
use Illuminate\Console\Command;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use Sunrice\VisualEditor\Actions\PruneLayoutDrafts;
use Sunrice\VisualEditor\Actions\RemoveLayoutCopy;

final class CleanUpLayouts extends Command
{
    protected $signature = 'visual-editor:clean-up
        {--copies= : Also remove private copies nobody changed for this many days (30 or more)}
        {--dry-run : Say what would be removed, and remove nothing}';

    protected $description = 'Remove older autosaves of page layouts. What is live, published before, approved or sent for review always stays';

    public function handle(PruneLayoutDrafts $prune, RemoveLayoutCopy $remove): int
    {
        $days = $this->option('copies');
        if ($days !== null && (! ctype_digit((string) $days) || (int) $days < 30)) {
            $this->components->error('Give --copies as a number of days, 30 or more.');

            return self::INVALID;
        }
        $pretend = (bool) $this->option('dry-run');
        $copies = $autosaves = 0;
        if ($days !== null) {
            $since = now()->subDays((int) $days);
            foreach ($this->abandoned($since)->get(['head.*']) as $head) {
                $copies += $remove->handle($head, $since, $pretend) ? 1 : 0;
            }
        }
        foreach (DB::table('sve_layout_heads')->orderBy('scope')->orderBy('actor')->orderBy('workspace')->get(['scope', 'actor', 'workspace']) as $draft) {
            $autosaves += $prune->handle($draft->scope, $draft->actor, $draft->workspace, all: true, pretend: $pretend);
        }
        $verb = $pretend ? 'Would remove' : 'Removed';
        $this->components->info($verb.' '.$autosaves.' older autosaves'.($days === null ? '.' : ' and '.$copies.' private copies.'));

        return self::SUCCESS;
    }

    /**
     * Copies untouched for so long, of which nothing was ever sent for review
     * or published, except the draft each person worked on last on that page.
     */
    private function abandoned(CarbonInterface $since): Builder
    {
        $query = DB::table('sve_layout_heads as head')->join('sve_layout_revisions as latest', 'latest.id', '=', 'head.revision')
            ->where('head.workspace', '<>', 'main')
            ->where('latest.created_at', '<', $since->toDateTimeString())
            ->whereExists(static fn (Builder $later) => $later->selectRaw('1')->from('sve_layout_heads as other')
                ->join('sve_layout_revisions as newer', 'newer.id', '=', 'other.revision')
                ->whereColumn('other.scope', 'head.scope')->whereColumn('other.actor', 'head.actor')
                ->whereColumn('newer.created_at', '>', 'latest.created_at'));

        return RemoveLayoutCopy::unused($query);
    }
}
