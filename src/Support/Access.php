<?php

declare(strict_types=1);

namespace Sunrice\VisualEditor\Support;

use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\Auth;
use Sunrice\Admin\Panel;

/**
 * Who may use the editor, and for what. Three permissions, registered
 * on the panel (VisualEditorPlugin) and given to roles in its admin
 * (Administration → Roles):
 *
 *   visual-editor.open   look: the page, its templates, their layers
 *   visual-editor.edit   change templates and stylesheets without writing code
 *   visual-editor.code   write code: the code panel, and Blade or PHP typed anywhere
 *
 * Each includes the ones above it. Super Admins have all three, as they
 * have every permission. None of it holds while the package is off.
 *
 * And one apart from those, in none of them and holding none of them:
 *
 *   visual-editor.build  run the site's build command (config `build.command`)
 *
 * It runs a program on the server, which is no part of editing a template
 * however much of one may be edited.
 */
final class Access
{
    public const OPEN = 'visual-editor.open';

    public const EDIT = 'visual-editor.edit';

    public const CODE = 'visual-editor.code';

    public const BUILD = 'visual-editor.build';

    /** Opening the layout screens: what any of the three layout permissions gives, not a permission to hand out. */
    public const LAYOUTS = 'visual-editor.layouts';

    public const DRAFT = 'visual-editor.layout-draft';

    public const REVIEW = 'visual-editor.layout-review';

    public const PUBLISH = 'visual-editor.layout-publish';

    /** Each permission with the ones that include it. */
    private const INCLUDED_IN = [
        self::OPEN => [self::OPEN, self::EDIT, self::CODE],
        self::LAYOUTS => [self::DRAFT, self::REVIEW, self::PUBLISH],
        self::EDIT => [self::EDIT, self::CODE],
        self::CODE => [self::CODE],
        self::BUILD => [self::BUILD],
        self::DRAFT => [self::DRAFT],
        self::REVIEW => [self::REVIEW],
        self::PUBLISH => [self::PUBLISH],
    ];

    /** What the panel's role editor lists: each permission and what it says there. */
    public const LABELS = [
        self::DRAFT => 'Design page layouts as private drafts',
        self::REVIEW => 'Review and approve page layouts',
        self::PUBLISH => 'Publish approved page layouts and put earlier versions back',
        self::OPEN => 'Open the template code (for developers)',
        self::EDIT => 'Change templates and styles in the template code (for developers)',
        self::CODE => 'Write code in the template code (for developers)',
        self::BUILD => 'Run the site’s build command from the template code (for developers)',
    ];

    public static function enabled(): bool
    {
        return (bool) config('sunrice-visual-editor.enabled', false);
    }

    /** The auth guard the panel's people sign in with. */
    public static function guard(): string
    {
        return app()->bound(Panel::class) ? app(Panel::class)->getGuard() : 'web';
    }

    /** Whoever is signed in to the panel, if anyone. */
    public static function user(): ?Authenticatable
    {
        return auth(self::guard())->user();
    }

    /** What someone is called in the panel. */
    public static function name(string $id): string
    {
        $user = Auth::createUserProvider(config('auth.guards.'.self::guard().'.provider'))?->retrieveById($id);
        $name = data_get($user, 'name');

        return is_string($name) && trim($name) !== '' ? trim($name) : ($user === null ? __('a former account') : __('account :id', ['id' => $id]));
    }

    /** Whether someone may open the template editor, which shows all template source. */
    public static function allowed(?Authenticatable $user): bool
    {
        return self::may($user, self::OPEN);
    }

    /** Whether someone has one of the editor's permissions, by its own name or by one that includes it. */
    public static function may(?Authenticatable $user, string $permission): bool
    {
        if (! self::enabled() || $user === null || ! method_exists($user, 'can')) {
            return false;
        }
        foreach (self::INCLUDED_IN[$permission] ?? [] as $enough) {
            if ($user->can($enough)) {
                return true;
            }
        }

        return false;
    }
}
