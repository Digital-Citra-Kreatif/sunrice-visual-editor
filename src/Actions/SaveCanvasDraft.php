<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use stdClass;
use Sunrice\VisualEditor\Layout\CanvasDraft;
use Sunrice\VisualEditor\Layout\CanvasPayload;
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
        $record = static fn () => ['revision' => $revision, 'payload' => CanvasPayload::seal($json), 'updated_at' => now()];
        if ($body->base === null) {
            $written = DB::table('sve_canvas_drafts')->insertOrIgnore(['slot' => $slot] + $record());
        } else {
            // Archive only a successful compare-and-swap, in the same transaction.
            $written = DB::transaction(function () use ($slot, $query, $body, $record, $json, &$revision) {
                $previous = (clone $query)->where('revision', $body->base)->lockForUpdate()->first();
                if ($previous && CanvasPayload::read($previous->payload) === $json) {
                    $revision = $previous->revision;

                    return 1;
                }
                if (! $previous || ! (clone $query)->where('revision', $body->base)->update($record())) {
                    return 0;
                }
                DB::table('sve_canvas_history')->insert(['slot' => $slot, 'revision' => $previous->revision, 'payload' => $previous->payload, 'saved_at' => $previous->updated_at]);
                $history = DB::table('sve_canvas_history')->where('slot', $slot);
                if (DB::connection()->getDriverName() === 'sqlite') {
                    // Indexed, bounded lookup. Skip a separate fetch of the cutoff id.
                    $history->where('id', '<', (clone $history)->select('id')->orderByDesc('id')->offset(9)->limit(1))->delete();

                    return 1;
                }
                $cut = (clone $history)->orderByDesc('id')->offset(10)->value('id');
                if ($cut !== null) {
                    $history->where('id', '<=', $cut)->delete();
                }

                return 1;
            }, 3);
        }
        if ($written !== 1) {
            $row = $query->first();
            abort_unless($row && CanvasPayload::read($row->payload) === $json, 409, __('There is a newer draft in the CMS. Download your changes before you load it.'));
            $revision = $row->revision;
        }

        return ['revision' => $revision];
    }
}
