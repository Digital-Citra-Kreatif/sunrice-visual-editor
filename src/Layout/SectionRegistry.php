<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

final class SectionRegistry
{
    public const VERSION = 1;

    private const MAX_NODES = 500;

    private const PROPERTIES = [
        'version' => true, 'label' => true, 'href' => true, 'id' => true, 'type' => true, 'title' => true, 'caption' => true, 'field' => true,
        'media' => true, 'spacing' => true, 'children' => true,
        'styles' => true, 'hidden' => true, 'alt' => true, 'decorative' => true,
    ];

    /** Renderer names and supported edit controls for each versioned section. */
    public const TYPES = [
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
        $ids = [];
        if (! is_array($input) || ! array_is_list($input) || count($input) > self::MAX_NODES) {
            throw ValidationException::withMessages(['tree' => 'A layout must contain an ordered list of up to 500 sections.']);
        }

        return $this->nodes($input, $fields, $ids);
    }

    /**
     * @param  list<mixed>  $nodes
     * @param  array<string, string>  $fields
     * @param  array<string, true>  $ids
     * @return list<array<string, mixed>>
     */
    private function nodes(array $nodes, array $fields, array &$ids, ?string $required = null): array
    {
        $result = [];
        foreach ($nodes as $data) {
            if (! is_array($data) || array_diff_key($data, self::PROPERTIES) !== []) {
                throw ValidationException::withMessages(['tree' => 'A section has an unsupported property.']);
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
                || ! is_array($children) || ! array_is_list($children) || count($children) > 24
                || ! is_string($title) || mb_strlen($title) > 180 || ! is_string($caption) || mb_strlen($caption) > 1000
                || ($field !== null && (! is_string($field) || mb_strlen($field) > 64))
                || ($media !== null && ((! is_int($media) && ! is_string($media))
                    || filter_var($media, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]) === false))) {
                throw ValidationException::withMessages(['tree' => 'A section has an invalid type, text, spacing, media ID or child list.']);
            }
            $definition = self::TYPES[$type];
            $id = strtolower($id);
            if (isset($ids[$id]) || count($ids) >= self::MAX_NODES || ($required !== null ? $type !== $required : $type === 'card')
                || ($definition['children'] === null && $children !== [])
                || ($field !== null && ($fields[$field] ?? null) !== ($definition['media'] ? 'image' : 'text'))
                || ($definition['media'] && ($field === null || $media === null))
                || (! $definition['media'] && $media !== null)) {
                throw ValidationException::withMessages(['tree' => 'A section has an unsupported slot, binding or identity.']);
            }
            $ids[$id] = true;
            $result[] = [
                'id' => $id, 'type' => $type, 'title' => $title, 'caption' => $caption,
                'field' => $field, 'media' => $media === null ? null : (int) $media,
                'spacing' => $spacing,
                'children' => $this->nodes($children, $fields, $ids, $definition['children']),
                ...SectionLibrary::validate($data, $type),
                ...Responsive::validate($data, $type),
            ];
        }

        return $result;
    }
}
