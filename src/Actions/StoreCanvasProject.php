<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use stdClass;
use Sunrice\VisualEditor\Layout\CanvasDraft;
use Sunrice\VisualEditor\Layout\CanvasPayload;
use Sunrice\VisualEditor\Layout\CanvasProject;
use Sunrice\VisualEditor\Layout\Scope;

final readonly class StoreCanvasProject
{
    /** @return array{revision:string} */
    public function handle(Scope $scope, Authenticatable $user, string $owner, stdClass $body): array
    {
        abort_unless(Scope::writable() && $scope->designer($user), 403);
        abort_unless(is_string($body->source ?? null) && preg_match('/^[a-f0-9]{64}$/D', $body->source), 422);
        $draft = CanvasDraft::load(hash('sha256', $owner.$body->source), $scope, $user);
        abort_unless($draft['revision'] === ($body->base ?? null), 409);
        CanvasProject::validate($body);
        $payload = json_encode(['owner' => $owner, 'source' => $body->source, 'files' => $body->files], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
        $revision = (string) Str::uuid();
        $inserted = DB::table('sve_canvas_projects')->insertOrIgnore([
            'card' => CanvasProject::card($body->name ?? 'My website', $body->cover ?? null), 'slot' => $owner, 'revision' => $revision, 'payload' => CanvasPayload::seal($payload), 'updated_at' => now(),
        ]);
        if ($inserted !== 1) {
            $row = DB::table('sve_canvas_projects')->where('slot', $owner)->first();
            abort_unless($row && CanvasPayload::read($row->payload) === $payload, 409);
            $revision = $row->revision;
        }

        return ['revision' => $revision];
    }
}
