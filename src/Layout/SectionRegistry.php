<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

final class SectionRegistry
{
    public const VERSION = 1;

    /** Renderer names and supported edit controls for each versioned section. */
    public const TYPES = [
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
        $data = Validator::make(['tree' => $input], ['tree' => ['present', 'array', 'list', 'max:500']])->validate();

        return $this->nodes($data['tree'], $fields, $ids);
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
        foreach ($nodes as $node) {
            $data = Validator::make(['node' => $node], [
                'node' => ['required', 'array:id,type,title,caption,field,media,spacing,children'],
                'node.id' => ['required', 'uuid'],
                'node.type' => ['required', 'in:hero,image,card-group,card'],
                'node.title' => ['nullable', 'string', 'max:180'],
                'node.caption' => ['nullable', 'string', 'max:1000'],
                'node.field' => ['nullable', 'string', 'max:64'],
                'node.media' => ['nullable', 'integer', 'min:1'],
                'node.spacing' => ['required', 'in:compact,normal,roomy'],
                'node.children' => ['present', 'array', 'list', 'max:24'],
            ])->validate()['node'];
            $type = $data['type'];
            $definition = self::TYPES[$type];
            $id = strtolower($data['id']);
            $field = $data['field'] ?? null;
            if (isset($ids[$id]) || count($ids) >= 500 || ($required !== null ? $type !== $required : $type === 'card')
                || ($definition['children'] === null && $data['children'] !== [])
                || ($field !== null && ($fields[$field] ?? null) !== ($definition['media'] ? 'image' : 'text'))
                || ($definition['media'] && ($field === null || ! isset($data['media'])))
                || (! $definition['media'] && isset($data['media']))) {
                throw ValidationException::withMessages(['tree' => 'A section has an unsupported slot, binding or identity.']);
            }
            $ids[$id] = true;
            $result[] = [
                'id' => $id, 'type' => $type, 'title' => $data['title'] ?? '', 'caption' => $data['caption'] ?? '',
                'field' => $field, 'media' => isset($data['media']) ? (int) $data['media'] : null,
                'spacing' => $data['spacing'],
                'children' => $this->nodes($data['children'], $fields, $ids, $definition['children']),
            ];
        }

        return $result;
    }
}
