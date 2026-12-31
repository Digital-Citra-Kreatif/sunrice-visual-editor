<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Carbon\CarbonImmutable;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Sunrice\VisualEditor\Layout\Editions;
use Sunrice\VisualEditor\Layout\ImportRelease;
use Sunrice\VisualEditor\Layout\LayoutRenderer;
use Sunrice\VisualEditor\Layout\LibraryImage;
use Sunrice\VisualEditor\Layout\LiveLayout;
use Sunrice\VisualEditor\Layout\Releases;
use Sunrice\VisualEditor\Layout\Revisions;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Layout\SectionRegistry;
use Sunrice\VisualEditor\Support\SunriceBridge;

final readonly class ActivateLayoutRelease
{
    public function __construct(private LayoutRenderer $renderer, private LiveLayout $live) {}

    /**
     * Publish an approved revision, or select a previously active release (null selects the Git baseline).
     *
     * @param  ?string  $replace  the release the publisher agreed to undo with a version that was started before it
     * @return array{release: ?string, epoch: string, visible: bool} `visible` false: published, but the page cache may show the earlier page for a while
     */
    public function handle(Scope $scope, Authenticatable $user, ?string $target, ?string $expected, bool $rollback, ?string $replace = null): array
    {
        $started = hrtime(true);
        abort_unless(Scope::writable() && $scope->publisher($user), 403);
        $refusal = Releases::refusal($scope);
        abort_if($refusal !== null, 409, $refusal.' '.__('Ask your developer.'));
        $actor = Scope::actor($user);

        $prior = $rollback && $target !== null ? Releases::find($scope, $target) : null;
        abort_if($rollback && $target !== null && $prior === null, 404);
        $draft = Revisions::get($scope, $rollback ? $prior?->revision : $target);
        abort_if(($target !== null && $draft === null) || (! $rollback && $target === null), 404);
        $tree = $draft === null ? [] : Revisions::tree($draft, $scope);
        $fields = SunriceBridge::layoutFields($scope, $user);
        abort_if($fields === null, 409, __('This page is no longer published in the CMS. Publish it there, then reload.'));
        abort_unless(SunriceBridge::mayUseLayoutMedia($user, $tree), LibraryImage::ids($tree) === [] ? 403 : 422, __('This layout uses the media library. Ask for access to it.'));
        $rendered = null;
        if (! $rollback) {
            $fields['@content'] = LayoutRenderer::FOLLOW;
            $rendered = $this->renderer->render($scope, $tree, $fields);
            abort_unless(Editions::single($tree), 409, SaveLayoutDraft::mixed());
            abort_unless(ImportRelease::permits($draft->workspace, $tree), 409, __('This version has parts that can’t be published from here. Ask your developer.'));
            abort_if($draft->schema_version !== SectionRegistry::VERSION, 409, __('This version was made with an older editor and can’t be used any more. Ask your developer.'));
        } elseif ($prior !== null) {
            // An earlier version comes back as it was published, whatever package drew it, and without the pictures
            // that are gone, like a page that is live. Visitors have to get to see it, though.
            $live = $this->live->of($scope, $prior, SunriceBridge::visitorLayoutFields($scope));
            abort_if($live['state'] === LiveLayout::ORIGINAL, 409, implode(' ', $live['notes']));
        }
        $selection = $rollback ? $target : (string) Str::uuid();
        $epoch = (string) Str::uuid();
        DB::table('sve_layout_active')->insertOrIgnore(['scope' => $scope->key()]);

        $result = DB::transaction(function () use ($scope, $user, $actor, $expected, $selection, $epoch, $rollback, $draft, $tree, $rendered, $started, $replace): array {
            // First take the write lock without changing what readers see. A competing
            // promotion with the same epoch fails after the winner commits.
            $changed = Releases::state($scope)->where('epoch', $expected)->update(['epoch' => $epoch]);
            abort_unless($changed === 1, 409, __('The live page changed in the meantime. Reload and compare again.'));
            $live = Releases::selected($scope);
            $previous = $live?->id;
            $over = ! $rollback && Releases::overtaken($draft, $live);
            abort_if($over && $replace !== $previous, 409, __('The live page is newer than the start of this version, so publishing this would undo it. Reload, compare both, and confirm that you want to replace it, or ask the designer to start again from the live page.'));
            abort_if($rollback && $previous === $selection, 409, __('That version is live already.'));
            $fresh = SunriceBridge::layoutFields($scope, $user);
            abort_if($fresh === null, 409, __('This page is no longer published in the CMS. Publish it there, then reload.'));
            if ($rendered !== null) {
                $fresh['@content'] = LayoutRenderer::FOLLOW;
                abort_if($this->renderer->dependencies($tree, $fresh) !== $rendered['dependencies'], 409, __('The page’s content changed in the CMS just now. Reload and compare again.'));
                $approval = Releases::approvals($scope)->where('revision', $draft->id)->first();
                abort_unless($approval !== null && $approval->expected_epoch === $expected
                    && $approval->fingerprint === Releases::fingerprint($draft, $rendered)
                    && CarbonImmutable::parse($approval->expires_at)->isFuture()
                    && Revisions::head($scope, $draft->actor, $draft->workspace)->where('revision', $draft->id)->exists(), 409, __('This version needs a new approval: the old one has expired, or the page or its content changed since.'));
                abort_unless(Releases::mayApprove($scope, $approval->reviewer, $tree), 409, __('Who approved this version may no longer do so. Ask someone else to approve it.'));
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

        return $result + ['visible' => Releases::settle($scope)];
    }
}
