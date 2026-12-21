<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\DB;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Support\SunriceBridge;

final class SaveLayoutTitle
{
    /** @return array{title:string,version:int,review:string} */
    public function handle(Scope $scope, Authenticatable $actor, string $key, int $version, string $title): array
    {
        abort_unless($scope->key() === $key && Scope::writable() && $scope->designer($actor), 403);
        // Keep the CMS versioned write and its subsequent refresh in one transaction.
        // A concurrent save must not supply the title or version we acknowledge.
        $result = DB::transaction(fn () => SunriceBridge::layoutTitle($scope, $actor, $version, $title));
        abort_if($result === null, 403);

        return $result;
    }
}
