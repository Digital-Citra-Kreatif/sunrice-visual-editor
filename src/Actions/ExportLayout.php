<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Illuminate\Support\Carbon;
use RuntimeException;
use Sunrice\VisualEditor\Layout\BrandAssets;
use Sunrice\VisualEditor\Layout\LayoutFile;
use Sunrice\VisualEditor\Layout\LayoutRenderer;
use Sunrice\VisualEditor\Layout\LibraryImage;
use Sunrice\VisualEditor\Layout\LiveLayout;
use Sunrice\VisualEditor\Layout\Releases;
use Sunrice\VisualEditor\Layout\Revisions;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Layout\SectionRegistry;
use Sunrice\VisualEditor\Support\SunriceBridge;

/** Writes the layout visitors of a page get to a signed file, for ReceiveLayout on another site. */
final readonly class ExportLayout
{
    public function __construct(private LiveLayout $live, private LayoutRenderer $renderer) {}

    /** @return int how many pictures are in it */
    public function handle(Scope $scope, string $path): int
    {
        $release = Releases::selected($scope) ?? throw new RuntimeException('No layout is published on '.$scope->path.'. Publish it here first: only published work can be taken to another site.');
        $shown = $this->live->now($scope, $release);
        if ($shown['state'] !== LiveLayout::SHOWN) {
            throw new RuntimeException('Visitors of '.$scope->path.' do not get the layout as it was published. '.implode(' ', $shown['notes']));
        }
        $fields = SunriceBridge::visitorLayoutFields($scope) ?? throw new RuntimeException($scope->path.' is not published in the CMS any more.');
        // A field may have another picture since: what was written about the first one stays here.
        $tree = $this->renderer->follow(Revisions::tree(Revisions::get($scope, $release->revision), $scope), $fields);
        $pictures = [];
        foreach (SunriceBridge::libraryMedia(LibraryImage::ids($tree)) as $media) {
            $pictures[] = ['id' => (int) $media->id, 'filename' => $media->filename, 'title' => $media->title, 'alt' => $media->alt, 'shown' => $media->altIn($scope->locale),
                'sha256' => hash('sha256', SunriceBridge::layoutImageBytes($media))];
        }
        $own = [];
        foreach (LibraryImage::fields($tree) as $field) {
            $own[$field] = hash('sha256', SunriceBridge::layoutImageBytes($fields[$field] ?? null));
        }
        $fonts = array_values(array_filter(BrandAssets::faces(), static fn (array $face): bool => in_array($face['family'], BrandAssets::families($tree), true)));

        LayoutFile::write($path, [
            'schema' => SectionRegistry::VERSION, 'host' => $scope->host, 'path' => $scope->path, 'locale' => $scope->locale,
            'release' => $release->id, 'name' => Revisions::reviews($scope)->where('revision', $release->revision)->value('name'), 'published' => Carbon::parse($release->created_at)->toIso8601String(), 'imported' => str_starts_with((string) $release->workspace, 'f5ed1700-'),
            'tree' => $tree, 'fields' => (object) $own, 'fonts' => $fonts, 'pictures' => $pictures,
        ], static fn (int $id): string => SunriceBridge::layoutImageBytes(SunriceBridge::libraryMedia([$id])['@media/'.$id] ?? null));

        return count($pictures);
    }
}
