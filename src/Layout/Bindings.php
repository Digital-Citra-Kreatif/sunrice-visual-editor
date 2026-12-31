<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Validation\ValidationException;

final class Bindings
{
    public static function enabled(): bool
    {
        return config('sunrice-visual-editor.layout.bindings') === true
            && config('sunrice-visual-editor.layout_activation') === false
            && FragmentImport::enabled(request());
    }

    /** @param list<array<string,mixed>> $tree */
    public static function present(array $tree): bool
    {
        foreach ($tree as $node) {
            if (isset($node['bindings']) || self::present($node['children'])) {
                return true;
            }
        }

        return false;
    }

    /** @param array<string,mixed> $node
     * @param  array<string,string>  $fields
     * @return array<string,mixed>
     */
    public static function validate(array $node, array $fields): array
    {
        if (! array_key_exists('bindings', $node)) {
            return [];
        }
        $map = $node['bindings'];
        $invalid = fn () => ValidationException::withMessages(['tree' => __('A text or image of the CMS that this page shows is no longer available. Choose another one, or type the text here.')]);
        if (! self::enabled() || ! is_array($map) || ! $map) {
            throw $invalid();
        }
        $tag = $node['element'] ?? null;
        $type = $node['type'];
        foreach ($map as $slot => $handle) {
            $allowed = match ($slot) {
                'title' => in_array($tag, ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'], true),
                'caption' => $tag === null ? $type !== 'card-group' : in_array($tag, ['p', 'figcaption', 'li'], true) && ! $node['children'],
                'label' => $type === 'cta',
                'cards' => $type === 'card-group',
                'image' => $type === 'image',
                default => false,
            };
            if ($slot === 'image') {
                if (! is_array($handle) || array_diff_key($handle, array_flip(['field', 'id', 'alt', 'decorative'])) !== [] || ! is_int($handle['id'] ?? null) || $handle['id'] < 1) {
                    throw $invalid();
                }
                Responsive::validate($handle, 'image');
                $handle = $handle['field'] ?? null;
            }
            $kind = match ($slot) {
                'cards' => 'cards',
                'image' => 'image',
                default => 'text',
            };
            if (! $allowed || ! is_string($handle) || ! preg_match('/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/D', $handle) || ($fields[$handle] ?? null) !== $kind) {
                throw $invalid();
            }
        }

        return ['bindings' => $map];
    }
}
