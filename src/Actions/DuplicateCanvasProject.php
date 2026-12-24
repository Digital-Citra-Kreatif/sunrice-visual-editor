<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use stdClass;
use Sunrice\VisualEditor\Layout\CanvasDraft;
use Sunrice\VisualEditor\Layout\CanvasPayload;
use Sunrice\VisualEditor\Layout\CanvasProject;
use Sunrice\VisualEditor\Layout\Scope;

final readonly class DuplicateCanvasProject
{
    public function handle(Scope $scope, Authenticatable $user, string $owner, string $target, stdClass $body): void
    {
        abort_unless(Scope::writable() && $scope->designer($user), 403);
        $project = CanvasProject::load($owner);
        abort_unless($project['revision'] === ($body->revision ?? null), 409);
        $source = $project['source'];
        $draft = CanvasDraft::load(hash('sha256', $owner.$source), $scope, $user);
        $payload = CanvasPayload::seal(json_encode(['owner' => $target, 'source' => $source, 'files' => $project['files']], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES));
        $meta = DB::table('sve_canvas_projects')->where('slot', $owner)->where('revision', $project['revision'])->first(['card']);
        abort_unless($meta !== null, 409);
        $cover = $meta->card ? json_decode(Crypt::decryptString($meta->card))->cover : null;
        $card = CanvasProject::card($body->name ?? null, $cover);
        DB::transaction(function () use ($card, $payload, $target, $source, $draft) {
            abort_unless(DB::table('sve_canvas_projects')->insertOrIgnore(['slot' => $target, 'payload' => $payload, 'card' => $card, 'revision' => (string) Str::uuid(), 'updated_at' => now()]) === 1, 409);
            // A removed bundle may still have private edits. Never replace them.
            abort_unless(DB::table('sve_canvas_drafts')->insertOrIgnore(['slot' => hash('sha256', $target.$source), 'revision' => (string) Str::uuid(), 'payload' => CanvasPayload::seal(json_encode($draft['draft'], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)), 'updated_at' => now()]) === 1, 409);
        });
    }
}
