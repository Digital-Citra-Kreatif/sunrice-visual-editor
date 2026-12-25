<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Carbon\CarbonImmutable;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Sunrice\VisualEditor\Layout\ImportRelease;
use Sunrice\VisualEditor\Layout\LayoutRenderer;
use Sunrice\VisualEditor\Layout\LibraryImage;
use Sunrice\VisualEditor\Layout\LiveLayout;
use Sunrice\VisualEditor\Layout\Releases;
use Sunrice\VisualEditor\Layout\Revisions;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Layout\SectionRegistry;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Support\SunriceBridge;

final readonly class ActivateLayoutRelease
{
    public function __construct(private LayoutRenderer $renderer, private LiveLayout $live) {}

    /**
     * Publish an approved revision, or select a previously active release (null selects the Git baseline).
     *
     * @param  ?string  $replace  the release the publisher agreed to undo with a version that was started before it
     * @return array{release: ?string, epoch: string}
     */
    public function handle(Scope $scope, Authenticatable $user, ?string $target, ?string $expected, bool $rollback, ?string $replace = null): array
    {
        $started = hrtime(true);
        abort_unless(Scope::writable() && Releases::publisher($scope, $user), 403);
        abort_unless(Releases::available($scope), 409, 'Git deployment is required for this host.');
        $actor = Scope::actor($user);

        $prior = $rollback && $target !== null ? Releases::find($scope, $target) : null;
        abort_if($rollback && $target !== null && $prior === null, 404);
        $draft = Revisions::get($scope, $rollback ? $prior?->revision : $target);
        abort_if(($target !== null && $draft === null) || (! $rollback && $target === null), 404);
        $tree = $draft === null ? [] : Revisions::tree($draft, $scope);
        $fields = SunriceBridge::layoutFields($scope, $user);
        abort_if($fields === null, 409, 'The published entry is unavailable.');
        abort_unless(SunriceBridge::mayUseLayoutMedia($user, $tree), LibraryImage::ids($tree) === [] ? 403 : 422, 'This layout uses the media library. Ask for access to it.');
        $rendered = null;
        if (! $rollback) {
            $fields['@content'] = LayoutRenderer::FOLLOW;
            $rendered = $this->renderer->render($scope, $tree, $fields);
            abort_unless(ImportRelease::permits($draft->workspace, $tree), 409, 'This layout is draft-only. Check local import settings and remove unsupported bindings or presets.');
            abort_if($draft->schema_version !== SectionRegistry::VERSION, 409, 'This layout requires a schema migration.');
        } elseif ($prior !== null) {
            // An earlier version comes back as it was published, whatever package drew it. Visitors have to get to see it, though.
            $live = $this->live->of($scope, $prior, SunriceBridge::visitorLayoutFields($scope));
            abort_if($live['state'] === LiveLayout::ORIGINAL, 409, implode(' ', $live['notes']));
            $this->renderer->requireLibrary($tree, $fields);
        }
        $selection = $rollback ? $target : (string) Str::uuid();
        $epoch = (string) Str::uuid();
        DB::table('sve_layout_active')->insertOrIgnore(['scope' => $scope->key()]);

        return DB::transaction(function () use ($scope, $user, $actor, $expected, $selection, $epoch, $rollback, $draft, $tree, $rendered, $started, $replace): array {
            // First take the write lock without changing what readers see. A competing
            // promotion with the same epoch fails after the winner commits.
            $changed = Releases::state($scope)->where('epoch', $expected)->update(['epoch' => $epoch]);
            abort_unless($changed === 1, 409, 'The active release changed. Reload the comparison.');
            $live = Releases::selected($scope);
            $previous = $live?->id;
            $over = ! $rollback && Releases::overtaken($draft, $live);
            abort_if($over && $replace !== $previous, 409, 'The live page is newer than the start of this version, so publishing this would undo it. Reload, compare both, and confirm that you want to replace it, or ask the designer to start again from the live page.');
            abort_if($rollback && $previous === $selection, 409, 'That release is already active.');
            $fresh = SunriceBridge::layoutFields($scope, $user);
            abort_if($fresh === null, 409, 'The published entry is unavailable.');
            if ($rendered !== null) {
                $fresh['@content'] = LayoutRenderer::FOLLOW;
                abort_if($this->renderer->dependencies($tree, $fresh) !== $rendered['dependencies'], 409, 'Published dependencies changed during release preparation.');
                $approval = Releases::approvals($scope)->where('revision', $draft->id)->first();
                abort_unless($approval !== null && $approval->expected_epoch === $expected
                    && $approval->fingerprint === Releases::fingerprint($draft, $rendered)
                    && CarbonImmutable::parse($approval->expires_at)->isFuture()
                    && Revisions::head($scope, $draft->actor, $draft->workspace)->where('revision', $draft->id)->exists(), 409, 'An unexpired approval for this exact current revision and its dependencies is required.');
                $reviewer = Auth::createUserProvider(config('auth.guards.'.Access::guard().'.provider'))?->retrieveById($approval->reviewer);
                abort_unless($scope->reviewer($reviewer) && $reviewer !== null && SunriceBridge::mayUseLayoutMedia($reviewer, $tree)
                    && SunriceBridge::layoutFields($scope, $reviewer) !== null, 409, 'The reviewer no longer has access.');
                DB::table('sve_layout_releases')->insert([
                    'id' => $selection, 'scope' => $scope->key(), 'revision' => $draft->id,
                    'schema_version' => SectionRegistry::VERSION, 'renderer_version' => Releases::rendererVersion(),
                    'css' => $rendered['css'], 'css_digest' => hash('sha256', $rendered['css']), 'created_at' => now(),
                    ...LiveLayout::snapshot($selection, $rendered),
                ]);
            }
            Releases::state($scope)->where('epoch', $epoch)->update(['release' => $selection]);
            SunriceBridge::reportLayoutMedia($scope, LibraryImage::ids($tree));
            Releases::record($scope, $actor, $rollback ? 'rollback' : ($over ? 'activate-over' : 'activate'), $draft?->id, $previous, $selection, $started);

            return ['release' => $selection, 'epoch' => $epoch];
        }, 3);
    }
}
