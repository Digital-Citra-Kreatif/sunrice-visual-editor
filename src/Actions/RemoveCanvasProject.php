<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Sunrice\VisualEditor\Layout\Scope;

final readonly class RemoveCanvasProject
{
    public function handle(Scope $scope, Authenticatable $user, string $owner, mixed $revision): void
    {
        abort_unless(Scope::writable() && $scope->designer($user), 403);
        abort_unless(is_string($revision) && Str::isUuid($revision), 422);
        abort_unless(DB::table('sve_canvas_projects')->where('slot', $owner)->where('revision', $revision)->delete() === 1, 409);
    }
}
