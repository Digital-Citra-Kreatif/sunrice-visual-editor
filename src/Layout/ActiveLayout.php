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
    public function __construct(private LayoutRenderer $renderer) {}

    public function render(): ?HtmlString
    {
        $scope = Scope::forRequest(request());
        if (! Access::enabled() || $scope === null || request()->getPathInfo() !== $scope->path) {
            return null;
        }
        try {
            if (! Releases::configured($scope) || ! SunriceBridge::layoutCacheIsBypassed()) {
                return null;
            }
            $release = Releases::selected($scope);
            if ($release === null) {
                return null;
            }
            $revision = Revisions::get($scope, $release->revision);
            $fields = SunriceBridge::publicLayoutFields($scope);
            if ($revision === null || $fields === null || $release->schema_version !== SectionRegistry::VERSION
                || $revision->schema_version !== SectionRegistry::VERSION
                || $release->renderer_version !== Releases::rendererVersion()
                || $release->css_digest !== hash('sha256', $release->css)) {
                return null;
            }
            $tree = Revisions::tree($revision, $scope);
            $render = $this->renderer->render($scope, $tree, $fields);
            if (! ImportRelease::permits($revision->workspace, $tree)) {
                return null;
            }
            if ($release->css !== $render['css']) {
                return null;
            }

            return new HtmlString(SunriceBridge::withLayoutNonce('<style>'.$release->css.'</style>').$render['html']);
        } catch (Throwable) {
            // Fall back to the developer's last reviewed Blade when release storage or rendering fails.
            logger()->warning('Visual editor layout could not render', ['scope' => $scope->key()]);

            return null;
        }
    }
}
