<?php

declare(strict_types=1);

return [

    /*
    |--------------------------------------------------------------------------
    | Enabled
    |--------------------------------------------------------------------------
    |
    | The editor writes Blade files, which run PHP on the server and belong
    | in the project's git repository. It is a development tool: on by
    | default on a local copy of the site only. Set SUNRICE_VISUAL_EDITOR=true
    | to use it elsewhere (a staging copy), false to turn it off locally.
    |
    | When off, the package registers no routes and changes nothing about
    | how pages render.
    |
    */

    'enabled' => env('SUNRICE_VISUAL_EDITOR', env('APP_ENV', 'production') === 'local'),

    // Legacy file mutations and builds require an isolated environment. Production is always read-only.
    'source_writes' => env('SUNRICE_VISUAL_EDITOR_SOURCE_WRITES', in_array(env('APP_ENV'), ['local', 'testing'], true)),
    // Emergency switch for every editor mutation, including layout mutations when opted in.
    'read_only' => env('SUNRICE_VISUAL_EDITOR_READ_ONLY', false),

    // The pages and locales whose layout is edited, configured by a developer. See docs/safe-layout-publishing.md.
    'layout' => null,
    'layout_activation' => env('SUNRICE_VISUAL_EDITOR_LAYOUT_ACTIVATION', false),
    // Also needed where APP_ENV is not local, testing or staging. Run `php artisan visual-editor:preflight` first.
    'layout_production' => env('SUNRICE_VISUAL_EDITOR_LAYOUT_PRODUCTION', false),
    // Show imported pages that `php artisan visual-editor:receive-layout` brought from another copy of the site, and the key both have.
    'layout_receive' => env('SUNRICE_VISUAL_EDITOR_LAYOUT_RECEIVE', false),
    'layout_transfer_key' => env('SUNRICE_VISUAL_EDITOR_LAYOUT_TRANSFER_KEY'),

    /*
    |--------------------------------------------------------------------------
    | Backups
    |--------------------------------------------------------------------------
    |
    | Keep the previous version of every file the editor writes, in
    | storage/app/sunrice-cms/template-backups/, beside the CMS's copies of
    | templates written by AI agents.
    |
    */

    'backups' => true,

    /*
    |--------------------------------------------------------------------------
    | Editor stylesheet
    |--------------------------------------------------------------------------
    |
    | File in public/cms/ (the theme directory) that receives CSS rules the
    | editor creates. Rules that already exist are changed where they are.
    |
    */

    'theme_css' => 'editor.css',

    /*
    |--------------------------------------------------------------------------
    | Custom CSS
    |--------------------------------------------------------------------------
    |
    | A stylesheet of the site's own, in public/cms/, written in the
    | editor's Custom CSS tab. It is linked from every page of the site by
    | pushing a <link> onto the layout's `@stack('head')` (the CMS's starter
    | layout has one): no template is changed for it.
    |
    | The link is added whether or not the editor is on, so the deployed
    | site gets the same CSS as the copy it was written on. Set `inject` to
    | false to link the file from the layout yourself instead.
    |
    */

    'custom_css' => [
        'file' => 'custom.css',
        'inject' => env('SUNRICE_VISUAL_EDITOR_CUSTOM_CSS', true),
        'stack' => 'head',
    ],

    /*
    |--------------------------------------------------------------------------
    | Custom JS
    |--------------------------------------------------------------------------
    |
    | A script of the site's own, in public/cms/, written in the editor's
    | Custom JS tab by people who may edit code. Public pages of the site
    | loads it (deferred, so it runs once the page is read) from a <script>
    | pushed onto the layout's `@stack('head')` (the CMS's starter layout
    | has one): no template is changed for it. For a script one template
    | needs, write `@push('head')` in that template instead.
    |
    | As for the custom CSS, it is added whether or not the editor is on.
    | Authorized editor previews skip automatic loading. Set `inject` to
    | false to load the file from the layout yourself.
    |
    */

    'custom_js' => [
        'file' => 'custom.js',
        'inject' => env('SUNRICE_VISUAL_EDITOR_CUSTOM_JS', true),
        'stack' => 'head',
    ],

    // What a save of custom CSS or JS must pass. A parse-only command, as an
    // argument list: it reads the candidate source on stdin, and exit 0
    // accepts it. No source is executed by the editor. false checks nothing.
    // Left null, CSS gets the editor's own check (closed braces, brackets,
    // strings and comments), and JS ['node', '--check', '-'] when Node.js
    // is on the server's PATH (none when it isn't: the panel says so).
    'syntax_checks' => [
        'css' => null,
        'js' => null,
        'timeout' => 10,
    ],

    /*
    |--------------------------------------------------------------------------
    | Widths
    |--------------------------------------------------------------------------
    |
    | The devices the editor previews the page at, one at a time or side by
    | side, from the top bar. `media` is the @media condition the device
    | stands for, kept for tools that write CSS for it.
    |
    */

    'widths' => [
        ['name' => 'Desktop', 'width' => 1280],
        ['name' => 'Tablet', 'width' => 768, 'media' => '(max-width: 1024px)'],
        ['name' => 'Mobile', 'width' => 390, 'media' => '(max-width: 640px)'],
    ],

    /*
    |--------------------------------------------------------------------------
    | Tailwind preview
    |--------------------------------------------------------------------------
    |
    | For a site whose CSS is Tailwind built by Vite. Tailwind writes a rule
    | only for the classes it has found, so a class added in the editor has
    | no style until the CSS is built again. With `preview` on, pages drawn
    | for the editor (and no others) also get Tailwind's own browser build:
    | any class shows at once.
    |
    | It is a preview: it reads `entry` for the site's theme and loads no
    | plugins. It is left out while the site's Vite dev server is running,
    | which serves the real CSS as it changes. `script` is fetched by the
    | browser: point it at a copy of your own to work without the network.
    |
    */

    'tailwind' => [
        'preview' => env('SUNRICE_VISUAL_EDITOR_TAILWIND_PREVIEW', false),
        'entry' => 'resources/css/app.css',
        'script' => 'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4',
    ],

    /*
    |--------------------------------------------------------------------------
    | Build
    |--------------------------------------------------------------------------
    |
    | For a site whose CSS is built (Tailwind through Vite). When a command
    | is set here, the editor has a Build button that runs exactly this
    | command in the site's directory, shows what it printed, and says when
    | the built CSS is behind the templates. Without one there is no button.
    |
    | The command is this setting and nothing else: nothing a request sends
    | is ever run. Running it takes a permission of its own
    | (visual-editor.build), and it is stopped after `timeout` seconds.
    | Node has to be installed where the site runs: the CMS itself does not
    | need it.
    |
    */

    'build' => [
        'command' => env('SUNRICE_VISUAL_EDITOR_BUILD'),
        'timeout' => 120,
    ],

    /*
    |--------------------------------------------------------------------------
    | Paths
    |--------------------------------------------------------------------------
    |
    | Where the site's templates and theme files are. Leave them null for
    | the CMS's own places: resources/views/cms (the views "cms.…") and
    | public/cms (linked as asset('cms/…'), where the starter templates'
    | site.css is). The templates directory must be named "cms" and its
    | parent must be a view path. `theme_url` is the theme directory's path
    | under public/, when `theme` is somewhere else.
    |
    */

    'paths' => [
        'templates' => null,
        'theme' => null,
        'theme_url' => null,
    ],

];
