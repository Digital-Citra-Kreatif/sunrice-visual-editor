<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Facades\Crypt;
use stdClass;

final class PreviewReceipt
{
    /** @param array{html: string, css: string, dependencies: string, ...} $rendered */
    public static function issue(Scope $scope, string $actor, stdClass $revision, array $rendered): string
    {
        return Crypt::encryptString(json_encode([
            'scope' => $scope->key(), 'actor' => $actor, 'revision' => $revision->id,
            'fingerprint' => Releases::fingerprint($revision, $rendered),
            'epoch' => Releases::state($scope)->value('epoch'),
            'expires' => now()->addMinutes(3)->timestamp,
        ], JSON_THROW_ON_ERROR));
    }

    public static function verify(string $receipt, Scope $scope, string $actor, string $revision, ?string $epoch, string $fingerprint): void
    {
        try {
            $data = json_decode(Crypt::decryptString($receipt), true, flags: JSON_THROW_ON_ERROR);
        } catch (DecryptException|\JsonException) {
            abort(409, __('The page changed since you looked at it, or that was too long ago. Refresh the previews before you approve.'));
        }
        abort_unless(is_array($data) && ($data['scope'] ?? null) === $scope->key() && ($data['actor'] ?? null) === $actor
            && ($data['revision'] ?? null) === $revision && ($data['epoch'] ?? null) === $epoch
            && ($data['fingerprint'] ?? null) === $fingerprint && ($data['expires'] ?? 0) > now()->timestamp,
            409, __('The page changed since you looked at it, or that was too long ago. Refresh the previews before you approve.'));
    }
}
