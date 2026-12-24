<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Support\Facades\Crypt;
use RuntimeException;

/** The format marker is authenticated along with the data. Legacy snapshots start with JSON. */
final class CanvasPayload
{
    private const PREFIX = "\x00SV1";

    public static function seal(string $json): string
    {
        if (strlen($json) >= 2048 && function_exists('gzdeflate') && function_exists('gzinflate')) {
            $compressed = gzdeflate($json, 1);
            if ($compressed !== false && strlen($compressed) < strlen($json) * 0.95) {
                $json = self::PREFIX.$compressed;
            }
        }

        return Crypt::encryptString($json);
    }

    public static function read(string $payload, int $limit = CanvasProject::LIMIT): string
    {
        $json = Crypt::decryptString($payload);
        if (str_starts_with($json, self::PREFIX)) {
            $json = function_exists('gzinflate') ? @gzinflate(substr($json, strlen(self::PREFIX)), $limit) : false;
        }
        if (! is_string($json) || strlen($json) > $limit) {
            throw new RuntimeException('Unable to read private snapshot.');
        }

        return $json;
    }
}
