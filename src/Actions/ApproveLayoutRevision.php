<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Carbon\CarbonImmutable;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\DB;
use Sunrice\VisualEditor\Layout\LayoutRenderer;
use Sunrice\VisualEditor\Layout\PreviewReceipt;
use Sunrice\VisualEditor\Layout\Releases;
use Sunrice\VisualEditor\Layout\Revisions;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Layout\SectionRegistry;
use Sunrice\VisualEditor\Support\SunriceBridge;

final readonly class ApproveLayoutRevision
{
    public function __construct(private LayoutRenderer $renderer) {}

    public function handle(Scope $scope, Authenticatable $user, string $revision, ?string $expected, string $receipt, ?string $returned = null): void
    {
        $started = hrtime(true);
        abort_unless(Scope::writable() && $scope->reviewer($user), 403);
        $actor = Scope::actor($user);
        $draft = Revisions::get($scope, $revision);
        abort_unless($draft !== null && Revisions::reviews($scope)->where('revision', $revision)->exists(), 404);
        abort_if($draft->actor === $actor, 403);
        abort_unless($draft->schema_version === SectionRegistry::VERSION, 409, __('This version was made with an older editor and can’t be used any more. Ask your developer.'));
        $fields = SunriceBridge::layoutFields($scope, $user);
        abort_if($fields === null, 409, __('This page is no longer published in the CMS. Publish it there, then reload.'));
        $tree = Revisions::tree($draft, $scope);
        $rendered = $this->renderer->render($scope, $tree, ['@content' => LayoutRenderer::FOLLOW] + $fields);
        abort_unless(SunriceBridge::mayUseLayoutMedia($user, $tree), 403);
        $fingerprint = Releases::fingerprint($draft, $rendered);

        PreviewReceipt::verify($receipt, $scope, $actor, $revision, $expected, $fingerprint);

        Releases::alone($scope, function () use ($scope, $actor, $draft, $tree, $expected, $fingerprint, $returned, $started): void {
            abort_unless(Releases::state($scope)->value('epoch') === $expected, 409, __('The live page changed in the meantime. Reload and compare again.'));
            abort_unless(Revisions::head($scope, $draft->actor, $draft->workspace)->where('revision', $draft->id)->exists(), 409, __('The designer has saved a newer version. Reload to see it.'));

            // Only someone who saw that it was sent back may approve it after all.
            $sentBack = Revisions::reviews($scope)->where('revision', $draft->id)->value('returned_at');
            abort_if($sentBack !== null && ($returned === null || ! CarbonImmutable::parse($sentBack)->startOfSecond()->equalTo(CarbonImmutable::parse($returned)->startOfSecond())), 409,
                __('Another reviewer has asked for changes to this version. Reload the page to read their note first.'));

            $approval = Releases::approvals($scope)->where('revision', $draft->id)->first();
            // The first to approve decides, for as long as that approval can be published.
            if ($approval !== null && $approval->expected_epoch === $expected
                && $approval->fingerprint === $fingerprint && CarbonImmutable::parse($approval->expires_at)->isFuture()
                && ($approval->reviewer === $actor || Releases::mayApprove($scope, $approval->reviewer, $tree))) {
                return;
            }

            DB::table('sve_layout_approvals')->upsert([
                'revision' => $draft->id, 'scope' => $scope->key(), 'reviewer' => $actor,
                'expected_epoch' => $expected, 'fingerprint' => $fingerprint,
                'expires_at' => now()->addHours(24),
            ], ['revision'], ['reviewer', 'expected_epoch', 'fingerprint', 'expires_at']);
            // Approved after all: it no longer waits for changes.
            Revisions::mark($scope, $draft->id, ['returned_at' => null]);
            Releases::record($scope, $actor, 'approve', $draft->id, null, null, $started);
        });
    }
}
