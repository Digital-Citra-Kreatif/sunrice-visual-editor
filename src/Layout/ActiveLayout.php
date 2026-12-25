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
    /** The request attribute that says whether the page's template asked for its layout, for the right page (see Preflight). */
    public const ASKED = 'visual-editor.layout-slot';

    /** The request attribute that says the template was given a layout to print. */
    public const GIVEN = 'visual-editor.layout-given';

    public function __construct(private LiveLayout $live) {}

    public function render(): ?HtmlString
    {
        $scope = Scope::forPage(request());
        if (request()->attributes->get(Preflight::PROBE) === true) {
            // Nothing else is different for the preflight: a site may keep what it gets.
            request()->attributes->set(self::ASKED, $scope !== null && SunriceBridge::publicLayoutFields($scope) !== null);
        }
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

            request()->attributes->set(self::GIVEN, $live['html'] !== null);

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
