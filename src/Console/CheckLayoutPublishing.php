<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Console;

use Illuminate\Console\Command;
use Sunrice\VisualEditor\Layout\Preflight;

final class CheckLayoutPublishing extends Command
{
    protected $signature = 'visual-editor:preflight';

    protected $description = 'Check whether this site is set up to publish page layouts safely. Changes nothing';

    public function handle(Preflight $preflight): int
    {
        $failed = 0;
        foreach ($preflight->run() as $name => $problems) {
            $this->components->twoColumnDetail($name, $problems === [] ? '<fg=green;options=bold>OK</>' : '<fg=red;options=bold>REFUSED</>');
            foreach ($problems as $problem) {
                $this->line('  - '.$problem);
            }
            $failed += count($problems);
        }
        if ($failed > 0) {
            $this->components->error('Not ready to publish layouts. Solve what is listed above and run this again.');

            return self::FAILURE;
        }
        $off = array_keys(array_filter([
            'SUNRICE_VISUAL_EDITOR_LAYOUT_ACTIVATION=true' => config('sunrice-visual-editor.layout_activation') !== true,
            'SUNRICE_VISUAL_EDITOR_LAYOUT_PRODUCTION=true' => config('sunrice-visual-editor.layout_production') !== true && ! app()->environment('local', 'testing', 'staging'),
        ]));
        $this->components->info($off === [] ? 'Ready. Layouts can be published on this site.'
            : 'Ready. Publishing is still switched off. To turn it on, set '.implode(' and ', $off).' and rebuild the config cache.');
        $this->line('  Whether a template prints its layout, and does not only ask for it, shows once something is published there: run visual-editor:status after the first publish of each page.');

        return self::SUCCESS;
    }
}
