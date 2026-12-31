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
        $received = $type === 'cta' && ($data['element'] ?? null) === 'a' && LayoutFile::receives();
        if ((! self::enabled() && ! $received) || ! in_array($type, ['hero', 'card-group', 'cta', 'article-header'], true)
            || ! in_array($extra['version'] ?? null, [1, 2], true)) {
            throw ValidationException::withMessages(['tree' => __('A ready-made section of this page is switched off for this site. Ask your developer.')]);
        }
        if ($type === 'cta') {
            $href = $extra['href'] ?? null;
            $label = $extra['label'] ?? null;
            // An imported link may still wait for its destination, or lead to a place on the page.
            $imported = ($data['element'] ?? null) === 'a';
            if (! LinkTarget::valid($href) && ! ($imported && ($href === '' || LinkTarget::anchor($href)))) {
                throw ValidationException::withMessages(['tree' => __('This link can’t be used.').' '.LinkTarget::help()]);
            }
            if (! is_string($label) || trim($label) === '' || mb_strlen($label) > ($imported ? 180 : 60)) {
                throw ValidationException::withMessages(['tree' => __('Give the link a text of up to :count characters.', ['count' => $imported ? 180 : 60])]);
            }
        } elseif (count($extra) !== 1 || ($type === 'card-group' && ($data['caption'] ?? '') !== '')) {
            throw ValidationException::withMessages(['tree' => __('This page has a part that can’t be saved. Undo your last change, or reload the page.')]);
        }

        return $extra;
    }
}
