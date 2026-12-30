<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Http\Request;

final class KitTargets
{
    public static function enabled(Request $request): bool
    {
        return FragmentImport::enabled($request) && Scope::writable()
            && config('sunrice-visual-editor.layout_activation') === false
            && config('sunrice-visual-editor.layout.kit_pages', []) !== [];
    }

    /** @return array<string,Scope> */
    public static function pages(Scope $base): array
    {
        $settings = config('sunrice-visual-editor.layout.kit_pages');
        abort_unless(is_array($settings) && count($settings) <= 8, 422, __('The pages for this import are not set up well. Ask your developer.'));
        $pages = [];
        $seen = [];
        foreach ($settings as $name => $page) {
            abort_unless(is_string($name) && preg_match('/^[a-z0-9_-][a-z0-9_.-]{0,90}\.html$/iD', $name)
                && is_array($page) && is_string($page['path'] ?? null)
                && preg_match('~^/(?!/)[^?#]*$~D', $page['path'])
                && is_int($page['translation'] ?? null) && $page['translation'] > 0
                && ! isset($seen[$page['translation']]), 422, __('The pages for this import are not set up well. Ask your developer.'));
            $seen[$page['translation']] = true;
            // Keep even a copy of the root page separate from release-capable scopes.
            $pages[$name] = new Scope(
                $base->site, $base->host, $page['path'], $base->template,
                $base->locale, $page['translation'], $base->designers, [], [], $base->fields, [], $base->key(),
                $base->cards, $base->collections,
            );
        }

        return $pages;
    }
}
