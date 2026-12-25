<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

final class FontImport
{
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
}
