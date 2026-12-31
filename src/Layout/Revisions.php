<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Closure;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use stdClass;

final class Revisions
{
    public static function head(Scope $scope, string $actor, string $workspace): Builder
    {
        return DB::table('sve_layout_heads')->where(['scope' => $scope->key(), 'actor' => $actor, 'workspace' => $workspace]);
    }

    public static function all(Scope $scope): Builder
    {
        return DB::table('sve_layout_revisions')->where('scope', $scope->key());
    }

    public static function get(Scope $scope, ?string $id): ?stdClass
    {
        return $id === null ? null : self::all($scope)->where('id', $id)->first();
    }

    public static function reviews(Scope $scope): Builder
    {
        return DB::table('sve_layout_reviews')->where('scope', $scope->key());
    }

    /**
     * What became of a version that was sent for review. Some databases set the first
     * timestamp of a row anew whenever it changes: when it was sent stays as it was.
     *
     * @param  array<string, mixed>  $values
     */
    public static function mark(Scope $scope, string $revision, array $values): void
    {
        self::reviews($scope)->where('revision', $revision)->update($values + ['requested_at' => DB::raw('requested_at')]);
    }

    /**
     * The versions waiting for one of the page's reviewers, newest first: other people's.
     *
     * @return list<string>
     */
    public static function requested(Scope $scope, string $reviewer): array
    {
        return self::reviews($scope)->whereIn('revision', self::all($scope)->where('actor', '<>', $reviewer)->select('id'))
            ->latest('requested_at')->limit(50)->pluck('revision')->all();
    }

    /**
     * What waits for someone on each page: a review to give, or an approved
     * version to publish. In a few queries, however many pages there are, and a
     * few for each approval that is still good.
     *
     * @param  list<Scope>  $scopes
     * @return array<string, 'review'|'publish'>
     */
    public static function tasks(array $scopes, Authenticatable $user): array
    {
        $keys = static fn (Closure $part): array => array_map(static fn (Scope $scope): string => $scope->key(), array_values(array_filter($scopes, $part)));
        $review = $keys(static fn (Scope $scope): bool => $scope->reviewer($user));
        $publish = $keys(static fn (Scope $scope): bool => $scope->publisher($user));
        // Only what is still someone's latest draft.
        $latest = static fn (string $table, array $keys): Builder => DB::table($table.' as task')->whereIn('task.scope', $keys)
            ->join('sve_layout_heads as head', 'head.revision', '=', 'task.revision');
        // An approval is for the page as it was then: publishing or restoring anything uses it up.
        $approvals = $latest('sve_layout_approvals', array_values(array_unique([...$review, ...$publish])))
            ->leftJoin('sve_layout_active as active', 'active.scope', '=', 'task.scope')->where('task.expires_at', '>', now())
            ->where(static fn (Builder $same) => $same->whereColumn('active.epoch', 'task.expected_epoch')
                ->orWhere(static fn (Builder $none) => $none->whereNull('active.epoch')->whereNull('task.expected_epoch')))
            ->distinct()->get(['task.scope', 'task.revision', 'task.reviewer']);
        // As on publishing: of someone who may still review this layout.
        $pages = array_combine(array_map(static fn (Scope $scope): string => $scope->key(), $scopes), $scopes);
        $trees = DB::table('sve_layout_revisions')->whereIn('id', $approvals->pluck('revision'))->get(['id', 'tree', 'digest'])->keyBy('id');
        $approvals = $approvals->filter(static function (stdClass $approval) use ($pages, $trees): bool {
            // One that is damaged can't be published either, and is no reason to hide the pages.
            $stored = $trees[$approval->revision] ?? null;

            return $stored !== null && $stored->digest === hash('sha256', $stored->tree)
                && Releases::mayApprove($pages[$approval->scope], $approval->reviewer, self::tree($stored, $pages[$approval->scope]));
        });
        $review = $latest('sve_layout_reviews', $review)->whereNull('task.returned_at')->where('head.actor', '<>', Scope::actor($user))
            // It went live since it was asked for: published, or gone back to. Taken back, it can be asked for again.
            ->whereNotExists(static fn (Builder $audit) => $audit->selectRaw('1')->from('sve_layout_audit')->whereColumn('sve_layout_audit.scope', 'task.scope')->whereColumn('sve_layout_audit.revision', 'task.revision')
                ->whereIn('sve_layout_audit.action', Releases::WENT_LIVE)->whereColumn('sve_layout_audit.occurred_at', '>=', 'task.requested_at'))
            ->distinct()->get(['task.scope', 'task.revision'])->whereNotIn('revision', $approvals->pluck('revision'))->pluck('scope')->all();
        $publish = $approvals->whereIn('scope', $publish)->pluck('scope')->all();

        return array_fill_keys($publish, 'publish') + array_fill_keys($review, 'review');
    }

    /** @return list<array<string, mixed>> */
    public static function tree(?stdClass $revision, Scope $scope): array
    {
        if ($revision === null) {
            return $scope->initial;
        }
        abort_unless($revision->digest === hash('sha256', $revision->tree), 409, __('This version is damaged and can’t be used. Go back to another version.'));

        return json_decode($revision->tree, true, flags: JSON_THROW_ON_ERROR);
    }

    /**
     * Where a person goes on with a release that can't be opened in their main
     * draft: imported pages and layouts of sections don't mix.
     */
    public static function workspace(Scope $scope, string $actor, stdClass $release): string
    {
        $hash = hash('sha256', serialize([$scope->key(), $actor, $release->id]));
        $import = str_starts_with((string) $release->workspace, 'f5ed1700-');

        return implode('-', [$import ? 'f5ed1700' : substr($hash, 0, 8), substr($hash, 8, 4), '4'.substr($hash, 12, 3), 'a'.substr($hash, 15, 3), substr($hash, 18, 12)]);
    }

    /** The drafts and copies someone made here: those received from another site are not theirs to clean up. */
    public static function copies(Scope $scope, string $actor): Builder
    {
        return DB::table('sve_layout_heads as head')->where(['head.scope' => $scope->key(), 'head.actor' => $actor])
            ->whereNotExists(static fn (Builder $query) => $query->selectRaw('1')->from('sve_layout_audit as audit')
                ->join('sve_layout_revisions as received', 'received.id', '=', 'audit.revision')
                ->whereColumn('audit.scope', 'head.scope')->where('audit.action', 'receive')
                ->whereColumn('received.actor', 'head.actor')->whereColumn('received.workspace', 'head.workspace'));
    }

    /** @return array<string, mixed> */
    public static function describe(?stdClass $revision, Scope $scope): array
    {
        return [
            'id' => $revision?->id,
            'parent' => $revision?->parent,
            'savedAt' => $revision?->created_at,
            'release' => $revision?->release,
            'tree' => self::tree($revision, $scope),
        ];
    }
}
