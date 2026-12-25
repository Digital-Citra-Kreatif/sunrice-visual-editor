<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Tests\Support;

use Spatie\ResponseCache\ResponseCacheServiceProvider;

/** The CMS's whole-page cache, where its package is installed (the CMS suggests it, this package doesn't need it). */
trait WithPageCache
{
    protected function defineEnvironment($app): void
    {
        parent::defineEnvironment($app);
        if (class_exists(ResponseCacheServiceProvider::class)) {
            $app['config']->set(['sunrice-cms.cache.pages' => true, 'app.url' => 'http://localhost',
                'cache.default' => 'array', 'responsecache.cache.store' => 'array', 'responsecache.cache_store' => 'array']);
        }
    }
}
