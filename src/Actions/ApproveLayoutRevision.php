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

    public function handle(Scope $scope, Authenticatable $user, string $revision, ?string $expected, string $receipt): void
    {
        $started = hrtime(true);
        abort_unless(Scope::writable() && $scope->reviewer($user), 403);
        $actor = Scope::actor($user);
        $draft = Revisions::get($scope, $revision);
        abort_unless($draft !== null && Revisions::reviews($scope)->where('revision', $revision)->exists(), 404);
        abort_if($draft->actor === $actor, 403);
        abort_unless($draft->schema_version === SectionRegistry::VERSION, 409, 'This draft requires a schema migration.');
        $fields = SunriceBridge::layoutFields($scope, $user);
        abort_if($fields === null, 409, 'The published entry is unavailable.');
        $tree = Revisions::tree($draft, $scope);
        $rendered = $this->renderer->render($scope, $tree, ['@content' => LayoutRenderer::FOLLOW] + $fields);
        abort_unless(SunriceBridge::mayUseLayoutMedia($user, $tree), 403);
        $fingerprint = Releases::fingerprint($draft, $rendered);

        PreviewReceipt::verify($receipt, $scope, $actor, $revision, $expected, $fingerprint);

        DB::transaction(function () use ($scope, $actor, $draft, $tree, $expected, $fingerprint, $started): void {
            // Serialize renewals with activation, including the first approval on SQLite.
            DB::table('sve_layout_active')->insertOrIgnore(['scope' => $scope->key()]);
            abort_unless(Releases::state($scope)->lockForUpdate()->value('epoch') === $expected, 409, 'The active release changed. Review the comparison again.');
            abort_unless(Revisions::head($scope, $draft->actor, $draft->workspace)->where('revision', $draft->id)->exists(), 409, 'The designer has saved a newer revision.');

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
            Releases::record($scope, $actor, 'approve', $draft->id, null, null, $started);
        }, 3);
    }
}
