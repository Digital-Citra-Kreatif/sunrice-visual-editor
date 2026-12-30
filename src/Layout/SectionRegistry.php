<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

final class SectionRegistry
{
    public const VERSION = 1;

    private int $emblems = 0;

    private bool $placed = false;

    private const MAX_NODES = 500;

    private const PROPERTIES = [
        'quiet' => true, 'menu' => true, 'fold' => true, 'shape' => true, 'edition' => true, 'skip' => true, 'emblem' => true, 'fonts' => true, 'flow' => true, 'masthead' => true, 'anchor' => true, 'cover' => true, 'sources' => true, 'bindings' => true, 'edits' => true, 'cascade' => true, 'element' => true, 'paint' => true, 'version' => true, 'label' => true, 'href' => true, 'id' => true, 'type' => true, 'title' => true, 'caption' => true, 'field' => true,
        'media' => true, 'spacing' => true, 'children' => true,
        'styles' => true, 'hidden' => true, 'alt' => true, 'decorative' => true,
    ];

    /** Renderer names and supported edit controls for each versioned section. */
    public const TYPES = [
        'fragment' => ['renderer' => 'fragment', 'children' => 'fragment', 'media' => false],
        'cta' => ['renderer' => 'cta', 'children' => null, 'media' => false],
        'article-header' => ['renderer' => 'article-header', 'children' => null, 'media' => false],
        'hero' => ['renderer' => 'hero', 'children' => null, 'media' => false],
        'image' => ['renderer' => 'image', 'children' => null, 'media' => true],
        'card-group' => ['renderer' => 'card-group', 'children' => 'card', 'media' => false],
        'card' => ['renderer' => 'card', 'children' => null, 'media' => false],
    ];

    /**
     * @param  array<string, string>  $fields
     * @return list<array<string, mixed>>
     */
    public function validate(mixed $input, array $fields): array
    {
        $this->emblems = 0;
        $ids = [];
        if (! is_array($input) || ! array_is_list($input) || count($input) > self::MAX_NODES) {
            throw ValidationException::withMessages(['tree' => __('A page can have at most 500 sections.')]);
        }

        return $this->nodes($input, $fields, $ids);
    }

    /** @param array<string,mixed> $data */
    private static function places(array $data): bool
    {
        if (array_intersect_key($data, ['shape' => true, 'menu' => true, 'fold' => true, 'quiet' => true]) !== [] || ($data['flow'] ?? null) === 'rail') {
            return true;
        }
        foreach ([$data['paint'], ...array_column($data['cascade'] ?? [], 2), ...array_values($data['edits'] ?? [])] as $paint) {
            foreach ($paint as $name => $tokens) {
                if (FragmentStyle::placed($name, $tokens)) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * @param  list<mixed>  $nodes
     * @param  array<string, string>  $fields
     * @param  array<string, true>  $ids
     * @return list<array<string, mixed>>
     */
    private function nodes(array $nodes, array $fields, array &$ids, ?string $required = null, int $depth = 1): array
    {
        $result = [];
        // Adjacent imported siblings often match the same stylesheet rules.
        // Reuse only a strictly identical cascade already validated in this list.
        $lastCascade = null;
        $importEnabled = null;
        foreach ($nodes as $data) {
            if (! is_array($data) || array_diff_key($data, self::PROPERTIES) !== []) {
                throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
            }
            $id = $data['id'] ?? null;
            $type = $data['type'] ?? null;
            $spacing = $data['spacing'] ?? null;
            $children = $data['children'] ?? null;
            $title = $data['title'] ?? '';
            $caption = $data['caption'] ?? '';
            $field = $data['field'] ?? null;
            $media = $data['media'] ?? null;
            if (! is_string($id) || ! Str::isUuid($id) || ! is_string($type) || ! isset(self::TYPES[$type])
                || ! in_array($spacing, ['compact', 'normal', 'roomy'], true)
                || ! is_array($children) || ! array_is_list($children) || count($children) > ($type === 'fragment' ? 100 : 24)
                || ! is_string($title) || mb_strlen($title) > 180 || ! is_string($caption) || mb_strlen($caption) > 1000
                || ($field !== null && (! is_string($field) || mb_strlen($field) > 64))
                || ($media !== null && ((! is_int($media) && ! is_string($media))
                    || filter_var($media, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]) === false))) {
                throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
            }
            $definition = self::TYPES[$type];
            $extra = [];
            if ($type === 'fragment' || array_key_exists('edits', $data) || array_key_exists('element', $data) || array_key_exists('cascade', $data) || array_key_exists('paint', $data) || $required === 'fragment') {
                $element = $data['element'] ?? null;
                $container = in_array($element, ['main', 'header', 'footer', 'aside', 'nav', 'section', 'article', 'div', 'ul', 'ol', 'li', 'figure'], true);
                $importEnabled ??= LayoutFile::receives() || FragmentImport::enabled(request());
                if (! $importEnabled || $depth > 20 || ! FragmentStyle::valid($data['paint'] ?? null)
                    || (array_key_exists('edits', $data) && ! FragmentStyle::validEdits($data['edits']))
                    || (array_key_exists('cascade', $data) && ($lastCascade === null || $lastCascade !== $data['cascade'])
                        && ! FragmentStyle::validCascade($data['cascade'])) || ! is_string($element) || match ($type) {
                            'fragment' => ! $container && ! in_array($element, ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'figcaption'], true),
                            'image' => $element !== 'img',
                            'cta' => $element !== 'a',
                            default => true,
                        } || ($title !== '' && ! in_array($element, ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'], true))
                        || ($caption !== '' && (! in_array($element, ['p', 'figcaption', 'li'], true) || $children))
                        || (! $container && $children) || isset($data['styles']) || ($type !== 'image' && $field !== null)) {
                    throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
                }
                $lastCascade = $data['cascade'] ?? null;
                $extra = ['element' => $element, 'paint' => $data['paint']] + array_intersect_key($data, ['cascade' => true, 'edits' => true]);
            }
            // Only the outer frame of edition 3 holds parts that lie over each other.
            if ($depth === 1) {
                $this->placed = ($data['edition'] ?? null) === 3;
            }
            if (! $this->placed && isset($extra['element']) && self::places($data)) {
                throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
            }
            // The frame is what holds the page together: it is no part itself.
            if ($depth === 1 && array_intersect_key($data, ['shape' => true, 'menu' => true, 'fold' => true]) !== []) {
                throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
            }
            if (array_key_exists('anchor', $data)) {
                if (! isset($extra['element']) || $type !== 'fragment' || ! is_string($data['anchor'])
                    || ! preg_match('/^sv-target-[1-9][0-9]{0,2}$/D', $data['anchor'])) {
                    throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
                }
                $extra['anchor'] = $data['anchor'];
            }
            if (array_key_exists('fonts', $data)) {
                if ($depth !== 1 || ($extra['element'] ?? null) !== 'div' || ! BrandAssets::validFonts($data['fonts'])) {
                    throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
                }
                $extra['fonts'] = $data['fonts'];
            }
            if (array_key_exists('edition', $data)) {
                if ($depth !== 1 || ($extra['element'] ?? null) !== 'div' || $type !== 'fragment') {
                    throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
                }
                // Never drawn as an older one: the page would look different from what was approved.
                if (! in_array($data['edition'], Editions::KNOWN, true)) {
                    throw ValidationException::withMessages(['tree' => __('This page was made with a newer version of the visual editor. Update the package, then open it again.')]);
                }
                $extra['edition'] = $data['edition'];
            }
            if (array_key_exists('skip', $data)) {
                if (($extra['element'] ?? null) !== 'a' || $data['skip'] !== true) {
                    throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
                }
                $extra['skip'] = true;
            }
            if (array_key_exists('emblem', $data)) {
                if (! (($extra['element'] ?? null) === 'a' || (($extra['element'] ?? null) === 'div' && ($data['shape'] ?? null) === true)) || ++$this->emblems > 64 || BrandAssets::emblem($data['emblem']) === null) {
                    throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
                }
                $extra['emblem'] = $data['emblem'];
            }
            // The words of a link that shows only its icon are read out, not drawn.
            if (array_key_exists('quiet', $data)) {
                if (! isset($extra['emblem']) || $extra['element'] !== 'a' || $data['quiet'] !== true) {
                    throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
                }
                $extra['quiet'] = true;
            }
            if (array_key_exists('flow', $data)) {
                $flow = $data['flow'];
                if (! is_string($flow) || ! isset($extra['element']) || isset($data['cover'])
                    || (FragmentStyle::FLOWS[$flow] ?? null) !== $extra['element']) {
                    throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
                }
                $extra['flow'] = $flow;
            }
            if (array_key_exists('masthead', $data)) {
                if (($extra['element'] ?? null) !== 'header' || $depth !== 2
                    || ! in_array($data['masthead'], ['glass', 'inset'], true)) {
                    throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
                }
                $extra['masthead'] = $data['masthead'];
            }
            // A shape is only a colour, and a menu button shows the links of its header.
            foreach (['shape', 'menu'] as $kind) {
                if (! array_key_exists($kind, $data)) {
                    continue;
                }
                if (($extra['element'] ?? null) !== 'div' || $type !== 'fragment' || $data[$kind] !== true
                    || $children !== [] || $title !== '' || $caption !== '' || isset($data['flow']) || isset($data['fold'])) {
                    throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
                }
                $extra[$kind] = true;
            }
            // Drawn folded as long as it has a line to press and something to open.
            if (array_key_exists('fold', $data)) {
                if (($extra['element'] ?? null) !== 'div' || $type !== 'fragment' || ! in_array($data['fold'], ['shut', 'open'], true) || isset($data['flow'])) {
                    throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
                }
                $extra['fold'] = $data['fold'];
            }
            if (array_key_exists('cover', $data)) {
                if (($extra['element'] ?? null) !== 'section' || ! in_array($data['cover'], ['center', 'bottom'], true)
                    || ($children[0]['element'] ?? null) !== 'img' || count($children) < 2) {
                    throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
                }
                $extra['cover'] = $data['cover'];
            }
            if (array_key_exists('sources', $data)) {
                $sources = $data['sources'];
                if ($type !== 'image' || ($extra['element'] ?? null) !== 'img' || ! is_array($sources) || ! $sources
                    || array_diff_key($sources, ['phone' => true, 'tablet' => true])) {
                    throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
                }
                foreach ($sources as $source) {
                    if (! is_array($source) || count($source) !== 2 || ! is_string($source['field'] ?? null)
                        || ! is_int($source['id'] ?? null) || $source['id'] < 1 || ! LibraryImage::accepts($source['field'], $source['id'], $fields)) {
                        throw ValidationException::withMessages(['tree' => __('Choose an available image for each device.')]);
                    }
                }
                $extra['sources'] = $sources;
            }
            $id = strtolower($id);
            if (isset($ids[$id]) || count($ids) >= self::MAX_NODES || ($required !== null && $required !== 'fragment' ? $type !== $required : $type === 'card')
                || ($definition['children'] === null && $children !== [])
                || ($field !== null && ! ($definition['media'] ? LibraryImage::accepts($field, $media, $fields) : ($fields[$field] ?? null) === 'text'))
                || ($definition['media'] && ($field === null || $media === null))
                || (! $definition['media'] && $media !== null)) {
                throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
            }
            $ids[$id] = true;
            $result[] = [
                'id' => $id, 'type' => $type, 'title' => $title, 'caption' => $caption,
                'field' => $field, 'media' => $media === null ? null : (int) $media,
                'spacing' => $spacing,
                'children' => $this->nodes($children, $fields, $ids, $definition['children'], $depth + 1),
                ...$extra,
                ...Bindings::validate($data, $fields),
                ...SectionLibrary::validate($data, $type),
                ...Responsive::validate($data, $type),
            ];
        }

        return $result;
    }
}
