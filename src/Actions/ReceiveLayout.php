<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Closure;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Sunrice\VisualEditor\Layout\BrandAssets;
use Sunrice\VisualEditor\Layout\Editions;
use Sunrice\VisualEditor\Layout\ImportRelease;
use Sunrice\VisualEditor\Layout\LayoutFile;
use Sunrice\VisualEditor\Layout\LayoutRenderer;
use Sunrice\VisualEditor\Layout\LibraryImage;
use Sunrice\VisualEditor\Layout\Releases;
use Sunrice\VisualEditor\Layout\Responsive;
use Sunrice\VisualEditor\Layout\Revisions;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Layout\SectionRegistry;
use Sunrice\VisualEditor\Layout\Versions;
use Sunrice\VisualEditor\Support\SunriceBridge;

/**
 * Stores a layout that was published on another copy of the site as a draft
 * of one of this page's designers, and asks for its review. It passes the
 * checks of any saved draft, and is approved and published here like one.
 */
final readonly class ReceiveLayout
{
    public function __construct(private SectionRegistry $registry, private LayoutRenderer $renderer, private SaveLayoutDraft $save, private RequestLayoutReview $review) {}

    /**
     * @param  list<Scope>  $scopes  the pages of this site
     * @return array{page: string, revision: string, published: string, stored: bool, pictures: int, notes: list<string>}
     */
    public function handle(array $scopes, Authenticatable $user, string $path): array
    {
        $result = null;
        LayoutFile::read($path, function (array $layout, Closure $picture) use ($scopes, $user, &$result): void {
            // All of it, the pictures too, or nothing.
            $result = DB::transaction(fn (): array => $this->store($scopes, $user, $layout, $picture));
        });

        return $result;
    }

    /**
     * @param  list<Scope>  $scopes
     * @param  array<string, mixed>  $layout
     * @param  Closure(array{sha256: string, ...}): string  $picture
     * @return array{page: string, revision: string, published: string, stored: bool, pictures: int, notes: list<string>}
     */
    private function store(array $scopes, Authenticatable $user, array $layout, Closure $picture): array
    {
        $started = hrtime(true);
        $scope = array_find($scopes, static fn (Scope $page): bool => $page->path === $layout['path'] && $page->locale === $layout['locale'])
            ?? throw new RuntimeException('The layout is of '.$layout['path'].' ('.$layout['locale'].'), which is not set up for layouts on this site. Add it under `layout` in config/sunrice-visual-editor.php.');
        if (! $scope->designer($user)) {
            throw new RuntimeException('That person is not a designer of '.$scope->path.' on this site, or is missing the layout permission.');
        }
        $actor = Scope::actor($user);
        // The same for the same file, so that receiving it again changes nothing.
        $operation = substr_replace(substr_replace(implode('-', sscanf(hash('sha256', serialize($layout)), '%8s%4s%4s%4s%12s')), '4', 14, 1), 'a', 19, 1);
        $known = Revisions::all($scope)->where(['actor' => $actor, 'operation' => $operation])->value('id');
        if ($known !== null) {
            $used = LibraryImage::ids(Revisions::tree(Revisions::get($scope, $known), $scope));
            $there = array_filter(SunriceBridge::libraryMedia($used), static fn (mixed $media): bool => SunriceBridge::layoutImage($media, $scope->locale) !== null);
            if (count($there) < count($used)) {
                throw new RuntimeException('This file was received before, but '.(count($used) - count($there)).' of its pictures were removed from the media library since. Restore them from the trash of the media library, or publish the page on the other site again and export the new version.');
            }

            return ['page' => $scope->path, 'revision' => $known, 'published' => $layout['published'], 'stored' => false, 'pictures' => 0, 'notes' => []];
        }
        if ($layout['schema'] !== SectionRegistry::VERSION) {
            throw new RuntimeException('The file was made with another version of the visual editor. Install the same version on both sites and export the page again.');
        }
        $this->ready($scope, $layout);
        // What it is made of, before anything is added to the media library.
        $tree = $this->registry->validate($layout['tree'], $scope->fields);
        if (! Editions::single($tree)) {
            throw new RuntimeException(SaveLayoutDraft::mixed());
        }
        // Each file has a copy of its own, two of the same release too.
        $workspace = Revisions::workspace($scope, $actor, (object) ['id' => $operation, 'workspace' => $layout['imported'] ? 'f5ed1700-' : '']);
        if (! ImportRelease::permits($workspace, $tree)) {
            throw new RuntimeException('The layout has sections that can’t be published on this site.');
        }

        if (array_diff(LibraryImage::ids($tree), array_column($layout['pictures'], 'id')) !== []) {
            throw new RuntimeException(LayoutFile::MALFORMED);
        }

        $notes = $ids = [];
        $added = 0;
        foreach ($layout['pictures'] as $item) {
            $bytes = $picture($item);
            [$ids[$item['id']], $new] = SunriceBridge::receiveLayoutImage($bytes, $item, $actor);
            $added += (int) $new;
        }
        $published = SunriceBridge::layoutFields($scope, $user) ?? throw new RuntimeException($scope->path.' is not published in the CMS of this site, or that person may not view it.');
        $same = [];
        foreach ($layout['fields'] as $field => $hash) {
            $here = SunriceBridge::layoutImage($published[$field] ?? null, $scope->locale)
                ?? throw new RuntimeException('The picture field “'.$field.'” is empty on this site’s '.$scope->path.'. Fill it in the CMS and publish the entry, then try again.');
            if (hash('sha256', SunriceBridge::layoutImageBytes($published[$field])) === $hash) {
                $same[$field] = $here['id'];
            } else {
                $notes[] = 'The picture in “'.$field.'” is another one on this site. The page shows this site’s, with its own description.';
            }
        }
        // A picture is named by this site's IDs. What was written about one stays with it.
        $tree = LibraryImage::renumber($tree, $ids, $same);
        [$tree, $long] = $this->describe($scope, $tree, $layout['pictures'], $ids);
        foreach ($long as $filename) {
            $notes[] = 'The picture '.$filename.' has another description in the media library of this site, and the layout can’t keep the one it came with. Check it in the media library.';
        }
        $tree = $this->renderer->follow($tree, $published);

        // It replaces an earlier version from there. What was published on this site since is not in it, and who publishes is told.
        $live = Releases::selected($scope);
        $came = Carbon::parse($layout['published'])->setTimezone(config('app.timezone'))->startOfSecond();
        $received = $live !== null && Releases::audit($scope)->where(['action' => 'receive', 'revision' => $live->revision])->exists();
        $there = $received ? Revisions::get($scope, $live->revision) : null;
        $before = $there?->origin_published_at;
        $elsewhere = $before !== null && $there->origin !== $layout['host'];
        // Files may arrive in another order than their versions were published in, and from more than one copy of the site.
        $replaces = $live === null || ($before !== null && ! $elsewhere && $came->greaterThanOrEqualTo(Carbon::parse($before)));
        if ($received && ! $replaces) {
            // To the second where the minute is the same.
            $times = array_map(static fn (string $format): array => [$came->format($format), Carbon::parse($before)->format($format)], ['j F Y, H:i', 'j F Y, H:i:s']);
            [$mine, $that] = $times[(int) ($times[0][0] === $times[0][1])];
            $notes[] = match (true) {
                $before === null => 'The page that is live also came in a file, and it is not known when that version was published on the other site: this one may be older. Compare the two before publishing it.',
                $elsewhere => 'The page that is live came from '.$there->origin.' and this version comes from '.$layout['host'].', so it may not have what was changed there. Compare the two before publishing it.',
                default => 'This version is OLDER than the page that is live: it was published on the other site on '.$mine.', and the live one on '.$that.'. Publishing it takes the page back. Compare the two first.',
            };
        } elseif (! $replaces) {
            $notes[] = 'The page that is live was changed on this site, and this version doesn’t have those changes. Compare the two before publishing it.';
        }
        $saved = $this->save->handle($scope, $user, $workspace, null, $operation, $tree, null, $replaces ? $live?->id : null, received: ['origin' => $layout['host'], 'origin_published_at' => $came]);
        if (isset($saved['conflict'])) {
            throw new RuntimeException('This file is being received by someone else too. Nothing was stored; try again.');
        }
        $revision = $saved['revision']['id'];
        $this->review->handle($scope, $user, $revision, Versions::name(mb_substr($layout['name'] ?? '', 0, Versions::NAME)));
        Releases::record($scope, $actor, 'receive', $revision, null, null, $started);
        if (str_contains(json_encode($tree, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES), 'https://'.$layout['host']) && $layout['host'] !== $scope->host) {
            $notes[] = 'Some links lead to '.$layout['host'].', the site it came from. Correct them there and export the page again.';
        }

        return ['page' => $scope->path, 'revision' => $revision, 'published' => $layout['published'], 'stored' => true, 'pictures' => $added, 'notes' => $notes];
    }

    /**
     * Keeps what visitors were told about each library picture where this site's
     * library says something else, or nothing.
     *
     * @param  list<array<string, mixed>>  $tree  with this site's IDs
     * @param  list<array<string, mixed>>  $pictures
     * @param  array<int, int>  $ids
     * @return array{list<array<string, mixed>>, list<string>} the layout, and the pictures it can't be kept for
     */
    private function describe(Scope $scope, array $tree, array $pictures, array $ids): array
    {
        $library = SunriceBridge::libraryMedia(array_values($ids));
        $texts = $long = [];
        foreach ($pictures as $item) {
            $field = '@media/'.$ids[$item['id']];
            $text = $item['shown'] ?? '';
            if ($text === ($library[$field]->altIn($scope->locale) ?? '')) {
                continue;
            }
            if (config('sunrice-visual-editor.layout.inline') !== true || mb_strlen($text) > Responsive::ALT) {
                $long[] = $item['filename'];
            } else {
                $texts[$field] = $text;
            }
        }
        $walk = static function (array $nodes) use (&$walk, $texts): array {
            foreach ($nodes as &$node) {
                if ($node['type'] === 'image' && isset($texts[$node['field']]) && ! isset($node['alt']) && ! ($node['decorative'] ?? false)) {
                    $node['alt'] = $texts[$node['field']];
                }
                $node['children'] = $walk($node['children']);
            }

            return $nodes;
        };

        return [$walk($tree), $long];
    }

    /**
     * What the page needs from this site and a file can't bring.
     *
     * @param  array<string, mixed>  $layout
     */
    private function ready(Scope $scope, array $layout): void
    {
        if ($layout['imported'] && ! LayoutFile::receives()) {
            throw new RuntimeException('This is an imported page. To show those on this site, set SUNRICE_VISUAL_EDITOR_LAYOUT_RECEIVE=true and `layout.inline` to true.');
        }
        $missing = array_diff([...LibraryImage::fields($layout['tree']), ...LibraryImage::texts($layout['tree'])], array_keys($scope->fields));
        if ($missing !== []) {
            throw new RuntimeException('The layout uses fields that are not set up on this site: '.implode(', ', $missing).'. Add them to `layout.fields`.');
        }
        // The same file under another name or weight is not the font the layout asks for.
        $key = static fn (array $face): string => $face['family'].' '.$face['weight'].' '.$face['sha256'];
        $here = array_map($key, BrandAssets::faces());
        foreach ($layout['fonts'] as $face) {
            if (! in_array($key($face), $here, true) || ! BrandAssets::served($face)) {
                throw new RuntimeException('The font “'.$face['family'].'” ('.$face['weight'].') is missing on this site. Copy public/sve-fonts/'.$face['sha256'].'.woff2 and its entry in `layout.fonts` from the other site.');
            }
        }
    }
}
