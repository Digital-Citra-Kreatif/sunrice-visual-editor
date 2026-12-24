<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use stdClass;
use Sunrice\VisualEditor\Layout\CanvasProject;
use Sunrice\VisualEditor\Layout\Scope;

final readonly class RenameCanvasProject
{
    public function handle(Scope $scope, Authenticatable $user, string $owner, stdClass $body): void
    {
        abort_unless(Scope::writable() && $scope->designer($user), 403);
        abort_unless(is_string($body->revision ?? null) && Str::isUuid($body->revision), 422);
        $query = DB::table('sve_canvas_projects')->where('slot', $owner)->where('revision', $body->revision);
        $current = (clone $query)->value('card');
        $cover = $current ? json_decode(Crypt::decryptString($current))->cover : null;
        abort_unless($query->update(['card' => CanvasProject::card($body->name ?? null, $cover), 'revision' => (string) Str::uuid(), 'updated_at' => now()]) === 1, 409);
    }
}
