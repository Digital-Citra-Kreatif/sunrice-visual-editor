<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Http\Request;

final class FontImport
{
    private const LIMIT = 524288;

    public static function available(string $hash): bool
    {
        $file = public_path("sve-fonts/$hash.woff2");

        return ! is_link(dirname($file)) && ! is_link($file) && is_file($file);
    }

    /** @return list<array{family:string,sha256:string}> */
    public static function pending(): array
    {
        $missing = [];
        foreach (BrandAssets::faces() as $face) {
            if (($face['auto'] ?? false) === true && ! self::available($face['sha256'])) {
                $missing[] = ['family' => $face['family'], 'sha256' => $face['sha256']];
            }
        }

        return $missing;
    }

    public static function install(Request $request): string
    {
        $approved = array_filter(BrandAssets::faces(), static fn (array $face) => ($face['auto'] ?? false) === true);
        abort_unless($approved !== [], 403);
        abort_unless($request->header('Content-Type') === 'application/octet-stream', 415);
        abort_if((int) $request->header('Content-Length') > self::LIMIT, 413);
        $bytes = stream_get_contents($request->getContent(true), self::LIMIT + 1);
        abort_if(! is_string($bytes) || strlen($bytes) > self::LIMIT, 413);
        $hash = hash('sha256', $bytes);
        abort_unless(in_array($hash, array_column($approved, 'sha256'), true) && strlen($bytes) >= 48 && str_starts_with($bytes, 'wOF2') && substr($bytes, 8, 4) === pack('N', strlen($bytes)), 422);

        // Only create immutable digest names. Never replace an existing asset.
        $dir = public_path('sve-fonts');
        $dest = "$dir/$hash.woff2";
        $private = storage_path('app');
        abort_unless(is_dir($dir) && ! is_link($dir) && is_dir($private) && is_writable($private), 503);
        $tmp = @tempnam($private, 'sve-font-');
        abort_if($tmp === false, 503);
        try {
            abort_unless(dirname($tmp) === realpath($private) && @file_put_contents($tmp, $bytes) === strlen($bytes) && @chmod($tmp, 0644), 503);
            if (! @link($tmp, $dest)) {
                clearstatcache(true, $dest);
                abort_unless(self::available($hash) && @filesize($dest) === strlen($bytes) && @hash_file('sha256', $dest) === $hash, 503);
            }
        } finally {
            @unlink($tmp);
        }

        return $hash;
    }
}
