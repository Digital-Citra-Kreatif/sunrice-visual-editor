<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Support;

use Illuminate\Http\Request;
use Sunrice\Cms\Site\PageCacheProfile as CmsPageCacheProfile;
use Sunrice\VisualEditor\Layout\ImportRelease;

/**
 * The CMS's page cache on a site that publishes layouts. Kept pages belong to
 * the settings they were drawn under, so changing one, taking a page out or
 * switching something off works at once, and so does changing it back. A site
 * with a profile of its own extends this one.
 *
 * @api
 */
class PageCacheProfile extends CmsPageCacheProfile
{
    public function useCacheNameSuffix(Request $request): string
    {
        $settings = array_filter((array) config('sunrice-visual-editor'), static fn (int|string $key): bool => $key === 'enabled' || str_starts_with((string) $key, 'layout'), ARRAY_FILTER_USE_KEY);

        // What imported pages need is asked for whole: it includes more than settings.
        return parent::useCacheNameSuffix($request).'-'.hash('xxh128', serialize([$settings, app()->environment(), ImportRelease::enabled(), ImportRelease::pages()]));
    }
}
