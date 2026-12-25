<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Support\Facades\View;
use Illuminate\Validation\ValidationException;
use Sunrice\VisualEditor\Support\SunriceBridge;

final readonly class LayoutRenderer
{
    public function __construct(private SectionRegistry $registry) {}

    /**
     * Prepare a render with one shared set of published field values.
     *
     * @param  list<array<string, mixed>>  $tree
     * @param  array<string, mixed>  $fields
     * @return array{html: string, css: string, dependencies: string}
     */
    public function render(Scope $scope, array $tree, array $fields): array
    {
        [$nodes, $digest] = $this->bound($this->registry->validate($tree, $scope->fields), $fields);
        $rules = [];
        foreach ($nodes as &$node) {
            Responsive::decorate($node, $rules);
        }
        unset($node);

        return [
            'html' => View::make('sunrice-visual-editor::layout.sections', ['nodes' => $nodes, 'types' => SectionRegistry::TYPES, 'breakpoints' => Responsive::widths(), 'deferImages' => isset($rules['base']['cover'])])->render(),
            'css' => $this->css().(array_column($nodes, 'element') === [] ? '' : file_get_contents(__DIR__.'/../../resources/css/fragment.css')).(array_column($nodes, 'version') === [] ? '' : file_get_contents(__DIR__.'/../../resources/css/library.css')).Responsive::css($rules),
            'dependencies' => $digest,
        ];
    }

    /**
     * @param  list<array<string, mixed>>  $validatedTree  a tree checked by the registry before acquiring the write lock
     * @param  array<string, mixed>  $fields
     */
    public function dependencies(array $validatedTree, array $fields): string
    {
        return $this->bound($validatedTree, $fields)[1];
    }

    /**
     * @param  list<array<string, mixed>>  $nodes
     * @param  array<string, mixed>  $fields
     * @return array{list<array<string, mixed>>, string}
     */
    private function bound(array $nodes, array $fields): array
    {
        $dependencies = [];
        $remaining = 500;
        $library = LibraryImage::ids($nodes);
        if ($library !== []) {
            if (count($library) > LibraryImage::LIMIT) {
                throw ValidationException::withMessages(['tree' => 'Use at most '.LibraryImage::LIMIT.' different images from the media library.']);
            }
            if (($fields['@library'] ?? false) === false) {
                throw ValidationException::withMessages(['tree' => 'This layout uses the media library. Ask for access to it.']);
            }
            $fields = SunriceBridge::libraryMedia($library) + $fields;
        }
        foreach ($nodes as &$node) {
            $this->bind($node, $fields, $dependencies, $remaining);
        }
        unset($node);
        ksort($dependencies);

        return [$nodes, hash('sha256', serialize($dependencies))];
    }

    /** @param array<string,mixed> $fields
     * @return array<string,array<string,mixed>>
     */
    public function images(Scope $scope, array $fields): array
    {
        $options = [];
        foreach ($scope->fields as $name => $type) {
            if ($type === 'image' && ($image = SunriceBridge::layoutImage($fields[$name] ?? null, $scope->locale)) !== null) {
                $options[$name] = $image;
            }
        }

        return $options;
    }

    /** @param array<string, mixed> $node
     * @param  array<string, mixed>  $fields
     * @param  array<array-key, mixed>  $dependencies
     */
    private function bind(array &$node, array $fields, array &$dependencies, int &$remaining): void
    {
        if (--$remaining < 0) {
            throw ValidationException::withMessages(['tree' => 'Use at most 500 layers including dynamic cards.']);
        }
        if (isset($node['fonts'])) {
            foreach (explode(',', $node['fonts']) as $family) {
                $dependencies['@font:'.$family] ??= hash('sha256', BrandAssets::css($family));
            }
        }
        if (isset($node['bindings']['image'])) {
            $node['field'] = $node['bindings']['image']['field'];
            $node['media'] = $node['bindings']['image']['id'];
            $node['alt'] = $node['bindings']['image']['alt'] ?? null;
            $node['decorative'] = $node['bindings']['image']['decorative'] ?? false;
        }
        if ($node['field'] !== null) {
            $field = $node['field'];
            $value = $dependencies[$field] ?? $fields[$field] ?? null;
            if ($node['type'] === 'image') {
                $value = $dependencies[$field] ?? SunriceBridge::layoutImage($value, $fields['@locale']);
                if ($value === null || $value['id'] !== $node['media']) {
                    if (LibraryImage::id($field) !== null) {
                        if ($fields['@library'] === 'live') {
                            // Trashed since it was published: the page stays, without this image.
                            $node['missing'] = true;

                            return;
                        }
                        throw ValidationException::withMessages(['tree' => 'An image from the media library is no longer available. Choose another.']);
                    }
                    throw ValidationException::withMessages(['tree' => 'The selected image is unavailable in the published entry.']);
                }
                $node['image'] = $value;
                foreach ($node['sources'] ?? [] as $device => $source) {
                    $key = $source['field'];
                    $picture = $key === $field ? $value : ($dependencies[$key] ?? SunriceBridge::layoutImage($fields[$key] ?? null, $fields['@locale']));
                    if ($picture === null || $picture['id'] !== $source['id'] || str_contains($picture['url'], ',')) {
                        if (LibraryImage::id($key) !== null && $fields['@library'] === 'live') {
                            continue;
                        }
                        throw ValidationException::withMessages(['tree' => 'A responsive image is unavailable.']);
                    }
                    $dependencies[$key] = $picture;
                    $node['variants'][$device] = $picture['url'];
                }
            } else {
                if (! is_string($value) || (Bindings::enabled() && (trim($value) === '' || mb_strlen($value) > 180))) {
                    throw ValidationException::withMessages(['tree' => 'A text binding is unavailable in the published entry.']);
                }
                $node['title'] = $value;
            }
            $dependencies[$field] = $value;
        }
        foreach ($node['bindings'] ?? [] as $slot => $key) {
            if ($slot === 'image') {
                continue;
            }
            $value = $fields[$key] ?? null;
            if ($slot === 'cards' && is_array($value)) {
                $node['children'] = array_map(static fn (array $row): array => $row + [
                    'type' => 'card', 'spacing' => 'normal', 'field' => null, 'children' => [],
                ], $value);
            } elseif (in_array($slot, ['title', 'label', 'caption'], true) && is_string($value) && trim($value) !== '' && mb_strlen($value) <= match ($slot) {
                'title' => 180,
                'label' => 60,
                default => 1000,
            }) {
                $node[$slot] = $value;
            } else {
                throw ValidationException::withMessages(['tree' => 'Published content changed. Reload and choose an available field or restore local content.']);
            }
            $dependencies[$key] = $value;
        }
        foreach ($node['children'] as &$child) {
            $this->bind($child, $fields, $dependencies, $remaining);
        }
    }

    public function css(): string
    {
        if (config('sunrice-visual-editor.layout.inline') === true) {
            return (string) file_get_contents(__DIR__.'/../../resources/css/layout-inline.css');
        }

        return '.sve-layout{max-width:72rem;margin:auto;overflow-wrap:anywhere}.sve-layout section,.sve-layout figure,.sve-layout article{margin:0;padding:1.5rem}.sve-layout .space-compact{padding:0.75rem}.sve-layout .space-roomy{padding:3rem 1.5rem}.sve-layout img{display:block;width:100%;height:auto}.sve-layout .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:1rem}.sve-layout .cards article{background:#edf4f2;color:#18352d}';
    }
}
