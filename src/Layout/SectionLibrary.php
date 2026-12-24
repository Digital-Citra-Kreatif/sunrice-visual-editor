<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Validation\ValidationException;

final class SectionLibrary
{
    public static function enabled(): bool
    {
        return app()->environment('local', 'testing')
            && config('sunrice-visual-editor.layout.inline') === true
            && config('sunrice-visual-editor.layout.library') === true;
    }

    /**
     * Legacy sections have no pin. Cards belong to their grid's version.
     *
     * @param  array<string,mixed>  $data
     * @return array<string,mixed>
     */
    public static function validate(array $data, string $type): array
    {
        $extra = array_intersect_key($data, ['version' => true, 'label' => true, 'href' => true]);
        if ($extra === [] && ! in_array($type, ['cta', 'article-header'], true)) {
            return [];
        }
        if (! self::enabled() || ! in_array($type, ['hero', 'card-group', 'cta', 'article-header'], true)
            || ! in_array($extra['version'] ?? null, [1, 2], true)) {
            throw ValidationException::withMessages(['tree' => 'This section version is unavailable. Restore its library before continuing.']);
        }
        if ($type === 'cta') {
            $href = $extra['href'] ?? null;
            $label = $extra['label'] ?? null;
            $anchor = ($data['element'] ?? null) === 'a' && is_string($href) && preg_match('/^#sv-target-[1-9][0-9]{0,2}$/D', $href);
            if (! is_string($href) || strlen($href) > 240 || (! $anchor && ! preg_match('~^/(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]*$~D', $href))
                || ! is_string($label) || trim($label) === '' || mb_strlen($label) > 60) {
                throw ValidationException::withMessages(['tree' => 'Use a button label and a local path such as /visit.']);
            }
        } elseif (count($extra) !== 1 || ($type === 'card-group' && ($data['caption'] ?? '') !== '')) {
            throw ValidationException::withMessages(['tree' => 'Unexpected section content.']);
        }

        return $extra;
    }
}
