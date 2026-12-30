<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use RuntimeException;
use stdClass;
use Sunrice\VisualEditor\Support\SunriceBridge;
use Throwable;

/**
 * What visitors get of a release, now. It was reviewed as it was published,
 * so it is shown from what was stored then: its styles always, its markup
 * for as long as the page's content is the same. A package update changes
 * neither. When the content did change the sections are drawn again with it,
 * and only what is gone from the content is left out.
 */
final readonly class LiveLayout
{
    /** As published, or with the page's newer content. */
    public const SHOWN = 'shown';

    /** Without something that is gone from the content. */
    public const PARTIAL = 'partial';

    /** As published, though the content has changed since: it can't be drawn again. */
    public const OUTDATED = 'outdated';

    /** Not at all: visitors get the original page. */
    public const ORIGINAL = 'original';

    public function __construct(private LayoutRenderer $renderer) {}

    /**
     * What visitors get of a release, asked for from the admin or the console.
     *
     * @param  array<string, mixed>|null  $read  the page's fields when SunriceBridge::layoutFields() read all of them just now
     * @return array{state: string, notes: list<string>, html: ?string, css: string, stored?: bool} `stored` false: there is no valid copy of what was published, so it was drawn by the installed package
     */
    public function now(Scope $scope, stdClass $release, ?array $read = null): array
    {
        $obstacle = Releases::obstacle($scope);

        return $obstacle !== null ? self::original($obstacle) : $this->of($scope, $release, SunriceBridge::visitorLayoutFields($scope, $read));
    }

    /**
     * @param  array<string, mixed>|null  $fields  what visitors get of the page's content; null when it is not published
     * @return array{state: string, notes: list<string>, html: ?string, css: string, stored?: bool}
     */
    public function of(Scope $scope, stdClass $release, ?array $fields): array
    {
        if ($fields === null) {
            return self::original(__('The page is not published in the CMS, or it uses another template now.'));
        }
        if (str_starts_with((string) $release->workspace, 'f5ed1700-') && ! self::imported($scope, $release)) {
            return self::original(__('This version is an imported page, and imported pages are switched off for this site.'));
        }
        // Styles are printed as they are stored: nothing in them may end the <style> they are in.
        if ($release->css_digest !== hash('sha256', $release->css) || str_contains($release->css, '</')) {
            return self::original(__('The stored styles of this version are damaged. Publish again, or go back to another version.'));
        }
        $sealed = $release->html !== null && $release->content !== null && in_array($release->html_digest, self::seals($release->id, $release->html, $release->content), true);
        $stored = $sealed ? $release->html : null;
        $content = $sealed ? json_decode($release->content, true) : null;
        if ($stored !== null && is_array($content) && $this->renderer->unchanged($content, $fields)) {
            return ['state' => self::SHOWN, 'notes' => [], 'html' => $stored, 'css' => $release->css];
        }
        try {
            $revision = Revisions::get($scope, $release->revision) ?? throw new RuntimeException('The sections of this release are missing.');
            if ($revision->schema_version !== SectionRegistry::VERSION) {
                throw new RuntimeException('The sections of this release are of another schema.');
            }
            $tree = Revisions::tree($revision, $scope);
            if (! ImportRelease::permits($revision->workspace, $tree)) {
                throw new RuntimeException('The sections of this release may not be published.');
            }
            $drawn = $this->renderer->render($scope, $tree, $fields + ['@pictures' => self::pictures(is_array($content) ? $content : [])]);

            return [
                'state' => in_array(true, array_column($drawn['notes'], 'gone'), true) ? self::PARTIAL : self::SHOWN,
                'notes' => array_column($drawn['notes'], 'message'),
                'html' => $drawn['html'], 'css' => $release->css, 'stored' => $sealed,
            ];
        } catch (Throwable $failure) {
            self::log($scope, $release, 'draw', $failure::class.': '.$failure->getMessage());

            return $stored !== null
                ? ['state' => self::OUTDATED, 'notes' => [__('The page’s content has changed, but this version can’t be drawn again with it. Visitors see it as it was published. Publish a new version to show the new content.'), ...self::broken(is_array($content) ? $content : [], $fields)], 'html' => $stored, 'css' => $release->css]
                : self::original(__('The installed version of the editor can’t draw this version. Publish again, or go back to another version.'));
        }
    }

    /**
     * The pictures that are gone from a page that can only be shown as it was published, with their place still in it.
     *
     * @param  array<string, mixed>  $content
     * @param  array<string, mixed>  $fields
     * @return list<string>
     */
    private static function broken(array $content, array $fields): array
    {
        try {
            $names = self::pictures($content);
            $ids = array_map(static fn (string $field): int => (int) ($content[$field]['id'] ?? 0), array_combine(array_keys($names), array_keys($names)));
            $there = $ids === [] ? [] : SunriceBridge::libraryMedia(array_values($ids));
            $gone = array_filter($names, static fn (string $field): bool => SunriceBridge::layoutImage($there['@media/'.$ids[$field]] ?? null, $fields['@locale']) === null, ARRAY_FILTER_USE_KEY);

            return array_values(array_map(static fn (string $name): string => __('The picture :name is missing, so visitors see an empty place or a broken picture there.', ['name' => $name]), $gone));
        } catch (Throwable) {
            // The page is shown all the same.
            return [];
        }
    }

    /**
     * What to call the pictures a version was published with, should one be gone.
     *
     * @param  array<string, mixed>  $content
     * @return array<string, string>
     */
    private static function pictures(array $content): array
    {
        $names = [];
        foreach ($content as $name => $value) {
            if (is_array($value) && is_string($value['url'] ?? null)) {
                // Without the letters the media library puts in front of an uploaded file's name.
                $file = preg_replace('~^.*/\d{4}/\d{2}/[a-z0-9]{10}-~', '', (string) parse_url($value['url'], PHP_URL_PATH));
                $names[$name] = '“'.rawurldecode(basename((string) $file)).'”'
                    .(is_string($value['alt'] ?? null) && $value['alt'] !== '' ? ' ('.Str::limit($value['alt'], 80).')' : '');
                // It is printed in a terminal and in a question: one line, and nothing that steers either.
                $names[$name] = (string) preg_replace('/\p{Cc}+/u', ' ', $names[$name]);
            }
        }

        return $names;
    }

    /** An imported page shows only while the site allows what is in it. */
    private static function imported(Scope $scope, stdClass $release): bool
    {
        try {
            return ImportRelease::permits($release->workspace, Revisions::tree(Revisions::get($scope, $release->revision), $scope));
        } catch (Throwable) {
            return false;
        }
    }

    /**
     * What to store with a release so that it can be shown again as it is.
     *
     * @param  array{html: string, content: array<string, mixed>, ...}  $rendered
     * @return array{html: string, html_digest: string, content: string}
     */
    public static function snapshot(string $release, array $rendered): array
    {
        $content = json_encode($rendered['content'], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        return ['html' => $rendered['html'], 'html_digest' => self::seals($release, $rendered['html'], $content)[0], 'content' => $content];
    }

    /**
     * Stored markup is printed unescaped, so it carries the application's own
     * signature: who can write to the database alone can't put a script in it.
     *
     * @return list<string> with the current key first, then the site's previous ones
     */
    private static function seals(string $release, string $html, string $content): array
    {
        return array_map(static fn (string $key): string => hash_hmac('sha256', serialize([$release, $html, $content]), $key), array_values(app('encrypter')->getAllKeys()));
    }

    /** @return array{state: string, notes: list<string>, html: null, css: string} */
    public static function original(string $reason): array
    {
        return ['state' => self::ORIGINAL, 'notes' => [$reason], 'html' => null, 'css' => ''];
    }

    /** Once an hour for each reason: every visitor of the page comes past here. */
    public static function log(Scope $scope, stdClass $release, string $state, string $reason): void
    {
        try {
            $first = Cache::add('sve-layout-live:'.hash('sha256', serialize([$release->id, $state, $reason])), true, 3600);
        } catch (Throwable) {
            $first = true;
        }
        if ($first) {
            logger()->warning('Visual editor: the published layout is not shown as it was published', [
                'page' => $scope->host.$scope->path, 'locale' => $scope->locale, 'release' => $release->id,
                'state' => $state, 'reason' => $reason, 'scope' => $scope->key(),
            ]);
        }
    }
}
