<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use stdClass;
use Sunrice\VisualEditor\Support\SunriceBridge;

// Private editor state only. Never feed this document to the layout release renderer.
final class CanvasDraft
{
    public const LIMIT = 262144;

    public static function owner(Scope $scope, Authenticatable $user, string $workspace): string
    {
        return hash('sha256', serialize([$scope->key(), Scope::actor($user), $workspace]));
    }

    /** @return array{revision:string, draft:stdClass} */
    public static function load(string $slot, Scope $scope, Authenticatable $user): array
    {
        $row = DB::table('sve_canvas_drafts')->where('slot', $slot)->first();
        abort_if($row === null, 404, 'No private draft for this site.');
        $draft = json_decode(Crypt::decryptString($row->payload), false, 12);
        self::validate($draft, $scope, $user);

        return ['revision' => $row->revision, 'draft' => $draft];
    }

    /** @return array{revision:string, draft:stdClass} */
    public static function previous(string $slot, Scope $scope, Authenticatable $user, mixed $revision): array
    {
        abort_unless(is_string($revision) && Str::isUuid($revision), 422);
        $row = DB::table('sve_canvas_history')->where('slot', $slot)->where('revision', $revision)->first();
        abort_unless($row !== null, 404);
        $draft = json_decode(Crypt::decryptString($row->payload), false, 12);
        self::validate($draft, $scope, $user);

        return ['revision' => $row->revision, 'draft' => $draft];
    }

    public static function validate(mixed $draft, Scope $scope, Authenticatable $user): void
    {
        abort_unless($draft instanceof stdClass && ($draft->version ?? null) === 4
            && ! array_diff(array_keys((array) $draft), ['version', 'changes', 'text', 'images']), 422);
        $pins = [];
        foreach (['changes', 'text', 'images'] as $kind) {
            $entries = $draft->{$kind} ?? null;
            abort_unless($entries instanceof stdClass && count((array) $entries) <= ($kind === 'changes' ? 2000 : 500), 422);
            foreach ((array) $entries as $id => $entry) {
                abort_unless(preg_match('/^(0|[1-9][0-9]{0,4})$/D', (string) $id), 422);
                if ($kind === 'changes') {
                    abort_unless(is_string($entry) && mb_strlen($entry) <= 10000, 422);

                    continue;
                }
                abort_unless($entry instanceof stdClass, 422);
                $base = clone $entry;
                $variants = property_exists($base, 'devices') ? $base->devices : new stdClass;
                unset($base->devices);
                abort_unless($variants instanceof stdClass && ! array_diff(array_keys((array) $variants), ['Phone', 'Tablet', 'Desktop']), 422);
                foreach ([$base, ...array_values((array) $variants)] as $variant) {
                    abort_unless($variant instanceof stdClass, 422);
                    if ($kind === 'text') {
                        self::style($variant);

                        continue;
                    }
                    abort_unless(count((array) $variant) === 2 && is_string($variant->alt ?? null) && mb_strlen($variant->alt) <= 500
                        && is_string($variant->path ?? null) && strlen($variant->path) <= 240, 422);
                    if (preg_match('~^@cms/([1-9][0-9]{0,14})/([a-f0-9]{64})$~D', $variant->path, $match)) {
                        $key = (int) $match[1];
                        abort_if(isset($pins[$key]) && $pins[$key] !== $match[2], 422);
                        $pins[$key] = $match[2];
                    } else {
                        abort_unless(preg_match('~^(?:[a-z0-9_-][a-z0-9_.-]*/)*[a-z0-9_-][a-z0-9_.-]*\.(png|jpe?g|webp)$~iD', $variant->path), 422);
                    }
                }
            }
        }
        abort_if(count($pins) > 8, 422);
        if ($pins) {
            SunriceBridge::checkCanvasImages($user, $scope->locale, $pins);
        }
    }

    private static function style(stdClass $style): void
    {
        foreach ((array) $style as $name => $value) {
            abort_unless(match ($name) {
                'color' => is_string($value) && preg_match('/^#[0-9a-f]{6}$/iD', $value),
                'size' => in_array($value, [12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 80, 96, 112, 128], true),
                'weight' => in_array($value, [300, 400, 500, 600, 700, 800, 900], true),
                'line' => in_array($value, [1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 2], true),
                default => false,
            }, 422);
        }
    }
}
