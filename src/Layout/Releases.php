<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\Auth;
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

    /** Why this site shows no published layout at all, in words for the publishing screen; null when it does. */
    public static function obstacle(Scope $scope): ?string
    {
        return match (true) {
            config('sunrice-visual-editor.layout_activation') !== true => 'Publishing from here is switched off for this site.',
            config('sunrice-visual-editor.layout.verified_host') !== $scope->host => 'This address is not the one set up for publishing.',
            ! in_array(app()->environment(), ['local', 'testing', 'staging'], true) => 'Publishing from here works on a local or staging site only.',
            DB::connection()->getDriverName() !== 'sqlite' => 'Publishing from here doesn’t support this site’s database yet.',
            self::rendererVersion() === null => 'The version name of this site’s design is missing from its settings.',
            ! SunriceBridge::layoutCacheIsBypassed() => 'The site’s page cache is on, or its security policy blocks the layout’s styles.',
            default => null,
        };
    }

    public static function available(Scope $scope): bool
    {
        return self::obstacle($scope) === null && self::supportsRateLimiter();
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

    /**
     * Whether the person who approved a layout could still do so.
     *
     * @param  list<array<string, mixed>>  $tree
     */
    public static function mayApprove(Scope $scope, string $reviewer, array $tree): bool
    {
        $user = Auth::createUserProvider(config('auth.guards.'.Access::guard().'.provider'))?->retrieveById($reviewer);

        return $user !== null && $scope->reviewer($user) && SunriceBridge::mayUseLayoutMedia($user, $tree)
            && SunriceBridge::layoutFields($scope, $user) !== null;
    }

    public static function audit(Scope $scope): Builder
    {
        return DB::table('sve_layout_audit')->where('scope', $scope->key());
    }

    public static function selected(Scope $scope): ?stdClass
    {
        // Read pointer and artifact in the same database snapshot.
        return self::artifacts($scope)
            ->join('sve_layout_active as active', 'active.release', '=', 'release.id')
            ->where('active.scope', $scope->key())->first();
    }

    public static function find(Scope $scope, string $id): ?stdClass
    {
        return self::artifacts($scope)->where('release.id', $id)->first();
    }

    /** Releases with the workspace their sections came from. */
    private static function artifacts(Scope $scope): Builder
    {
        return DB::table('sve_layout_releases as release')
            ->leftJoin('sve_layout_revisions as revision', 'revision.id', '=', 'release.revision')
            ->where('release.scope', $scope->key())
            ->select(['release.*', 'revision.workspace', 'revision.actor']);
    }

    /**
     * Whether another version went live after this draft was started, so that
     * publishing the draft would undo it. A draft that went live itself and was
     * worked on since has everything of it.
     */
    public static function overtaken(stdClass $draft, ?stdClass $active): bool
    {
        return $active !== null && $draft->release !== $active->id
            && ! ($active->actor === $draft->actor && $active->workspace === $draft->workspace);
    }

    public static function record(Scope $scope, string $actor, string $action, ?string $revision, ?string $from, ?string $to, int $started): void
    {
        DB::table('sve_layout_audit')->insert([
            'scope' => $scope->key(), 'actor' => $actor, 'action' => $action,
            'revision' => $revision, 'from_release' => $from, 'to_release' => $to,
            'elapsed_ms' => (int) ((hrtime(true) - $started) / 1e6), 'occurred_at' => now(),
        ]);
    }

    /** @param array{html: string, css: string, dependencies: string, ...} $rendered */
    public static function fingerprint(stdClass $revision, array $rendered): string
    {
        $parts = [self::rendererVersion(), $revision->schema_version, $revision->digest,
            ['html' => $rendered['html'], 'css' => $rendered['css'], 'dependencies' => $rendered['dependencies']]];
        if (str_starts_with($revision->workspace, 'f5ed1700-') && ImportRelease::enabled()) {
            // Private preview receipts and approvals must not become release approvals.
            $parts[] = ImportRelease::pages() ? 'local-page-import-v1' : 'local-static-import-v1';
        }

        return hash('sha256', serialize($parts));
    }
}
