<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use stdClass;
use Sunrice\VisualEditor\Layout\CanvasDraft;
use Sunrice\VisualEditor\Layout\Scope;

final readonly class SaveCanvasDraft
{
    /** @return array{revision:string} */
    public function handle(Scope $scope, Authenticatable $user, string $slot, stdClass $body): array
    {
        abort_unless(Scope::writable() && $scope->designer($user), 403);
        $query = DB::table('sve_canvas_drafts')->where('slot', $slot);
        abort_unless(($body->action ?? null) === 'save' && property_exists($body, 'base')
            && ($body->base === null || (is_string($body->base) && Str::isUuid($body->base))), 422);
        CanvasDraft::validate($body->draft ?? null, $scope, $user);
        $json = json_encode($body->draft, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
        $revision = (string) Str::uuid();
        $record = ['revision' => $revision, 'payload' => Crypt::encryptString($json), 'updated_at' => now()];
        // A single conditional write works on SQLite as well as the server databases.
        $written = $body->base === null
            ? DB::table('sve_canvas_drafts')->insertOrIgnore(['slot' => $slot] + $record)
            : (clone $query)->where('revision', $body->base)->update($record);
        if ($written !== 1) {
            $row = $query->first();
            abort_unless($row && Crypt::decryptString($row->payload) === $json, 409, 'A newer draft exists. Download your changes before loading it.');
            $revision = $row->revision;
        }

        return ['revision' => $revision];
    }
}
