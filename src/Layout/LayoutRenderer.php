<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Support\Facades\View;
use Illuminate\Validation\ValidationException;
use Sunrice\VisualEditor\Support\SunriceBridge;

final readonly class LayoutRenderer
{
    /*
     * How a layout is held to the content of its page, under '@content' in the
     * fields it is drawn with. Without it a picture has to be the very one that
     * was chosen: what a save asks for.
     */

    /** A saved draft: a field's picture is the one the field has now, and has to be there. */
    public const FOLLOW = 'follow';

    /** The public page: the same, and what is gone is left out. The rest of the page stays. */
    public const LIVE = 'live';

    public function __construct(private SectionRegistry $registry) {}

    /**
     * Prepare a render with one shared set of published field values.
     *
     * @param  list<array<string, mixed>>  $tree
     * @param  array<string, mixed>  $fields
     * @return array{html: string, css: string, dependencies: string, content: array<string, mixed>, notes: list<array{gone: bool, message: string}>}
     */
    public function render(Scope $scope, array $tree, array $fields): array
    {
        [$nodes, $content, $notes] = $this->bound($this->registry->validate($tree, $scope->fields), $fields);
        $rules = [];
        foreach ($nodes as &$node) {
            Responsive::decorate($node, $rules);
        }
        unset($node);

        return [
            'html' => View::make('sunrice-visual-editor::layout.sections', ['nodes' => $nodes, 'types' => SectionRegistry::TYPES, 'breakpoints' => Responsive::widths(), 'deferImages' => isset($rules['base']['cover'])])->render(),
            'css' => $this->css().(array_column($nodes, 'element') === [] ? '' : file_get_contents(__DIR__.'/../../resources/css/fragment.css')).(array_column($nodes, 'version') === [] ? '' : file_get_contents(__DIR__.'/../../resources/css/library.css')).Responsive::css($rules),
            'dependencies' => self::digest($content),
            'content' => $content,
            'notes' => $notes,
        ];
    }

    /**
     * @param  list<array<string, mixed>>  $validatedTree  a tree checked by the registry before acquiring the write lock
     * @param  array<string, mixed>  $fields
     */
    public function dependencies(array $validatedTree, array $fields): string
    {
        return self::digest($this->bound($validatedTree, $fields)[1]);
    }

    /**
     * Whether what a release was published with is still what its page has.
     *
     * @param  array<string, mixed>  $content  as render() gave it
     * @param  array<string, mixed>  $fields
     */
    public function unchanged(array $content, array $fields): bool
    {
        $ids = array_values(array_filter(array_map(LibraryImage::id(...), array_keys($content))));
        $fields = ($ids === [] ? [] : SunriceBridge::libraryMedia($ids)) + $fields;
        foreach ($content as $name => $published) {
            // Fonts are the site's files, linked by the page and not part of its content.
            if (str_starts_with($name, '@font:')) {
                continue;
            }
            $now = $fields[$name] ?? null;
            if (is_array($published) && isset($published['url'])) {
                $now = SunriceBridge::layoutImage($now, $fields['@locale']);
            }
            // Read back from JSON: the same values, whatever order their keys are in.
            if ($now != $published || (is_string($published) && $now !== $published)) {
                return false;
            }
        }

        return true;
    }

    /**
     * The tree with each field's picture as the field has it now, for someone
     * about to work on it. One whose field is empty is left for them to see.
     *
     * @param  list<array<string, mixed>>  $tree
     * @param  array<string, mixed>  $fields
     * @return list<array<string, mixed>>
     */
    public function follow(array $tree, array $fields): array
    {
        $now = [];
        $current = function (string $field) use (&$now, $fields): ?int {
            return $now[$field] ??= SunriceBridge::layoutImage($fields[$field] ?? null, $fields['@locale'])['id'] ?? null;
        };
        $walk = function (array $nodes) use (&$walk, $current): array {
            foreach ($nodes as &$node) {
                if ($node['type'] === 'image' && is_string($node['field'] ?? null) && LibraryImage::id($node['field']) === null
                    && ($id = $current($node['field'])) !== null && $id !== $node['media']) {
                    $node['media'] = $id;
                    // Written for the picture that was there.
                    unset($node['alt'], $node['decorative']);
                }
                foreach ($node['sources'] ?? [] as $device => $source) {
                    if (LibraryImage::id($source['field']) === null) {
                        $node['sources'][$device]['id'] = $current($source['field']) ?? $source['id'];
                    }
                }
                $node['children'] = $walk($node['children']);
            }

            return $nodes;
        };

        return $walk($tree);
    }

    /** @param array<string, mixed> $content */
    private static function digest(array $content): string
    {
        return hash('sha256', serialize($content));
    }

    /**
     * @param  list<array<string, mixed>>  $nodes
     * @param  array<string, mixed>  $fields
     * @return array{list<array<string, mixed>>, array<string, mixed>, list<array{gone: bool, message: string}>}
     */
    private function bound(array $nodes, array $fields): array
    {
        $dependencies = [];
        $notes = [];
        $remaining = 500;
        $library = LibraryImage::ids($nodes);
        if ($library !== []) {
            if (count($library) > LibraryImage::LIMIT) {
                throw ValidationException::withMessages(['tree' => __('Use at most :count different images from the media library.', ['count' => LibraryImage::LIMIT])]);
            }
            if (($fields['@library'] ?? false) === false) {
                throw ValidationException::withMessages(['tree' => __('This layout uses the media library. Ask for access to it.')]);
            }
            $fields = SunriceBridge::libraryMedia($library) + $fields;
        }
        foreach ($nodes as &$node) {
            $this->bind($node, $fields, $dependencies, $remaining, $notes);
            if (isset($node['edition'])) {
                $eager = 2;
                $this->sizes($node, $fields, $eager);
            }
        }
        unset($node);
        ksort($dependencies);

        return [$nodes, $dependencies, array_values($notes)];
    }

    /**
     * The space each photo takes before it has loaded, and its smaller copies.
     *
     * @param  array<string, mixed>  $node
     * @param  array<string, mixed>  $fields
     */
    private function sizes(array &$node, array $fields, int &$eager): void
    {
        if (isset($node['image'])) {
            $node['sized'] = ['lazy' => $eager-- <= 0, 'srcset' => SunriceBridge::layoutSrcset($fields[$node['field']] ?? null)];
            foreach ($node['sources'] ?? [] as $device => $source) {
                if (isset($node['variants'][$device])) {
                    $node['sized'][$device] = SunriceBridge::layoutSrcset($fields[$source['field']] ?? null);
                    $node['ratios'][$device] = SunriceBridge::layoutImage($fields[$source['field']] ?? null, $fields['@locale']);
                }
            }
        }
        foreach ($node['children'] as &$child) {
            $this->sizes($child, $fields, $eager);
        }
    }

    /** @param array<string, mixed> $node a photo with its sizes worked out */
    public static function photoAttributes(array $node): string
    {
        $image = $node['image'];
        ['srcset' => $srcset, 'lazy' => $lazy] = $node['sized'];

        return ($image['width'] && $image['height'] ? ' width="'.(int) $image['width'].'" height="'.(int) $image['height'].'"' : '')
            .($srcset === '' ? '' : ' srcset="'.e($srcset).'" sizes="'.($lazy ? 'auto, ' : '').'100vw"');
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

    /**
     * The library photos an import names, by their reference.
     *
     * @return array<string, array{id: int, url: string, alt: string, width: ?int, height: ?int}>
     */
    public function library(Scope $scope, string $body): array
    {
        preg_match_all('~@media\\\\?/([1-9][0-9]{0,14})~', $body, $found);
        $ids = array_slice(array_values(array_unique(array_map(intval(...), $found[1]))), 0, 200);

        return array_filter(array_map(
            static fn ($media) => SunriceBridge::layoutImage($media, $scope->locale),
            $ids === [] ? [] : SunriceBridge::libraryMedia($ids),
        ));
    }

    /** @param array<string, mixed> $node
     * @param  array<string, mixed>  $fields
     * @param  array<array-key, mixed>  $dependencies
     * @param  array<array-key, array{gone: bool, message: string}>  $notes
     */
    private function bind(array &$node, array $fields, array &$dependencies, int &$remaining, array &$notes): void
    {
        $mode = $fields['@content'] ?? null;
        if (--$remaining < 0) {
            throw ValidationException::withMessages(['tree' => __('This page has too many parts. Use at most 500, cards from the CMS included.')]);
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
                $value = $this->picture($field, $node['media'], $fields, $dependencies, $notes);
                if ($value === null) {
                    $node['missing'] = true;

                    return;
                }
                if ($value['id'] !== $node['media']) {
                    // Another picture was put in the field since. What was written about the first is not about this one.
                    $node['media'] = $value['id'];
                    $node['alt'] = null;
                    $node['decorative'] = false;
                }
                $node['image'] = $value;
                foreach ($node['sources'] ?? [] as $device => $source) {
                    $picture = $this->picture($source['field'], $source['id'], $fields, $dependencies, $notes, forDevice: true);
                    if ($picture !== null) {
                        $dependencies[$source['field']] = $picture;
                        $node['variants'][$device] = $picture['url'];
                    }
                }
            } elseif (! is_string($value) || (($mode === self::LIVE || Bindings::enabled()) && trim($value) === '') || (Bindings::enabled() && mb_strlen($value) > 180)) {
                if ($mode !== self::LIVE) {
                    throw ValidationException::withMessages(['tree' => __('The text field “:field” is empty on the published page. Fill it in the CMS, or type the text here.', ['field' => $field])]);
                }
                $notes[$field] = ['gone' => true, 'message' => (string) __('The text field “:field” is empty in the CMS, so the page is shown without it.', ['field' => $field])];
                $node['title'] = '';
                $node['untitled'] = true;
            } else {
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
            } elseif ($mode === self::LIVE) {
                // What was typed in its place is still in the layout.
                $notes[$key] = ['gone' => true, 'message' => (string) __('The field “:field” is empty in the CMS, so the page is shown without it.', ['field' => $key])];

                continue;
            } else {
                throw ValidationException::withMessages(['tree' => __('The page’s content changed in the CMS. Reload, then choose another text or image for the parts that lost theirs.')]);
            }
            $dependencies[$key] = $value;
        }
        foreach ($node['children'] as &$child) {
            $this->bind($child, $fields, $dependencies, $remaining, $notes);
        }
    }

    /**
     * A picture as it can be shown now; null when it is gone and the page goes on without it.
     *
     * @param  array<string, mixed>  $fields
     * @param  array<array-key, mixed>  $dependencies
     * @param  array<array-key, array{gone: bool, message: string}>  $notes
     * @return array{id: int, url: string, alt: string, width: ?int, height: ?int}|null
     */
    private function picture(string $field, int $chosen, array $fields, array $dependencies, array &$notes, bool $forDevice = false): ?array
    {
        $library = LibraryImage::id($field) !== null;
        $mode = $library ? ($fields['@library'] === 'live' ? self::LIVE : null) : ($fields['@content'] ?? null);
        $picture = $dependencies[$field] ?? SunriceBridge::layoutImage($fields[$field] ?? null, $fields['@locale']);
        // An address with a comma can't be written in a list of sources.
        $there = $picture !== null && ! ($forDevice && str_contains($picture['url'], ','));
        if ($there && ($picture['id'] === $chosen || $mode !== null)) {
            if ($picture['id'] !== $chosen) {
                $notes[$field] ??= ['gone' => false, 'message' => (string) __('The picture in “:field” was replaced in the CMS. The page shows the new one.', ['field' => $field])];
            }

            return $picture;
        }
        if ($mode === self::LIVE) {
            // A field may hold another picture by now than the one that was published, so that one goes by its field.
            $name = $library ? (isset($fields['@pictures'][$field]) ? __('The picture :name', ['name' => $fields['@pictures'][$field]]) : __('A picture')) : __('The picture in “:field”', ['field' => $field]);
            $notes[$field] = ['gone' => true, 'message' => (string) match (true) {
                // The record is there, so the trash of the library is no help.
                isset($fields[$field]) => __(':picture is in the media library, but its file is missing or can’t be shown to visitors, so the page is shown without it. Ask your developer to put the file back.', ['picture' => $name]),
                $library => __(':picture is no longer in the media library, so the page is shown without it. If it is still in the library’s trash, restore it there to bring it back.', ['picture' => $name]),
                default => __(':picture was removed in the CMS, so the page is shown without it.', ['picture' => $name]),
            }];

            return null;
        }
        throw ValidationException::withMessages(['tree' => match (true) {
            $library => __('An image from the media library is no longer available. Choose another, or restore it from the library’s trash.'),
            $there => __('The picture in “:field” was replaced in the CMS. Reload this page to get the new one, or choose another picture.', ['field' => $field]),
            default => __('The picture in “:field” is no longer on the published page. Choose another picture.', ['field' => $field]),
        }]);
    }

    public function css(): string
    {
        if (config('sunrice-visual-editor.layout.inline') === true) {
            return (string) file_get_contents(__DIR__.'/../../resources/css/layout-inline.css');
        }

        return '.sve-layout{max-width:72rem;margin:auto;overflow-wrap:anywhere}.sve-layout section,.sve-layout figure,.sve-layout article{margin:0;padding:1.5rem}.sve-layout .space-compact{padding:0.75rem}.sve-layout .space-roomy{padding:3rem 1.5rem}.sve-layout img{display:block;width:100%;height:auto}.sve-layout .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:1rem}.sve-layout .cards article{background:#edf4f2;color:#18352d}';
    }
}
