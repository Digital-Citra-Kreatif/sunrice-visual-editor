<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use stdClass;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Support\SunriceBridge;

final class Releases
{
    public static function publisher(Scope $scope, ?Authenticatable $user): bool
    {
        $publishers = config('sunrice-visual-editor.layout.publishers', []);

        return Access::may($user, Access::PUBLISH)
            && is_array($publishers)
            && in_array(Scope::actor($user), array_map('strval', $publishers), true);
    }

    public static function configured(Scope $scope): bool
    {
        return config('sunrice-visual-editor.layout_activation') === true
            && config('sunrice-visual-editor.layout.verified_host') === $scope->host
            && in_array(app()->environment(), ['local', 'testing', 'staging'], true)
            && DB::connection()->getDriverName() === 'sqlite'
            && self::rendererVersion() !== null;
    }

    public static function available(Scope $scope): bool
    {
        return self::configured($scope) && SunriceBridge::layoutCacheIsBypassed() && self::supportsRateLimiter();
    }

    private static function supportsRateLimiter(): bool
    {
        $name = config('cache.limiter') ?? config('cache.default');
        $store = config('cache.stores.'.$name);
        if (! is_array($store)) {
            return false;
        }
        if (($store['driver'] ?? null) !== 'database') {
            return match ($store['driver'] ?? null) {
                'redis', 'file' => true,
                'array' => app()->environment('testing'),
                default => false,
            };
        }

        // A database limiter increments with a read and write inside a transaction.
        // SQLite's deferred read can fail to upgrade when another editor has committed.
        $connection = DB::connection($store['connection'] ?? null);

        return $connection->getDriverName() !== 'sqlite'
            || strtoupper((string) $connection->getConfig('transaction_mode')) === 'IMMEDIATE';
    }

    public static function rendererVersion(): ?string
    {
        $version = config('sunrice-visual-editor.layout.renderer_version');

        return is_string($version) && $version !== '' && strlen($version) <= 120 ? $version : null;
    }

    public static function state(Scope $scope): Builder
    {
        return DB::table('sve_layout_active')->where('scope', $scope->key());
    }

    public static function all(Scope $scope): Builder
    {
        return DB::table('sve_layout_releases')->where('scope', $scope->key());
    }

    public static function approvals(Scope $scope): Builder
    {
        return DB::table('sve_layout_approvals')->where('scope', $scope->key());
    }

    public static function audit(Scope $scope): Builder
    {
        return DB::table('sve_layout_audit')->where('scope', $scope->key());
    }

    public static function selected(Scope $scope): ?stdClass
    {
        // Read pointer and artifact in the same database snapshot.
        return DB::table('sve_layout_active as active')
            ->join('sve_layout_releases as release', 'release.id', '=', 'active.release')
            ->where('active.scope', $scope->key())
            ->whereColumn('active.scope', 'release.scope')
            ->first(['release.*']);
    }

    public static function record(Scope $scope, string $actor, string $action, ?string $revision, ?string $from, ?string $to, int $started): void
    {
        DB::table('sve_layout_audit')->insert([
            'scope' => $scope->key(), 'actor' => $actor, 'action' => $action,
            'revision' => $revision, 'from_release' => $from, 'to_release' => $to,
            'elapsed_ms' => (int) ((hrtime(true) - $started) / 1e6), 'occurred_at' => now(),
        ]);
    }

    /** @param array{html: string, css: string, dependencies: string} $rendered */
    public static function fingerprint(stdClass $revision, array $rendered): string
    {
        $parts = [self::rendererVersion(), $revision->schema_version, $revision->digest, $rendered];
        if (str_starts_with($revision->workspace, 'f5ed1700-') && ImportRelease::enabled()) {
            // Private preview receipts and approvals must not become release approvals.
            $parts[] = ImportRelease::pages() ? 'local-page-import-v1' : 'local-static-import-v1';
        }

        return hash('sha256', serialize($parts));
    }
}
