<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Actions;

use Illuminate\Contracts\Auth\Authenticatable;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Support\SunriceBridge;

final class SaveLayoutTitle
{
    /** @return array{title:string,version:int,review:string} */
    public function handle(Scope $scope, Authenticatable $actor, string $key, int $version, string $title): array
    {
        abort_unless($scope->key() === $key && Scope::writable() && $scope->designer($actor), 403);
        $result = SunriceBridge::layoutTitle($scope, $actor, $version, $title);
        abort_if($result === null, 403);

        return $result;
    }
}
