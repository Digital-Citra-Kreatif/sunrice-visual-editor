<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Http\Request;
use Sunrice\VisualEditor\Layout\BrandAssets;
use Sunrice\VisualEditor\Layout\FontImport;
use Sunrice\VisualEditor\Layout\FragmentImport;
use Sunrice\VisualEditor\Layout\Scope;

final class InstallLayoutFont
{
    private const LIMIT = 524288;

    public function handle(Request $request, Scope $scope, Authenticatable $user): string
    {
        abort_unless(FragmentImport::enabled($request) && Scope::writable() && $scope->designer($user), 403);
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
                abort_unless(FontImport::available($hash) && @filesize($dest) === strlen($bytes) && @hash_file('sha256', $dest) === $hash, 503);
            }
        } finally {
            @unlink($tmp);
        }

        return $hash;
    }
}
