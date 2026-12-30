<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Closure;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use stdClass;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Support\SunriceBridge;
use Throwable;

final class Releases
{
    /** What the audit log calls a version that went live. */
    public const WENT_LIVE = ['activate', 'activate-over', 'rollback'];

    /** Where two people who publish at the same moment were tried, in the `databases` job. */
    public const DATABASES = ['sqlite', 'mysql', 'mariadb', 'pgsql'];

    /**
     * Why visitors get the original page on this site whatever is published,
     * in words for the publishing screen; null when they get what is live.
     * What only makes the next publish unsafe is refusal()'s: it takes no page down.
     */
    public static function obstacle(Scope $scope): ?string
    {
        return match (true) {
            ! Access::enabled() => __('The visual editor is switched off for this site.'),
            config('sunrice-visual-editor.layout_activation') !== true => __('Publishing from here is switched off for this site.'),
            config('sunrice-visual-editor.layout.verified_host') !== $scope->host => __('This address is not the one set up for publishing.'),
            self::production() && config('sunrice-visual-editor.layout_production') !== true => __('Publishing from here is not switched on for this live site.'),
            SunriceBridge::layoutStylesBlocked() => __('The site’s security policy blocks the layout’s styles.'),
            default => null,
        };
    }

    /** Why nothing can be published on this site now; null when it can. */
    public static function refusal(Scope $scope): ?string
    {
        return self::obstacle($scope) ?? match (true) {
            ! in_array(DB::connection()->getDriverName(), self::DATABASES, true) => __('Publishing from here doesn’t support this site’s database.'),
            self::rendererVersion() === null => __('The version name of this site’s design is missing from its settings.'),
            SunriceBridge::layoutCacheForeign() => __('The site keeps whole pages in a way that would go on showing the old layout.'),
            // What the preflight found right may have changed since.
            self::production() && Preflight::application() !== [] => Preflight::application()[0],
            ! self::supportsRateLimiter() => __('The site can’t limit how often people try, because its cache doesn’t keep that count.'),
            default => null,
        };
    }

    public static function available(Scope $scope): bool
    {
        return self::refusal($scope) === null;
    }

    /**
     * Tells the page cache what is live on these pages when it hasn't heard
     * it yet, after that is committed, and remembers that it was told. A
     * publish that was interrupted in between is caught up the next time.
     */
    public static function settle(Scope ...$scopes): bool
    {
        try {
            $untold = DB::table('sve_layout_active')->whereIn('scope', array_map(static fn (Scope $scope): string => $scope->key(), $scopes))->whereNotNull('epoch')
                ->where(static fn (Builder $query) => $query->whereNull('announced')->orWhereColumn('announced', '<>', 'epoch'))->pluck('epoch', 'scope');
            if ($untold->isNotEmpty()) {
                SunriceBridge::layoutChanged();
            }
            foreach ($untold as $scope => $epoch) {
                DB::table('sve_layout_active')->where(['scope' => $scope, 'epoch' => $epoch])->update(['announced' => $epoch]);
            }
        } catch (Throwable $failure) {
            logger()->error('Visual editor: the page cache could not be told about a published layout', [
                'pages' => array_map(static fn (Scope $scope): string => $scope->host.$scope->path, $scopes), 'exception' => $failure::class, 'code' => $failure->getCode(),
            ]);

            return false;
        }

        return true;
    }

    /** Every site that isn't known to be another kind of copy. */
    private static function production(): bool
    {
        return ! in_array(app()->environment(), ['local', 'testing', 'staging'], true);
    }

    public static function supportsRateLimiter(): bool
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

    /**
     * Does the work while nobody else approves, publishes or sends back a version of this page.
     *
     * @template T
     *
     * @param  Closure(): T  $work
     * @return T
     */
    public static function alone(Scope $scope, Closure $work): mixed
    {
        // Before the transaction: inside it, an existing row would first be shared by everyone who waits.
        DB::table('sve_layout_active')->insertOrIgnore(['scope' => $scope->key()]);

        return DB::transaction(static function () use ($scope, $work): mixed {
            // Changes nothing. A write takes the lock on every database, SQLite's included.
            self::state($scope)->update(['scope' => $scope->key()]);

            return $work();
        }, 3);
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
