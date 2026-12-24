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

    /** @return array{revision:string, draft?:stdClass} */
    public static function handle(string $owner, string $input, Scope $scope, Authenticatable $user): array
    {
        $body = json_decode($input, false, 12);
        abort_unless($body instanceof stdClass && is_string($body->source ?? null) && preg_match('/^[a-f0-9]{64}$/D', $body->source), 422);
        $slot = hash('sha256', $owner.$body->source);
        $rows = DB::table('sve_canvas_drafts');
        $query = $rows->where('slot', $slot);
        if (($body->action ?? null) === 'load') {
            $row = $query->first();
            abort_if($row === null, 404, 'No private draft for this site.');
            $draft = json_decode(Crypt::decryptString($row->payload), false, 12);
            self::validate($draft, $scope, $user);

            return ['revision' => $row->revision, 'draft' => $draft];
        }
        abort_unless(($body->action ?? null) === 'save' && property_exists($body, 'base')
            && ($body->base === null || (is_string($body->base) && Str::isUuid($body->base))), 422);
        self::validate($body->draft ?? null, $scope, $user);
        $json = json_encode($body->draft, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
        $revision = (string) Str::uuid();
        $record = ['revision' => $revision, 'payload' => Crypt::encryptString($json), 'updated_at' => now()];
        // A single conditional write works on SQLite as well as the server databases.
        $written = $body->base === null
            ? $rows->insertOrIgnore(['slot' => $slot] + $record)
            : (clone $query)->where('revision', $body->base)->update($record);
        if ($written !== 1) {
            $row = $query->first();
            abort_unless($row && Crypt::decryptString($row->payload) === $json, 409, 'A newer draft exists. Download your changes before loading it.');
            $revision = $row->revision;
        }

        return ['revision' => $revision];
    }

    private static function validate(mixed $draft, Scope $scope, Authenticatable $user): void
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
