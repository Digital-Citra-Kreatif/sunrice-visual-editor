<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use stdClass;

final class CanvasProject
{
    public const LIMIT = 5500000;

    /** @return array{revision:string,source:string,files:array<mixed>} */
    public static function load(string $owner): array
    {
        $row = DB::table('sve_canvas_projects')->where('slot', $owner)->first();
        abort_if($row === null, 404);
        $data = json_decode(Crypt::decryptString($row->payload), false, 5, JSON_THROW_ON_ERROR);
        abort_unless($data->owner === $owner, 409);

        return ['revision' => $row->revision, 'source' => $data->source, 'files' => $data->files];
    }

    public static function key(string $owner, mixed $number): string
    {
        abort_unless(is_int($number) && $number >= 0 && $number < 8, 422);

        return $number === 0 ? $owner : hash('sha256', $owner.':project:'.$number);
    }

    public static function card(mixed $name, mixed $cover): string
    {
        abort_unless(is_string($name) && trim($name) !== '' && mb_strlen($name) <= 60 && ! preg_match('/[[:cntrl:]]/u', $name), 422);
        if ($cover !== null) {
            abort_unless(is_string($cover) && strlen($cover) <= 16000, 422);
            $raw = base64_decode($cover, true);
            $size = $raw ? @getimagesizefromstring($raw) : false;
            abort_unless($size && $size[2] === IMAGETYPE_JPEG && $size[0] === 240 && $size[1] === 135, 422);
        }

        return Crypt::encryptString(json_encode(['name' => trim($name), 'cover' => $cover], JSON_THROW_ON_ERROR));
    }

    /** @return list<array<string,mixed>> */
    public static function listing(string $owner): array
    {
        $slots = array_map(fn ($i) => self::key($owner, $i), range(0, 7));
        $rows = DB::table('sve_canvas_projects')->whereIn('slot', $slots)->get(['slot', 'revision', 'card'])->keyBy('slot');
        $result = [];
        foreach ($slots as $i => $slot) {
            if ($row = $rows->get($slot)) {
                $card = $row->card ? json_decode(Crypt::decryptString($row->card)) : null;
                $result[] = ['number' => $i, 'name' => $card->name ?? 'My website', 'cover' => $card->cover ?? null, 'revision' => $row->revision];
            }
        }

        return $result;
    }

    public static function validate(stdClass $body): void
    {
        abort_unless(is_array($body->files ?? null) && count($body->files) <= 256, 422);
        $seen = [];
        $total = 0;
        foreach ($body->files as $pair) {
            abort_unless(is_array($pair) && count($pair) === 2 && is_string($pair[0]) && is_string($pair[1]), 422);
            [$path, $encoded] = $pair;
            abort_unless(strlen($path) <= 240 && ! isset($seen[$path])
                && preg_match('~^(?:[a-z0-9_-][a-z0-9_.-]*/)*[a-z0-9_-][a-z0-9_.-]*$~iD', $path)
                && ($path === 'index.html' || preg_match('~\\.(css|woff2|png|webp|jpe?g|svg)$~iD', $path)), 422);
            $bytes = base64_decode($encoded, true);
            abort_unless($bytes !== false && base64_encode($bytes) === $encoded && strlen($bytes) <= 2000000, 422);
            $total += strlen($bytes);
            abort_if($total > 4000000, 413);
            if ($path === 'index.html') {
                abort_unless(strlen($bytes) > 0 && strlen($bytes) <= 200000, 422);
            }
            $seen[$path] = true;
        }
        abort_unless(isset($seen['index.html']), 422);
    }
}
