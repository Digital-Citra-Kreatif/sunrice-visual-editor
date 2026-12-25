<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Tests\Support;

/** A database other processes can open too: a file instead of SQLite's memory. Others are shared already. */
trait WithSharedDatabase
{
    protected function defineEnvironment($app): void
    {
        parent::defineEnvironment($app);
        $connection = 'database.connections.'.$app['config']->get('database.default');
        if ($app['config']->get($connection.'.database') !== ':memory:') {
            return;
        }
        $file = sys_get_temp_dir().'/sve-shared-'.getmypid().'.sqlite';
        if (! is_file($file)) {
            touch($file);
            register_shutdown_function(static fn () => array_map(static fn (string $left): bool => @unlink($left), glob($file.'*') ?: []));
        }
        $app['config']->set($connection.'.database', $file);
    }
}
