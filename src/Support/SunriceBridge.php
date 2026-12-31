<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Support;

use Illuminate\Cache\NullStore;
use Illuminate\Contracts\Auth\Access\Authorizable;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\View;
use Illuminate\Validation\ValidationException;
use Illuminate\View\FileViewFinder;
use RuntimeException;
use Spatie\ResponseCache\Middlewares\CacheResponse;
use Sunrice\Admin\Actions\Media\UploadMedia;
use Sunrice\Admin\Media\Media;
use Sunrice\Admin\Media\MediaUsages;
use Sunrice\Cms\Actions\Entries\SaveDraft;
use Sunrice\Cms\Content;
use Sunrice\Cms\Fields\CustomField;
use Sunrice\Cms\Fields\Field as CmsField;
use Sunrice\Cms\Fields\FieldTypes;
use Sunrice\Cms\Fields\Schema;
use Sunrice\Cms\Models\Blueprint;
use Sunrice\Cms\Models\Collection;
use Sunrice\Cms\Models\Entry;
use Sunrice\Cms\Models\EntryTranslation;
use Sunrice\Cms\Models\Fieldset;
use Sunrice\Cms\Models\Form;
use Sunrice\Cms\Models\GlobalSet;
use Sunrice\Cms\Models\Menu;
use Sunrice\Cms\Models\Taxonomy;
use Sunrice\Cms\Site\EntryVisibility;
use Sunrice\Cms\Site\PageCache;
use Sunrice\Cms\Site\PageCacheHasher;
use Sunrice\Cms\Site\PageCacheProfile as CmsPageCacheProfile;
use Sunrice\Cms\Site\SiteCsp;
use Sunrice\Cms\Site\TemplateLookup;
use Sunrice\Cms\Support\Access as CmsAccess;
use Sunrice\Cms\Support\SiteCache;
use Sunrice\Cms\Support\Templates;
use Sunrice\VisualEditor\Layout\Bindings;
use Sunrice\VisualEditor\Layout\LayoutFile;
use Sunrice\VisualEditor\Layout\LayoutRenderer;
use Sunrice\VisualEditor\Layout\LibraryImage;
use Sunrice\VisualEditor\Layout\Preflight;
use Sunrice\VisualEditor\Layout\Releases;
use Sunrice\VisualEditor\Layout\Scope;
use Symfony\Component\HttpFoundation\Response;

/**
 * Everything the editor needs from the CMS that the CMS does not publish
 * as API: where its templates are and which one each page uses
 * (Sunrice\Cms\Support\Templates and Site\TemplateLookup, @internal
 * there). This is the only file allowed to touch the CMS's internals: when
 * the CMS makes these public, only this file changes. Its @api classes (models, Schema, FieldTypes,
 * SiteCache) are used here too, so the editor reads the CMS in one place.
 */
final class SunriceBridge
{
    /** @return array{title:string,version:int,review:string}|null */
    public static function layoutTitle(Scope $scope, Authenticatable $user, ?int $version = null, ?string $title = null): ?array
    {
        if (config('sunrice-visual-editor.layout.inline') !== true || ! Scope::writable() || ! $scope->designer($user)
            || ($scope->fields['title'] ?? null) !== 'text' || ! $user instanceof Authorizable || ! $user->can('cms.entries.view-drafts')) {
            return null;
        }
        $query = EntryTranslation::query()->live()->with('entry.collection');
        $translation = app(EntryVisibility::class)->apply($query, everyone: true)->find($scope->translation);
        if ($translation === null || $translation->locale !== $scope->locale || self::pagePath($translation) !== $scope->path
            || ! CmsAccess::entries($user, 'view', $translation->entry->collection, $translation->entry, $scope->locale)
            || ! CmsAccess::entries($user, 'update', $translation->entry->collection, $translation->entry, $scope->locale)) {
            return null;
        }
        if ($version !== null) {
            abort_unless($version === $translation->version, 409, __('The page was changed in the CMS in the meantime. Reload before you save.'));
            $translation = app(SaveDraft::class)->handle($translation, ['version' => $version, 'title' => $title]);
        }

        return ['title' => $translation->draft_title, 'version' => $translation->version,
            'review' => route('sunrice.admin.cms.collections.entries.edit', [
                'collection' => $translation->entry->collection->handle, 'entry' => $translation->entry_id, 'locale' => $scope->locale,
            ], false)];
    }

    /**
     * The titles of the pages this person can open, by page: what
     * layoutFields() refuses is not named here either.
     *
     * @param  list<Scope>  $scopes
     * @return array<string, string>
     */
    public static function layoutPageTitles(array $scopes, Authenticatable $user): array
    {
        $query = EntryTranslation::query()->live()->with('entry.collection')
            ->whereKey(array_map(static fn (Scope $scope): int => $scope->translation, $scopes));
        $translations = app(EntryVisibility::class)->apply($query, everyone: true)->get()->keyBy('id');
        $titles = [];
        foreach ($scopes as $scope) {
            $translation = $translations->get($scope->translation);
            if ($translation !== null && self::mayOpenLayout($scope, $translation, $user)) {
                $titles[$scope->key()] = $translation->title;
            }
        }

        return $titles;
    }

    private static function mayOpenLayout(Scope $scope, EntryTranslation $translation, ?Authenticatable $user): bool
    {
        return $translation->locale === $scope->locale && self::pagePath($translation) === $scope->path
            && ($user === null || ($user instanceof Authorizable
                && CmsAccess::entries($user, 'view', $translation->entry->collection, $translation->entry, $scope->locale)));
    }

    /** @param array<int,string> $pins */
    public static function checkCanvasImages(Authenticatable $user, string $locale, array $pins): void
    {
        abort_unless(self::mayPickMedia($user) && Route::has('sunrice.admin.media.picker'), 403);
        $photos = Media::query()->whereKey(array_keys($pins))->get();
        abort_unless($photos->count() === count($pins), 422);
        foreach ($photos as $photo) {
            abort_unless(in_array($photo->mime_type, ['image/png', 'image/jpeg', 'image/webp'], true)
                && $photo->size <= 2000000 && self::layoutImage($photo, $locale) !== null, 422);
            $stream = Storage::disk('public')->readStream($photo->path);
            abort_unless(is_resource($stream), 422);
            try {
                $bytes = stream_get_contents($stream, 2000001);
                abort_unless(is_string($bytes) && strlen($bytes) <= 2000000
                    && hash('sha256', $bytes) === $pins[$photo->id], 422, __('An image in the media library was changed or replaced. Choose it again.'));
            } finally {
                fclose($stream);
            }
        }
    }

    public static function mayPickMedia(Authenticatable $user): bool
    {
        return $user instanceof Authorizable && $user->can('sunrice.media.view');
    }

    /** @param list<array<string,mixed>> $tree */
    public static function mayUseLayoutMedia(Authenticatable $user, array $tree): bool
    {
        if (LibraryImage::ids($tree) !== []) {
            return self::mayPickMedia($user);
        }
        if (config('sunrice-visual-editor.layout.inline') !== true) {
            return true;
        }
        foreach ($tree as $node) {
            if ($node['type'] === 'image') {
                return self::mayPickMedia($user);
            }
            if ($node['children'] && ! self::mayUseLayoutMedia($user, $node['children'])) {
                return false;
            }
        }

        return true;
    }

    /** @return array<string, mixed>|null */
    public static function layoutFields(Scope $scope, ?Authenticatable $user = null): ?array
    {
        $query = EntryTranslation::query()->live()->with('entry.collection');
        $translation = app(EntryVisibility::class)->apply($query, everyone: true)->find($scope->translation);
        if ($translation === null || ! self::mayOpenLayout($scope, $translation, $user)) {
            return null;
        }

        // Library images are for those who may see the library, on every request.
        $fields = ['@library' => $user !== null && self::mayPickMedia($user)] + self::layoutValues($scope, $translation);
        $sources = $scope->collections;
        if ($user instanceof Authorizable && Bindings::enabled() && $sources) {
            foreach ($scope->fields as $key => $kind) {
                if (! preg_match('/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/D', $key)
                    || $kind !== 'cards' || ! array_key_exists($key, $sources)) {
                    continue;
                }
                // A configured collection never falls back to a repeater of the same name.
                unset($fields[$key]);
                if (count($sources) > 3 || ! is_array($sources[$key])) {
                    continue;
                }
                $rows = self::collectionCards($scope, $user, $sources[$key]);
                if ($rows !== []) {
                    $fields[$key] = $rows;
                }
            }
        }

        return $fields;
    }

    /**
     * Private editor only. Resolve once per configured feed, independent of card group count.
     *
     * @param  array<string,mixed>  $source
     * @return list<array{id:string,title:string,caption:string}>
     */
    private static function collectionCards(Scope $scope, Authorizable $user, array $source): array
    {
        $handle = $source['collection'] ?? null;
        $limit = $source['limit'] ?? null;
        if (! is_string($handle) || ! preg_match('/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/D', $handle)
            || ! is_int($limit) || $limit < 1 || $limit > 12 || array_diff_key($source, ['collection' => true, 'limit' => true])
            || ! CmsAccess::entries($user, 'view', $handle, locale: $scope->locale)) {
            return [];
        }
        $collection = Collection::query()->where('handle', $handle)->first();
        if ($collection === null) {
            return [];
        }
        $query = EntryTranslation::query()->live()->where('collection_id', $collection->getKey())
            ->where('locale', $scope->locale)->where('id', '<>', $scope->translation)
            ->orderByDesc('published_at')->orderByDesc('id')->limit($limit);
        $cards = [];
        foreach (app(EntryVisibility::class)->apply($query, everyone: true)->get(['id', 'title', 'published_at']) as $row) {
            if (trim($row->title) === '' || mb_strlen($row->title) > 180 || $row->published_at === null) {
                return [];
            }
            $cards[] = ['id' => 'entry-'.$row->id, 'title' => $row->title, 'caption' => $row->published_at->toDateString()];
        }

        return $cards;
    }

    /** @return array<string, mixed> */
    private static function layoutValues(Scope $scope, EntryTranslation $translation): array
    {
        $values = $translation->values();
        $schema = $translation->entry->schema();
        $fields = ['@locale' => $scope->locale, '@title' => $translation->title];
        foreach ($scope->fields as $name => $kind) {
            if (! preg_match('/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/D', $name)) {
                continue;
            }
            if ($name === 'title' && $kind === 'text') {
                $fields[$name] = $translation->title;

                continue;
            }
            $field = $schema->field($name);
            $value = $values[$name] ?? null;
            if (! $field || $field->condition !== null) {
                continue;
            }
            if ($kind === 'text' && self::plain($field) && is_string($value) && mb_strlen($value) <= 1000) {
                $fields[$name] = $value;
            } elseif ($kind === 'image' && $field->type === 'media' && $value instanceof Media) {
                $fields[$name] = $value;
            } elseif ($kind === 'cards' && $field->type === 'repeater' && Bindings::enabled()) {
                $rows = self::layoutCards($field, $value, $scope->cards[$field->handle] ?? null);
                if ($rows !== null) {
                    $fields[$name] = $rows;
                }
            }
        }

        return $fields;
    }

    private static function plain(?CmsField $field): bool
    {
        return $field !== null && $field->condition === null && in_array($field->type, ['text', 'textarea'], true);
    }

    /** @return list<array{id:string,title:string,caption:string}>|null */
    private static function layoutCards(CmsField $field, mixed $value, mixed $map): ?array
    {
        $schema = Schema::children($field);
        if (! is_array($map) || ! isset($map['title']) || ! $value instanceof \Illuminate\Support\Collection || $value->isEmpty() || $value->count() > 12) {
            return null;
        }
        foreach ($map as $slot => $key) {
            if (! in_array($slot, ['title', 'caption'], true) || ! is_string($key) || ! preg_match('/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/D', $key) || ! self::plain($schema->field($key))) {
                return null;
            }
        }
        $cards = [];
        foreach ($value as $row) {
            $id = $row['_id'] ?? null;
            $title = $row[$map['title']] ?? null;
            $caption = isset($map['caption']) ? ($row[$map['caption']] ?? '') : '';
            if (! is_string($id) || ! preg_match('/^[a-zA-Z0-9_-]{1,40}$/D', $id) || isset($cards[$id])
                || ! is_string($title) || trim($title) === '' || mb_strlen($title) > 180 || ! is_string($caption) || mb_strlen($caption) > 1000) {
                return null;
            }
            $cards[$id] = compact('id', 'title', 'caption');
        }

        return array_values($cards);
    }

    /**
     * Library files by the reference a layout gives them, in one query. One in the
     * trash or deleted is left out; layoutImage() still refuses any that is not a
     * public picture.
     *
     * @param  list<int>  $ids
     * @return array<string, Media>
     */
    public static function libraryMedia(array $ids): array
    {
        $found = [];
        foreach (Media::query()->whereKey($ids)->get() as $media) {
            $found['@media/'.$media->id] = $media;
        }

        return $found;
    }

    /**
     * Tells the media library which of its files the published layout uses, so it
     * shows "Used by" and warns before one is deleted.
     *
     * @param  list<int>  $ids
     */
    public static function reportLayoutMedia(Scope $scope, array $ids): void
    {
        app(MediaUsages::class)->sync('visual-editor.layout', $scope->key(), $ids, 'Page layout: '.$scope->path,
            route('sunrice.admin.visual-editor.layout.show', $scope->query(request()), absolute: false), $scope->locale);
    }

    /** The smaller copies the media library keeps of a photo, or nothing. */
    public static function layoutSrcset(mixed $value): string
    {
        // Several copies, or the photo alone says nothing the address doesn't.
        $srcset = $value instanceof Media ? $value->srcset() : '';

        return str_contains($srcset, ', ') ? $srcset : '';
    }

    /**
     * How many of these photos the media library still has to make smaller copies of.
     *
     * @param  list<int>  $ids
     */
    public static function photosWithoutCopies(array $ids): int
    {
        // Read as the media library reads them: a size it passes over makes no copy.
        $sizes = [];
        foreach ((array) config('sunrice-admin.media.image_sizes') as $name => $size) {
            if (! is_string($name) || preg_match('/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/', $name) !== 1 || ! is_array($size)) {
                continue;
            }
            [$width, $height] = array_map(static fn (mixed $side): ?int => is_numeric($side) ? max(1, (int) $side) : null, [$size[0] ?? null, $size[1] ?? null]);
            if (($width !== null || $height !== null) && (($size[2] ?? 'fit') !== 'crop' || $width === null || $height === null)) {
                $sizes[] = [$width ?? INF, $height ?? INF];
            }
        }
        if ($ids === [] || $sizes === []) {
            return 0;
        }
        $most = config('sunrice-admin.media.max_pixels');
        $most = is_numeric($most) ? (int) $most : 40_000_000;

        return Media::query()->whereKey($ids)->get()->filter(static function (Media $media) use ($sizes, $most): bool {
            if (! $media->isResizable() || ! $media->width || ! $media->height || $media->width * $media->height > $most || self::layoutSrcset($media) !== '') {
                return false;
            }

            // One that is no larger than any of the sizes never gets a smaller copy.
            return array_any($sizes, static fn (array $size): bool => $media->width > $size[0] || $media->height > $size[1]);
        })->count();
    }

    /** @return array{id: int, url: string, alt: string, width: ?int, height: ?int}|null */
    public static function layoutImage(mixed $value, string $locale): ?array
    {
        if (! $value instanceof Media || ! $value->isResizable() || $value->disk !== 'public') {
            return null;
        }
        $disk = Storage::disk('public');
        if (! $disk->fileExists($value->path) || $disk->getVisibility($value->path) !== 'public') {
            return null;
        }
        $url = $value->url();
        $parts = parse_url($url);
        $origin = parse_url((string) config('app.url'));
        if ($parts === false || str_contains($url, '\\') || preg_match('/[\x00-\x20\x7f]/', $url)
            || (isset($parts['host']) && ($parts['host'] !== ($origin['host'] ?? null) || ($parts['port'] ?? null) !== ($origin['port'] ?? null)))
            || isset($parts['user']) || isset($parts['pass'])
            || (isset($parts['scheme']) && (! in_array($parts['scheme'], ['https', 'http'], true)
                || $parts['scheme'] !== ($origin['scheme'] ?? null) || ! isset($parts['host'])))
            || ! str_starts_with($parts['path'] ?? '', '/storage/')
            || preg_match('~(?:^|/)\.{1,2}(?:/|$)~', rawurldecode($parts['path']))) {
            return null;
        }

        return ['id' => (int) $value->getKey(), 'url' => $url, 'width' => $value->width, 'height' => $value->height, 'alt' => $value->altIn($locale) ?? ''];
    }

    /** The file of a picture a layout may show. */
    public static function layoutImageBytes(mixed $value): string
    {
        if (! $value instanceof Media) {
            throw new RuntimeException('A picture of this layout is missing.');
        }
        if ($value->size > LayoutFile::PICTURE) {
            throw new RuntimeException('The picture '.$value->filename.' is too large to send. Replace it with a smaller one.');
        }

        return Storage::disk($value->disk)->get($value->path) ?? throw new RuntimeException('The file of the picture '.$value->filename.' can’t be read.');
    }

    /**
     * A picture from another copy of the site: the one the library has with the
     * same bytes, or else added to it with every check of an upload.
     *
     * @param  array<string, mixed>  $about  filename, title and alt
     * @return array{int, bool} its ID, and whether it was added
     */
    public static function receiveLayoutImage(string $bytes, array $about, string $by): array
    {
        $locale = (string) config('app.locale');
        foreach (Media::query()->where('size', strlen($bytes))->orderBy('id')->lazy() as $media) {
            if (self::layoutImage($media, $locale) !== null && self::layoutImageBytes($media) === $bytes) {
                return [(int) $media->id, false];
            }
        }
        $path = tempnam(sys_get_temp_dir(), 'sve-picture-');
        if ($path === false) {
            throw new RuntimeException('The picture '.$about['filename'].' can’t be stored for checking.');
        }
        try {
            file_put_contents($path, $bytes);
            $media = app(UploadMedia::class)->handle(new UploadedFile($path, basename(str_replace('\\', '/', (string) $about['filename'])), null, null, true),
                ['title' => $about['title'], 'alt' => $about['alt'], 'uploaded_by' => $by]);
        } catch (ValidationException $refused) {
            // PHP on the command line has limits of its own, often lower than the site's.
            throw new RuntimeException('The picture '.$about['filename'].' was refused: '.implode(' ', $refused->validator->errors()->all())
                .(strlen($bytes) > UploadedFile::getMaxFilesize() ? ' PHP on the command line takes files up to '.ini_get('upload_max_filesize').'. Run the command as `php -d upload_max_filesize=20M -d post_max_size=20M artisan …`.' : ''), previous: $refused);
        } finally {
            @unlink($path);
        }
        if (self::layoutImage($media, $locale) === null) {
            throw new RuntimeException('The picture '.$about['filename'].' can’t be shown by a layout on this site. The media library has to keep its files on the disk “public”, and APP_URL has to be the site’s address.');
        }

        return [(int) $media->id, true];
    }

    /** @return array<string, mixed>|null */
    public static function publicLayoutFields(Scope $scope): ?array
    {
        $page = Content::page();
        if ($page === null || $page->preview || $page->draft || $page->fallback
            || $page->locale !== $scope->locale || $page->view !== $scope->template
            || $page->entry === null || $page->entry->getKey() !== $scope->translation
            || request()->getPathInfo() !== $scope->path) {
            return null;
        }

        return self::live(self::layoutValues($scope, $page->entry));
    }

    /**
     * The same for the admin, which is on another address: what visitors of the page get now.
     *
     * @param  array<string, mixed>|null  $read  what layoutFields() gave for someone: the content is the same for all
     * @return array<string, mixed>|null
     */
    public static function visitorLayoutFields(Scope $scope, ?array $read = null): ?array
    {
        $fields = $read ?? self::layoutFields($scope);
        if ($fields === null) {
            return null;
        }
        // As the CMS's own site does: the entry's template can change without its address changing.
        $translation = EntryTranslation::query()->with('entry.collection')->find($scope->translation);
        $view = $translation === null ? null : (new TemplateLookup)->first(
            TemplateLookup::entry($translation->entry->collection, TemplateLookup::entrySlug($translation), $translation->entry->template), TemplateLookup::ENTRY);

        return $view === $scope->template ? self::live($fields) : null;
    }

    /** @param array<string, mixed> $fields
     * @return array<string, mixed>
     */
    private static function live(array $fields): array
    {
        return ['@library' => 'live', '@content' => LayoutRenderer::LIVE] + $fields;
    }

    /**
     * Pages with a layout are kept by the CMS's page cache like others:
     * publishing raises the content version they are kept under, and
     * PageCacheProfile keeps them apart by the settings. While publishing is
     * off none is kept or served from there. Nor for the preflight, which has
     * to see the template at work.
     */
    public static function guardLayoutCache(): void
    {
        app(PageCache::class)->skipWhen(static fn (Request $request): bool => ($scope = Scope::forPage($request)) !== null
            && (! Access::enabled() || Releases::obstacle($scope) !== null || $request->attributes->has(Preflight::PROBE)));
        // Once the CMS has chosen its own, and not in place of the site's.
        app()->booted(static function (): void {
            if (config('responsecache.cache_profile') === CmsPageCacheProfile::class) {
                config(['responsecache.cache_profile' => PageCacheProfile::class]);
            }
        });
    }

    /** Not into the page cache: what is shown now would stay after its cause is gone. */
    public static function dontKeepPage(): void
    {
        app(PageCache::class)->dontKeep();
    }

    /** What the site shows changed: pages kept before are never served again. */
    public static function layoutChanged(): void
    {
        $cache = app(SiteCache::class);
        $before = $cache->version(SiteCache::PAGES);
        $cache->changed('page layout', SiteCache::PAGES);
        // Some stores say nothing when they can't be reached.
        if (SiteCache::enabled() && $cache->version(SiteCache::PAGES) <= $before && (PageCache::enabled() || ! $cache->store()->getStore() instanceof NullStore)) {
            throw new RuntimeException('The cache did not take the new version.');
        }
    }

    /** Whether whole pages are kept in a way that wouldn't notice a published layout, or a changed setting. */
    public static function layoutCacheForeign(): bool
    {
        // With the CMS's own setting off its profile keeps nothing. Another one doesn't ask for that setting.
        if (! PageCache::enabled() && is_a((string) config('responsecache.cache_profile'), CmsPageCacheProfile::class, true)) {
            return false;
        }

        return class_exists(CacheResponse::class) && filter_var(config('responsecache.enabled', true), FILTER_VALIDATE_BOOL)
            && (! is_a((string) config('responsecache.cache_profile'), PageCacheProfile::class, true)
            || ! is_a((string) config('responsecache.hasher'), PageCacheHasher::class, true));
    }

    /** The CMS's cache store when each process has its own, so that no other hears of a published layout; null when they share it. */
    public static function layoutCacheAlone(): ?string
    {
        $store = (string) (config('sunrice-cms.cache.store') ?: config('cache.default'));

        return in_array(config('cache.stores.'.$store.'.driver'), ['array', 'null', null], true) ? $store : null;
    }

    /** Whether browsers would refuse the layout's own `<style>`. */
    public static function layoutStylesBlocked(): bool
    {
        return SiteCsp::enabled() && ! SiteCsp::usesNonce();
    }

    /** The same of a page as it was sent: the policy may come from the site itself, or from another middleware. */
    public static function layoutStylesRefused(Response $page): bool
    {
        $nonce = preg_match('/ nonce="([^"]+)"/', self::withLayoutNonce('<style>'), $match) === 1 ? "'nonce-".html_entity_decode($match[1])."'" : null;
        foreach (explode(',', implode(',', $page->headers->all('Content-Security-Policy'))) as $policy) {
            $directives = [];
            foreach (explode(';', $policy) as $directive) {
                $words = preg_split('/\s+/', trim($directive), -1, PREG_SPLIT_NO_EMPTY) ?: [];
                if ($words !== []) {
                    $directives[strtolower($words[0])] ??= array_slice($words, 1);
                }
            }
            $sources = $directives['style-src-elem'] ?? $directives['style-src'] ?? $directives['default-src'] ?? null;
            // Next to a nonce or a hash, browsers ignore 'unsafe-inline'.
            $inline = $sources !== null && in_array("'unsafe-inline'", array_map(strtolower(...), $sources), true)
                && preg_grep("/^'(?:nonce|sha256|sha384|sha512)-/i", $sources) === [];
            if ($sources !== null && ! $inline && ! ($nonce !== null && in_array($nonce, $sources, true))) {
                return true;
            }
        }

        return false;
    }

    public static function withLayoutNonce(string $html): string
    {
        return SiteCsp::withNonce($html);
    }

    /** The CMS's own views: `sunrice-cms::entry`. */
    public const PACKAGE_NAMESPACE = 'sunrice-cms';

    /** The site's templates: `cms.collections.show`, in resources/views/cms. */
    public const VIEW_PREFIX = 'cms';

    /**
     * An entry as the editor links to it: its id, its title and the address
     * of its page in the admin. Null for anything that is no entry.
     *
     * @return array{id: int, title: string, edit: string}|null
     */
    public static function entryLink(mixed $entry): ?array
    {
        $translation = $entry instanceof EntryTranslation ? $entry : null;
        $entry = $translation->entry ?? $entry;
        if (! $entry instanceof Entry || ! is_int($entry->getKey()) || ! Route::has('sunrice.admin.cms.entries.edit')) {
            return null;
        }
        $locale = $translation?->locale;

        return [
            'id' => $entry->getKey(),
            'title' => (string) ($translation->title ?? $entry->mainTranslation()->title ?? ''),
            'edit' => route('sunrice.admin.cms.entries.edit', ['entry' => $entry->getKey(), ...($locale === null ? [] : ['locale' => $locale])], false),
        ];
    }

    /**
     * Live pages whose title has these words, in any language: each
     * entry's title, its collection's and the page's path on the site.
     * Of what a plugin hides from visitors (members' pages) only those in
     * collections the person may view in the CMS.
     *
     * @return list<array{id: int, title: string, collection: string, path: string}>
     */
    public static function pages(string $search, ?Authenticatable $user, int $limit = 8): array
    {
        $words = addcslashes($search, '%_\\');
        $found = [];
        $query = EntryTranslation::query()->live()->with('entry.collection')->where('title', 'like', '%'.$words.'%');
        $visibility = app(EntryVisibility::class);
        if ($visibility->active()) {
            $own = CmsAccess::collections($user instanceof Authorizable ? $user : null)->modelKeys();
            $query->where(fn (Builder $query) => $query->whereIn('collection_id', $own)
                ->orWhereIn('id', $visibility->apply(EntryTranslation::query()->select('id'), everyone: true)->toBase()));
        }
        foreach ($query->orderByRaw('length(title)')->limit($limit * 2)->get() as $translation) {
            $path = self::sitePath($translation);
            if ($path !== null && count($found) < $limit) {
                $found[] = ['id' => $translation->id, 'title' => $translation->title, 'collection' => $translation->entry->collection->title, 'path' => $path];
            }
        }

        return $found;
    }

    /**
     * The path of an entry's page on the site in its language, with any
     * query (/about, /id/tentang): null while it has none to open, being
     * not yet live (a draft, or dated to come), in the trash, or of a
     * collection without pages.
     */
    public static function pagePath(EntryTranslation $translation): ?string
    {
        $entry = $translation->entry;
        if (! $translation->isLive() || $entry->trashed() || $entry->collection->trashed()) {
            return null;
        }

        return self::sitePath($translation);
    }

    /** A live translation's page as a path on the site, with any query; null when it has none. */
    private static function sitePath(EntryTranslation $translation): ?string
    {
        $url = $translation->url();
        if ($url === null || ($parts = parse_url($url)) === false) {
            return null;
        }
        $path = $parts['path'] ?? '/';
        $path = $path === '' ? '/' : $path;
        $query = $parts['query'] ?? null;

        return $path.(is_string($query) ? '?'.$query : '');
    }

    /** The site's templates: views "cms.…", in resources/views/cms. */
    public static function templateDirectory(): string
    {
        return rtrim((string) (config('sunrice-visual-editor.paths.templates') ?? Templates::directory()), '/');
    }

    /** Theme files (CSS, JS…) of the site: public/cms, where the starter templates' site.css is. */
    public static function themeDirectory(): string
    {
        return rtrim((string) (config('sunrice-visual-editor.paths.theme') ?? public_path(self::VIEW_PREFIX)), '/');
    }

    /** Where pages link a theme file from: asset('cms/site.css'). */
    public static function themeUrl(string $path): string
    {
        return asset(self::themeFolder().'/'.ltrim($path, '/'));
    }

    /** The theme directory as a path under public/ ("cms"), as pages link it. */
    public static function themeFolder(): string
    {
        $folder = config('sunrice-visual-editor.paths.theme_url');
        if (is_string($folder) && trim($folder, '/') !== '') {
            return trim($folder, '/');
        }
        $public = rtrim(public_path(), '/').'/';
        $directory = self::themeDirectory();

        return str_starts_with($directory, $public) ? substr($directory, strlen($public)) : self::VIEW_PREFIX;
    }

    /**
     * The CMS's own views, shown read-only: the pages it draws when the
     * site has no template for them (sunrice-cms::entry …) and the views of
     * its Blade components.
     *
     * @return list<string>
     */
    public static function packageViewDirectories(): array
    {
        $finder = View::getFinder();
        $hints = $finder instanceof FileViewFinder ? $finder->getHints() : [];

        return array_values(array_filter((array) ($hints[self::PACKAGE_NAMESPACE] ?? []), is_dir(...)));
    }

    /**
     * The views that draw the site's pages, as View::composer() takes
     * them: the site's own (under each of `sunrice-cms.site.template_prefixes`)
     * and the CMS's pages, not its mail.
     *
     * @return list<string>
     */
    public static function pageViews(): array
    {
        $prefixes = config('sunrice-cms.site.template_prefixes', ['cms.', 'pages.']);
        $site = is_array($prefixes) ? array_map(fn (mixed $prefix): string => rtrim((string) $prefix, '.').'.*', array_filter($prefixes, is_string(...))) : ['*'];

        return array_values(array_unique([self::VIEW_PREFIX.'.*', ...$site, ...array_map(fn (string $view) => self::PACKAGE_NAMESPACE.'::'.$view, ['entry', 'listing', 'term', 'taxonomy-index', 'search'])]));
    }

    /**
     * The view each collection's and taxonomy's pages use right now.
     *
     * @return list<array{view: string, role: 'entry'|'listing'|'term'|'index'|'search', subject: 'collection'|'taxonomy'|'site', handle: string}>
     */
    public static function templateMap(): array
    {
        $map = Templates::map();
        $uses = [];
        $collections = is_array($map['collections'] ?? null) ? $map['collections'] : [];
        foreach ($collections as $handle => $pages) {
            foreach (['entry_page' => 'entry', 'listing_page' => 'listing'] as $key => $role) {
                if (is_array($pages) && isset($pages[$key]['uses'])) {
                    $uses[] = ['view' => (string) $pages[$key]['uses'], 'role' => $role, 'subject' => 'collection', 'handle' => (string) $handle];
                }
            }
        }
        foreach (['taxonomies' => 'term', 'taxonomy_indexes' => 'index'] as $key => $role) {
            $taxonomies = is_array($map[$key] ?? null) ? $map[$key] : [];
            foreach ($taxonomies as $handle => $page) {
                if (is_array($page) && isset($page['uses'])) {
                    $uses[] = ['view' => (string) $page['uses'], 'role' => $role, 'subject' => 'taxonomy', 'handle' => (string) $handle];
                }
            }
        }
        if (is_array($map['search'] ?? null) && isset($map['search']['uses'])) {
            $uses[] = ['view' => (string) $map['search']['uses'], 'role' => 'search', 'subject' => 'site', 'handle' => 'search'];
        }

        return $uses;
    }

    /**
     * Keeps a copy of a file about to be changed, beside the ones the CMS
     * keeps for templates written by AI agents. Returns the copy's path.
     *
     * @param  string  $file  absolute path of the file
     * @param  string  $relative  its path inside the template or theme directory
     * @param  'templates'|'theme'  $kind
     */
    public static function backup(string $file, string $relative, string $kind = 'templates'): string
    {
        $now = date('Y-m-d_His');
        $place = fn (string $stamp): string => self::backups($stamp, $relative, $kind);
        // A second save of the same file within the second gets a place of its own.
        $target = $place($now);
        for ($n = 2; is_file($target); $n++) {
            $target = $place($now.'-'.$n);
        }
        Files::directory(dirname($target));
        File::copy($file, $target);

        return $target;
    }

    /**
     * Where the copy of a file made at a time is kept:
     * storage/app/sunrice-cms/template-backups/{time}/cms/{path}, or
     * public-cms/{path} for a theme file. A time of "*" is a pattern for
     * all of them.
     *
     * @param  'templates'|'theme'  $kind
     */
    public static function backups(string $time, string $relative, string $kind = 'templates'): string
    {
        $folder = $kind === 'theme' ? 'public-'.str_replace('/', '-', self::themeFolder()) : self::VIEW_PREFIX;

        return storage_path('app/sunrice-cms/template-backups/'.$time.'/'.$folder.'/'.ltrim($relative, '/'));
    }

    /**
     * ` nonce="…"` for a tag the editor adds to a page of the site, when
     * the site sends a Content-Security-Policy that asks for one
     * (sunrice-cms.site.csp); '' otherwise.
     */
    public static function nonceAttribute(): string
    {
        $nonce = SiteCsp::nonce();

        return $nonce === '' ? '' : ' nonce="'.e($nonce).'"';
    }

    /** A template or a theme file changed: pages the CMS keeps for visitors are drawn again. */
    public static function changed(string $what): void
    {
        app(SiteCache::class)->changed('visual editor: '.$what, SiteCache::PAGES);
    }

    /**
     * Field definitions with fieldset includes expanded.
     *
     * @param  string  $kind  collection, listing, fieldset, taxonomy, index (a taxonomy's index page) or global; anything else has no fields
     * @return list<array<string, mixed>> each with handle, type, label and, when set, config and fields
     */
    public static function fields(string $kind, string $handle): array
    {
        $schema = match ($kind) {
            'collection' => Collection::query()->where('handle', $handle)->first()?->schema(),
            'listing' => Collection::query()->where('handle', $handle)->first()?->listingSchema(),
            'fieldset' => Fieldset::query()->where('handle', $handle)->first()?->schema(),
            'taxonomy' => Taxonomy::query()->where('handle', $handle)->first()?->schema(),
            'index' => Taxonomy::query()->where('handle', $handle)->first()?->indexSchema(),
            'global' => GlobalSet::query()->where('handle', $handle)->first()?->schema(),
            default => null,
        };

        return $schema instanceof Schema ? self::clean($schema->fields()) : [];
    }

    /**
     * Native CMS editors for content values and field definitions. No values
     * are read here, and visual-editor permissions grant no CMS permissions.
     *
     * @return array{sources: array<string, array<string, mixed>>, entry: array<string, mixed>|null, manage: list<array{label: string, url: string}>}
     */
    public static function fieldEditors(mixed $user, int $entryId = 0, ?string $locale = null): array
    {
        $sources = [];
        $current = null;
        if (! $user instanceof Authorizable) {
            return ['sources' => $sources, 'entry' => $current, 'manage' => []];
        }
        $link = fn (string $name, array $parameters): ?string => Route::has($name) ? route($name, $parameters, false) : null;
        $blueprints = $user->can('cms.blueprints.update') ? Blueprint::query()->get(['handle', 'title'])->keyBy('handle') : collect();
        $definitions = function (array $handles) use ($blueprints, $link): array {
            $links = [];
            foreach (array_unique(array_filter($handles, is_string(...))) as $handle) {
                $blueprint = $blueprints->get($handle);
                $url = $blueprint === null ? null : $link('sunrice.admin.cms.blueprints.edit', ['blueprint' => $handle]);
                if ($url !== null) {
                    $links[] = ['label' => (string) __('Edit fields: :title', ['title' => $blueprint->title]), 'url' => $url];
                }
            }

            return $links;
        };
        $language = $locale === null ? [] : ['locale' => $locale];
        foreach (Collection::query()->orderBy('title')->get() as $collection) {
            $canView = CmsAccess::entries($user, 'view', $collection);
            $sources['collection:'.$collection->handle] = ['title' => $collection->title,
                'values' => $canView ? $link('sunrice.admin.cms.collections.entries.index', ['collection' => $collection->handle, ...$language]) : null,
                'definitions' => $definitions($collection->allowedBlueprints())];
            $sources['listing:'.$collection->handle] = ['title' => (string) __('Listing: :title', ['title' => $collection->title]),
                'values' => $canView ? $link('sunrice.admin.cms.collections.listing.edit', ['collection' => $collection->handle, ...$language]) : null,
                'definitions' => $definitions([$collection->listing_blueprint])];
        }
        foreach (Taxonomy::query()->orderBy('title')->get() as $taxonomy) {
            $canView = CmsAccess::terms($user, 'view', $taxonomy);
            $sources['taxonomy:'.$taxonomy->handle] = ['title' => $taxonomy->title,
                'values' => $canView ? $link('sunrice.admin.cms.taxonomies.terms.index', ['taxonomy' => $taxonomy->handle, ...$language]) : null,
                'definitions' => $definitions([$taxonomy->blueprint])];
            $sources['index:'.$taxonomy->handle] = ['title' => (string) __('Index: :title', ['title' => $taxonomy->title]),
                'values' => $canView ? $link('sunrice.admin.cms.taxonomies.index-page.edit', ['taxonomy' => $taxonomy->handle, ...$language]) : null,
                'definitions' => $definitions([$taxonomy->index_blueprint])];
        }
        foreach (GlobalSet::query()->orderBy('title')->get() as $set) {
            $sources['global:'.$set->handle] = ['title' => $set->title,
                'values' => $user->can('cms.globals.view') ? $link('sunrice.admin.cms.globals.values.edit', ['set' => $set->handle, ...$language]) : null,
                'definitions' => $definitions([$set->blueprint])];
        }
        if ($user->can('cms.fieldsets.update')) {
            foreach (Fieldset::query()->orderBy('title')->get() as $set) {
                $url = $link('sunrice.admin.cms.fieldsets.edit', ['fieldset' => $set->handle]);
                $sources['fieldset:'.$set->handle] = ['title' => $set->title, 'values' => null,
                    'definitions' => $url === null ? [] : [['label' => (string) __('Edit fields: :title', ['title' => $set->title]), 'url' => $url]]];
            }
        }
        if ($user->can('cms.menus.view')) {
            foreach (Menu::query()->orderBy('title')->get() as $menu) {
                $sources['menu:'.$menu->handle] = ['title' => $menu->title,
                    'values' => $link('sunrice.admin.cms.menus.links.edit', ['menu' => $menu->handle, ...$language]), 'definitions' => []];
            }
        }
        $entry = $entryId > 0 ? Entry::query()->with('collection')->find($entryId) : null;
        if ($entry !== null && ! $entry->collection->trashed() && CmsAccess::entries($user, 'view', $entry->collection, $entry, $locale)) {
            $translation = $locale === null ? $entry->mainTranslation() : $entry->translations()->where('locale', $locale)->first();
            if ($translation !== null) {
                $current = ['title' => $translation->title,
                    'values' => $link('sunrice.admin.cms.entries.edit', ['entry' => $entry->getKey(), 'locale' => $translation->locale]),
                    'definitions' => $definitions([$entry->blueprintHandle()])];
            }
        }

        $manage = [];
        foreach (['blueprints' => __('Blueprints'), 'fieldsets' => __('Fieldsets')] as $area => $label) {
            $url = $user->can('cms.'.$area.'.view') ? $link('sunrice.admin.cms.'.$area.'.index', []) : null;
            if ($url !== null) {
                $manage[] = ['label' => $label.' ↗', 'url' => $url];
            }
        }

        return ['sources' => array_filter($sources, fn (array $source): bool => $source['values'] !== null || $source['definitions'] !== []), 'entry' => $current, 'manage' => $manage];
    }

    /**
     * `single`: whether each entry has a page of its own, and so a URL.
     *
     * @return list<array{handle: string, title: string, single: bool}>
     */
    public static function collections(): array
    {
        return Collection::query()->orderBy('title')->get()
            ->map(fn (Collection $collection) => ['handle' => $collection->handle, 'title' => $collection->title, 'single' => $collection->route !== null])
            ->values()->all();
    }

    /**
     * `archive`: whether each term has a page of its own, and so a URL that leads somewhere.
     *
     * @return list<array{handle: string, title: string, archive: bool}>
     */
    public static function taxonomies(): array
    {
        return Taxonomy::query()->orderBy('title')->get()
            ->map(fn (Taxonomy $taxonomy) => ['handle' => $taxonomy->handle, 'title' => $taxonomy->title, 'archive' => $taxonomy->hasTermPages()])
            ->values()->all();
    }

    /** @return list<array{handle: string, title: string}> */
    public static function fieldsets(): array
    {
        return Fieldset::query()->orderBy('title')->get()
            ->map(fn (Fieldset $fieldset) => ['handle' => (string) $fieldset->handle, 'title' => (string) $fieldset->title])
            ->values()->all();
    }

    /**
     * The built-in field type a type stores and hands to templates like:
     * itself, or for a site's custom field the type it is built on.
     */
    public static function baseType(string $type): string
    {
        $types = app(FieldTypes::class);
        for ($depth = 0; $depth < 5 && $types->has($type); $depth++) {
            $field = $types->get($type);
            if (! $field instanceof CustomField) {
                break;
            }
            $type = $field->baseType();
        }

        return $type;
    }

    /** @return list<array{handle: string, title: string}> */
    public static function forms(): array
    {
        return Form::query()->orderBy('title')->get()
            ->map(fn (Form $form) => ['handle' => $form->handle, 'title' => $form->title])
            ->values()->all();
    }

    /** @return list<array{handle: string, title: string}> */
    public static function globals(): array
    {
        return GlobalSet::query()->orderBy('title')->get()
            ->map(fn (GlobalSet $set) => ['handle' => $set->handle, 'title' => $set->title])
            ->values()->all();
    }

    /** @return list<array{handle: string, title: string}> */
    public static function menus(): array
    {
        return Menu::query()->orderBy('title')->get()
            ->map(fn (Menu $menu) => ['handle' => $menu->handle, 'title' => $menu->title])
            ->values()->all();
    }

    /**
     * Field definitions as plain arrays, without what only the admin's
     * editor reads.
     *
     * @param  list<CmsField>  $fields
     * @return list<array<string, mixed>>
     */
    private static function clean(array $fields): array
    {
        $clean = [];
        foreach ($fields as $field) {
            $clean[] = array_filter([
                'handle' => $field->handle,
                'type' => $field->type,
                'label' => $field->label !== '' ? $field->label : $field->handle,
                'config' => $field->config,
                'fields' => self::clean($field->fields),
            ], fn ($value) => $value !== []);
        }

        return $clean;
    }
}
