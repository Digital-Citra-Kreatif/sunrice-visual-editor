<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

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
        abort_unless($draft !== null && Revisions::reviews($scope)->where(['revision' => $revision, 'reviewer' => $actor])->exists(), 404);
        abort_if($draft->actor === $actor, 403);
        abort_unless($draft->schema_version === SectionRegistry::VERSION, 409, 'This draft requires a schema migration.');
        $fields = SunriceBridge::layoutFields($scope, $user);
        abort_if($fields === null, 409, 'The published entry is unavailable.');
        $rendered = $this->renderer->render($scope, Revisions::tree($draft, $scope), $fields);

        PreviewReceipt::verify($receipt, $scope, $actor, $revision, $expected, Releases::fingerprint($draft, $rendered));

        DB::transaction(function () use ($scope, $actor, $draft, $expected, $rendered, $started): void {
            abort_unless(Releases::state($scope)->value('epoch') === $expected, 409, 'The active release changed. Review the comparison again.');
            abort_unless(Revisions::head($scope, $draft->actor, $draft->workspace)->where('revision', $draft->id)->exists(), 409, 'The designer has saved a newer revision.');
            $inserted = DB::table('sve_layout_approvals')->insertOrIgnore([
                'revision' => $draft->id, 'scope' => $scope->key(), 'reviewer' => $actor,
                'expected_epoch' => $expected, 'fingerprint' => Releases::fingerprint($draft, $rendered),
                'expires_at' => now()->addHours(24),
            ]);
            if ($inserted === 1) {
                Releases::record($scope, $actor, 'approve', $draft->id, null, null, $started);
            }
        }, 3);
    }
}
