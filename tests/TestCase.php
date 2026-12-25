<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Tests;

use FilesystemIterator;
use Illuminate\Filesystem\Filesystem;
use Illuminate\Foundation\Testing\LazilyRefreshDatabase;
use Orchestra\Testbench\TestCase as Orchestra;
use Spatie\Honeypot\HoneypotServiceProvider;
use Spatie\ResponseCache\ResponseCacheServiceProvider;
use Sunrice\Admin\AdminServiceProvider;
use Sunrice\Cms\CmsServiceProvider;
use Sunrice\VisualEditor\VisualEditorServiceProvider;
use Workbench\App\Models\User;
use Workbench\App\Providers\AdminPanelProvider;

class TestCase extends Orchestra
{
    use LazilyRefreshDatabase;

    private static ?string $workerBasePath = null;

    private static ?string $workerDatabase = null;

    /** Whether the editor is on for this test; set before the app boots. */
    protected bool $editorEnabled = true;

    public static function applicationBasePath(): string
    {
        $token = getenv('TEST_TOKEN');
        if ($token === false || $token === '') {
            return parent::applicationBasePath();
        }

        if (self::$workerBasePath !== null && is_dir(self::$workerBasePath)) {
            return self::$workerBasePath;
        }

        $source = parent::applicationBasePath();
        $target = sys_get_temp_dir().'/sunrice-visual-editor-skeleton-'.$token.'-'.getmypid();
        $files = new Filesystem;
        $files->deleteDirectory($target);
        $files->ensureDirectoryExists($target);
        // Testbench or Composer can link the skeleton's vendor to the enclosing
        // project vendor. Recursing into it would copy the skeleton into itself.
        foreach (new FilesystemIterator($source) as $item) {
            if ($item->getFilename() === 'vendor') {
                continue;
            }
            $destination = $target.'/'.$item->getFilename();
            $copied = $item->isDir()
                ? $files->copyDirectory($item->getPathname(), $destination)
                : $files->copy($item->getPathname(), $destination);
            if (! $copied) {
                throw new \RuntimeException('The isolated Testbench skeleton could not be copied.');
            }
        }
        // Laravel resolves the compiled view path with realpath during bootstrap.
        $files->ensureDirectoryExists($target.'/storage/framework/views');

        self::$workerBasePath = $target;

        register_shutdown_function(static function () use ($target): void {
            (new Filesystem)->deleteDirectory($target);
        });

        return $target;
    }

    private static function workerDatabase(): string
    {
        if (self::$workerDatabase !== null && is_file(self::$workerDatabase)) {
            return self::$workerDatabase;
        }

        $token = getenv('TEST_TOKEN');
        $suffix = ($token !== false && $token !== '' ? $token.'-' : '').getmypid();
        $path = sys_get_temp_dir().'/sunrice-visual-editor-db-'.$suffix.'.sqlite';
        @unlink($path);
        touch($path);

        self::$workerDatabase = $path;

        register_shutdown_function(static function () use ($path): void {
            @unlink($path);
            @unlink($path.'-wal');
            @unlink($path.'-shm');
        });

        return $path;
    }

    protected function getPackageProviders($app): array
    {
        return [
            AdminServiceProvider::class,
            CmsServiceProvider::class,
            HoneypotServiceProvider::class,
            VisualEditorServiceProvider::class,
            AdminPanelProvider::class,
            // Where it is installed the CMS puts it before every page, on or off.
            ...(class_exists(ResponseCacheServiceProvider::class) ? [ResponseCacheServiceProvider::class] : []),
        ];
    }

    protected function defineEnvironment($app): void
    {
        if ($app['config']->get('database.default') === 'sqlite'
            && $app['config']->get('database.connections.sqlite.database') === ':memory:') {
            $app['config']->set('database.connections.sqlite.database', self::workerDatabase());
        }

        $app['config']->set('auth.providers.users.model', User::class);
        $app['config']->set('app.key', 'base64:2fl+Ktvkfl+Fve4Qp/sF3rJf2fDR2lHo4SY9mZhJb+s=');
        $app['config']->set('inertia.testing.ensure_pages_exist', false);
        // No calls to Have I Been Pwned from the tests.
        $app['config']->set('sunrice-admin.auth.password_uncompromised', false);
        $app['config']->set('sunrice-visual-editor.enabled', $this->editorEnabled);
        $app['config']->set('sunrice-visual-editor.source_writes', true);
    }

    /**
     * Testbench rolls its migrations back after the test's own transaction ended,
     * which opens another one that nobody ends: on MySQL and PostgreSQL the next
     * test would wait for its locks forever.
     */
    protected function tearDown(): void
    {
        $database = $this->app?->make('db');
        parent::tearDown();
        foreach ($database?->getConnections() ?? [] as $connection) {
            $connection->disconnect();
        }
    }

    protected function defineDatabaseMigrations(): void
    {
        $this->loadMigrationsFrom(__DIR__.'/../workbench/database/migrations');
    }
}
