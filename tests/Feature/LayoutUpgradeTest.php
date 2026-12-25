<?php

declare(strict_types=1);

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * A site that already has drafts and releases runs the newer migrations: on
 * the database the tests run on, in tables of its own beside theirs.
 */

pest()->group('databases');

/** @return array<string, string> its name => its file */
function layoutMigrations(): array
{
    $files = [];
    foreach (glob(__DIR__.'/../../database/migrations/*.php') as $file) {
        $files[basename($file, '.php')] = $file;
    }

    return $files;
}

it('keeps every stored draft, review and release through an upgrade, and back', function () {
    $name = DB::getDefaultConnection();
    config(['database.connections.upgrade' => ['prefix' => 'upg_', 'prefix_indexes' => true] + config('database.connections.'.$name)]);
    if (DB::connection()->getDriverName() === 'sqlite') {
        config(['database.connections.upgrade.database' => ':memory:']);
    }
    DB::setDefaultConnection('upgrade');
    $migrations = array_map(static fn (string $file): object => require $file, layoutMigrations());
    try {
        // As it was installed with the first version that had layouts.
        $first = array_slice($migrations, 0, 5);
        array_walk($first, static fn (object $migration) => $migration->up());
        $rows = [
            'sve_layout_heads' => ['scope' => 's', 'actor' => '1', 'workspace' => 'main', 'revision' => '01900000-0000-7000-8000-000000000001'],
            'sve_layout_revisions' => ['id' => '01900000-0000-7000-8000-000000000001', 'scope' => 's', 'actor' => '1', 'workspace' => 'main', 'operation' => '01900000-0000-7000-8000-000000000002', 'parent' => null,
                'schema_version' => 1, 'digest' => hash('sha256', $tree = json_encode([['title' => 'Kebun — 花 “quoted”', 'text' => str_repeat('x', 60000)]], JSON_UNESCAPED_UNICODE)),
                'tree' => $tree, 'created_at' => '2026-12-20 10:00:00'],
            'sve_layout_reviews' => ['revision' => '01900000-0000-7000-8000-000000000001', 'scope' => 's', 'reviewer' => '2', 'requested_at' => '2026-12-20 10:01:00'],
            'sve_layout_approvals' => ['revision' => '01900000-0000-7000-8000-000000000001', 'scope' => 's', 'reviewer' => '2', 'expected_epoch' => null, 'fingerprint' => 'f', 'expires_at' => '2026-12-21 10:00:00'],
            'sve_layout_releases' => ['id' => '01900000-0000-7000-8000-000000000003', 'scope' => 's', 'revision' => '01900000-0000-7000-8000-000000000001', 'schema_version' => 1, 'renderer_version' => 'v1',
                'css' => $css = str_repeat('.a{color:red}', 4000), 'css_digest' => hash('sha256', $css), 'created_at' => '2026-12-20 10:02:00'],
            'sve_layout_active' => ['scope' => 's', 'release' => '01900000-0000-7000-8000-000000000003', 'epoch' => '01900000-0000-7000-8000-000000000004'],
        ];
        foreach ($rows as $table => $row) {
            DB::table($table)->insert($row);
        }
        $same = function () use ($rows): void {
            foreach ($rows as $table => $row) {
                $stored = array_intersect_key((array) DB::table($table)->sole(), $row);
                expect(array_map(static fn (mixed $value): ?string => $value === null ? null : rtrim((string) $value), $stored))
                    ->toEqual(array_map(static fn (mixed $value): ?string => $value === null ? null : (string) $value, $row));
            }
        };
        $newer = array_slice($migrations, 5);
        array_walk($newer, static fn (object $migration) => $migration->up());
        $same();
        expect(DB::table('sve_layout_releases')->sole()->html)->toBeNull();

        // Reviews from before have no name and no note, and going back takes only those of later ones.
        expect(DB::table('sve_layout_reviews')->sole())->name->toBeNull()->note->toBeNull()->returned_at->toBeNull();
        DB::table('sve_layout_reviews')->update(['name' => 'January', 'note' => 'Kurang “jelas” — 花', 'returned_at' => '2026-12-21 10:00:00', 'requested_at' => '2026-12-20 10:01:00']);
        $reversed = array_reverse($newer);
        array_walk($reversed, static fn (object $migration) => $migration->down());
        $same();
        array_walk($newer, static fn (object $migration) => $migration->up());
        $same();
    } finally {
        foreach (['layout_heads', 'layout_revisions', 'layout_reviews', 'layout_approvals', 'layout_active', 'layout_releases', 'layout_audit', 'canvas_drafts', 'canvas_projects', 'canvas_history'] as $table) {
            Schema::dropIfExists('sve_'.$table);
        }
        DB::setDefaultConnection($name);
    }
});
