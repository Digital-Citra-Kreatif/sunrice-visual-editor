<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Inertia\Inertia;
use Inertia\Response;
use Sunrice\Admin\Panel;
use Sunrice\VisualEditor\Actions\Build;
use Sunrice\VisualEditor\Rendering\TailwindPreview;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Support\SourceWrites;
use Sunrice\VisualEditor\Support\Widths;
use Sunrice\VisualEditor\Templates\TemplateFile;
use Sunrice\VisualEditor\Templates\TemplateNotFound;
use Sunrice\VisualEditor\Templates\TemplateRepository;
use Sunrice\VisualEditor\VisualEditorServiceProvider;

class EditorController extends Controller
{
    /**
     * The editor's screen. `?url=/about` opens it on that page of the site;
     * `?template=blocks/hero.blade.php&origin=site` with that template open.
     */
    public function show(Request $request, TemplateRepository $templates): Response
    {
        $user = $request->user(Access::guard());
        abort_unless(Access::allowed($user), 403);
        $template = static::startTemplate($templates, $request->query('template'), $request->query('origin'));

        return Inertia::render('VisualEditor/Editor', [
            'startPath' => static::sitePath($request->query('url')),
            // The template asked for, when it is one the editor lists; and whether one was asked for that is not.
            'startTemplate' => $template === false ? null : $template,
            'templateMissing' => $template === false,
            // The devices the page is previewed at.
            'widths' => Widths::configured(),
            // The code editor is a script of its own, fetched when code is first shown.
            'codeEditor' => asset(VisualEditorServiceProvider::asset('code-editor.js')),
            // What whoever opens it may do, for the screen to offer no more: the API decides for itself.
            'sourceReadOnly' => ! SourceWrites::allowed(),
            'can' => [
                'edit' => SourceWrites::allowed() && Access::may($user, Access::EDIT),
                'code' => SourceWrites::allowed() && Access::may($user, Access::CODE),
                // Where the site has a build command, and for who may run it: the Build button.
                'build' => SourceWrites::allowed() && Build::command() !== null && Access::may($user, Access::BUILD),
            ],
            // The site's own Vite dev server is running: it keeps the CSS up with the templates, and nothing needs building.
            'devServer' => TailwindPreview::devServer(),
        ]);
    }

    /**
     * The template a link asked for, found the way the API finds one: by
     * listing the templates, never by reading the path it carried. Null
     * when none was asked for, false when the one asked for isn't there.
     *
     * @return array{path: string, origin: string}|false|null
     */
    public static function startTemplate(TemplateRepository $templates, mixed $path, mixed $origin): array|false|null
    {
        if ($path === null) {
            return null;
        }
        $origin ??= TemplateFile::SITE;
        if (! is_string($path) || ! in_array($origin, [TemplateFile::SITE, TemplateFile::PACKAGE], true)) {
            return false;
        }
        try {
            $file = $templates->find($path, $origin);
        } catch (TemplateNotFound) {
            return false;
        }

        return ['path' => $file->path, 'origin' => $file->origin];
    }

    /**
     * A path on this site from what the link carried; anything else (another
     * host, a scheme, the admin itself) opens the homepage instead.
     */
    public static function sitePath(mixed $url): string
    {
        if (! is_string($url) || $url === '' || $url[0] !== '/' || str_starts_with($url, '//') || str_contains($url, '\\')) {
            return '/';
        }
        // A browser drops tabs and line breaks from an address before reading it: "/<tab>/example.com"
        // is "//example.com" to it, another site. No path of this site has a control character in it.
        if (preg_match('/[\x00-\x1F\x7F]/', $url) === 1) {
            return '/';
        }

        $admin = '/'.trim(app()->bound(Panel::class) ? app(Panel::class)->getPath() : 'admin', '/');
        $path = (string) parse_url($url, PHP_URL_PATH);
        if ($path === $admin || str_starts_with($path, $admin.'/')) {
            return '/';
        }

        return $url;
    }
}
