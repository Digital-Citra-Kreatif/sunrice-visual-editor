<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Console;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Sunrice\VisualEditor\Layout\LiveLayout;
use Sunrice\VisualEditor\Layout\Preflight;
use Sunrice\VisualEditor\Layout\Releases;
use Sunrice\VisualEditor\Layout\Scope;
use Symfony\Component\Console\Formatter\OutputFormatter;
use Throwable;

final class ShowLayoutStatus extends Command
{
    protected $signature = 'visual-editor:status {--json : For a monitor}';

    protected $description = 'What visitors get of each published page layout. Ends with an error when that is not what was published';

    public function handle(LiveLayout $live, Preflight $preflight): int
    {
        $request = Preflight::request();
        $scopes = Scope::all($request);
        $pages = array_map(fn (Scope $scope): array => $this->page($live, $preflight, $scope), $scopes);
        foreach (Preflight::settings() as $index => $problem) {
            $values = Scope::configured()[$index];
            $scope = Scope::make($values, $request->getHost());
            // One that is complete is in the way of another page at that address, or for that translation.
            $row = $scope === null ? null : array_find_key($pages, static fn (array $page): bool => $page['path'] === $scope->path);
            if ($row !== null) {
                $pages[$row]['healthy'] = false;
                $pages[$row]['notes'][] = $problem;
            } else {
                $pages[] = ['path' => is_string($values['path'] ?? null) ? $values['path'] : '', 'locale' => is_string($values['locale'] ?? null) ? $values['locale'] : '', 'state' => LiveLayout::ORIGINAL,
                    'healthy' => false, 'release' => null, 'published' => null, 'notes' => [$problem]];
            }
        }
        $lost = $this->lost($scopes);
        // A page taken out on purpose leaves its layout behind. One whose settings changed does too, and then has none itself.
        $healthy = array_filter($pages, static fn (array $page): bool => ! $page['healthy']) === []
            && ($lost === 0 || ($pages !== [] && ! in_array('not published', array_column($pages, 'state'), true)));
        if ($this->option('json')) {
            $this->line((string) json_encode(['healthy' => $healthy, 'pages' => $pages, 'lost' => $lost], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));

            return $healthy ? self::SUCCESS : self::FAILURE;
        }
        if ($pages === []) {
            $this->components->warn('No page is set up for layouts.');
        } else {
            $this->table(['Page', 'Language', 'Visitors get', 'Published', 'Why'], array_map(static fn (array $page): array => [
                $page['path'], $page['locale'], $page['state'], $page['published'] ?? '–',
                // The texts of the site are in there, and none of them may be read as colours.
                OutputFormatter::escape(implode("\n", $page['notes'])),
            ], $pages));
        }
        if ($lost > 0) {
            $this->components->warn('Published layouts that belong to no page in `layout` any more: '.$lost.'. When the site, host, address, language, template or translation of a page was changed there, change it back, or publish its layout again. When a page was taken out on purpose, put its settings back, restore the original page, and take it out after that.');
        }

        return $healthy ? self::SUCCESS : self::FAILURE;
    }

    /** @param list<Scope> $scopes */
    private function lost(array $scopes): int
    {
        try {
            return DB::table('sve_layout_active')->whereNotNull('release')->whereNotIn('scope', array_map(static fn (Scope $scope): string => $scope->key(), $scopes))->count();
        } catch (Throwable) {
            // Then no page can be read either, and each says so.
            return 0;
        }
    }

    /** @return array{path: string, locale: string, state: string, healthy: bool, release: ?string, published: ?string, notes: list<string>} */
    private function page(LiveLayout $live, Preflight $preflight, Scope $scope): array
    {
        $page = ['path' => $scope->path, 'locale' => $scope->locale];
        try {
            $release = Releases::selected($scope);
            $told = Releases::settle($scope);
            $shown = $release === null ? null : $live->now($scope, $release);
            $notes = $shown['notes'] ?? [];
            // What the layout is worth is no use to a page that doesn't print it.
            $missing = ($shown['state'] ?? LiveLayout::ORIGINAL) === LiveLayout::ORIGINAL ? null : $preflight->slot($scope);
            if ($missing !== null) {
                $shown['state'] = LiveLayout::ORIGINAL;
                $notes[] = $missing;
            }
            if (($shown['stored'] ?? true) === false) {
                $notes[] = $release->html === null
                    ? 'It was published before the visual editor kept a copy of each page, so an update of the package can change its look. Publish a new version of the page to keep its look.'
                    : 'The copy that was kept of it can’t be used, so an update of the package can change its look. If APP_KEY was changed, put the earlier key in APP_PREVIOUS_KEYS. Otherwise publish a new version of the page.';
            }
            if (! $told) {
                $notes[] = 'The page cache can’t be reached. Visitors may see an earlier version.';
            }

            return $page + [
                // Nothing published is as it should be: the page the developer built.
                'state' => $shown['state'] ?? 'not published', 'healthy' => $told && ($shown === null || $shown['state'] === LiveLayout::SHOWN),
                'release' => $release?->id, 'published' => $release?->created_at, 'notes' => $notes,
            ];
        } catch (Throwable $failure) {
            return $page + ['state' => LiveLayout::ORIGINAL, 'healthy' => false, 'release' => null, 'published' => null, 'notes' => ['The published layout can’t be read ('.$failure::class.').']];
        }
    }
}
