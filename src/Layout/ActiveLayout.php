<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Layout;

use Illuminate\Support\HtmlString;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Support\SunriceBridge;
use Throwable;

/** Explicit opt-in for a single slot inside a developer-owned CMS view. */
final readonly class ActiveLayout
{
    public function __construct(private LiveLayout $live) {}

    public function render(): ?HtmlString
    {
        $scope = Scope::forPage(request());
        if (! Access::enabled() || $scope === null
            || config('sunrice-visual-editor.layout_activation') !== true) {
            return null;
        }
        try {
            $release = Releases::selected($scope);
            if ($release === null) {
                return null;
            }
            $obstacle = Releases::obstacle($scope);
            $live = $obstacle !== null ? LiveLayout::original($obstacle)
                : $this->live->of($scope, $release, SunriceBridge::publicLayoutFields($scope));
            if ($live['state'] !== LiveLayout::SHOWN) {
                // A picture file or the database may be back in a moment.
                SunriceBridge::dontKeepPage();
                LiveLayout::log($scope, $release, $live['state'], implode(' ', $live['notes']));
            }

            return $live['html'] === null ? null
                : new HtmlString(SunriceBridge::withLayoutNonce('<style>'.$live['css'].'</style>').$live['html']);
        } catch (Throwable $failure) {
            // Release storage itself is out of reach: the developer's last reviewed Blade is all there is, for now.
            SunriceBridge::dontKeepPage();
            logger()->error('Visual editor: the published layout can’t be read, visitors get the original page', [
                'page' => $scope->host.$scope->path, 'scope' => $scope->key(), 'exception' => $failure::class, 'code' => $failure->getCode(),
            ]);

            return null;
        }
    }
}
