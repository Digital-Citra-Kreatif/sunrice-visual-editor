<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Sunrice\Cms\Models\EntryTranslation;
use Sunrice\VisualEditor\Layout\Releases;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Support\Access;
use Tests\TestCase;

/**
 * Run inside a new Laravel application on which the Sunrice panel and CMS and the visual
 * editor were installed as docs/installation.md says (.github/install-check.sh
 * does that and copies this file in). It works on the site as installed:
 * its database, its templates, its theme.
 */
class InstalledTest extends TestCase
{
    /** The CMS's starter layout, which has the site's header. */
    private const HEADER = 'layout.blade.php';

    private string $header;

    private string $original;

    protected function setUp(): void
    {
        parent::setUp();
        $this->header = resource_path('views/cms/'.self::HEADER);
        $this->original = (string) file_get_contents($this->header);
    }

    protected function tearDown(): void
    {
        file_put_contents($this->header, $this->original);
        parent::tearDown();
    }

    public function test_the_admin_script_was_published_and_the_permissions_made(): void
    {
        foreach (['visual-editor.js', 'visual-editor.css', 'bridge.js', 'code-editor.js'] as $file) {
            $this->assertFileExists(public_path('vendor/sunrice-visual-editor/'.$file));
        }
        // The code editor's chunks, which it imports by their hashed names: what CodeMirror both use, and the CSS and JS languages.
        foreach (['code-chunk-', 'code-languages-'] as $chunk) {
            $this->assertCount(1, glob(public_path('vendor/sunrice-visual-editor/'.$chunk.'*.js')) ?: [], "No published {$chunk}*.js");
        }

        $this->assertSame(
            [
                'visual-editor.build',
                'visual-editor.code',
                'visual-editor.edit',
                'visual-editor.layout-draft',
                'visual-editor.layout-publish',
                'visual-editor.layout-review',
                'visual-editor.open',
            ],
            Permission::query()->where('name', 'like', 'visual-editor.%')->orderBy('name')->pluck('name')->all(),
        );
    }

    public function test_layout_storage_is_installed_with_activation_off(): void
    {
        foreach ([
            'sve_layout_heads',
            'sve_layout_revisions',
            'sve_layout_reviews',
            'sve_layout_approvals',
            'sve_layout_active',
            'sve_layout_releases',
            'sve_layout_audit',
        ] as $table) {
            $this->assertTrue(Schema::hasTable($table), "Missing migrated table {$table}");
        }

        $this->assertFalse(config('sunrice-visual-editor.layout_activation'));
    }

    /** docs/safe-layout-publishing.md, "Publish on a live site", on the CMS's own page, template and people. */
    public function test_layouts_are_published_on_a_live_site_only_when_it_is_set_up_and_asked_for(): void
    {
        $this->assertFalse(config('sunrice-visual-editor.layout_production'));
        $this->assertSame(1, Artisan::call('visual-editor:preflight'));
        $this->assertStringContainsString('No page is set up', Artisan::output());

        $page = EntryTranslation::query()->where('slug', 'about')->where('locale', 'en')->firstOrFail();
        $person = fn (string $part): string => (string) $this->someone($part.'@example.com', permissions: ['sunrice.access', 'cms.entries.view', 'visual-editor.layout-'.$part])->getKey();
        config([
            'app.url' => 'https://localhost', 'app.debug' => false, 'cache.limiter' => 'file',
            'sunrice-visual-editor.layout_activation' => true,
            'sunrice-visual-editor.layout' => [
                'site' => 'installed', 'host' => 'localhost', 'verified_host' => 'localhost', 'path' => '/about', 'locale' => 'en',
                'template' => 'cms.collections.show', 'translation' => $page->id, 'renderer_version' => '1', 'fields' => ['title' => 'text'], 'initial' => [],
                'designers' => [$person('draft')], 'reviewers' => [$person('review')], 'publishers' => [$person('publish')],
            ],
        ]);
        $this->assertSame(1, Artisan::call('visual-editor:preflight'));
        $this->assertStringContainsString('add the slot', (string) preg_replace('/\s+/', ' ', Artisan::output()));

        $template = resource_path('views/cms/collections/show.blade.php');
        $before = (string) file_get_contents($template);
        try {
            file_put_contents($template, $before."\n{{ app(\\Sunrice\\VisualEditor\\Layout\\ActiveLayout::class)->render() }}\n");
            // Asked for above already: within one process Laravel compiles a template once.
            app('view.engine.resolver')->resolve('blade')->forgetCompiledOrNotExpired();
            $code = Artisan::call('visual-editor:preflight');
            $this->assertSame(0, $code, Artisan::output());
        } finally {
            file_put_contents($template, $before);
        }

        $scope = Scope::forPage(Request::create('https://localhost/about'));
        $this->assertNotNull($scope);
        $this->app->detectEnvironment(fn (): string => 'production');
        $this->assertStringContainsString('not switched on for this live site', (string) Releases::obstacle($scope));
        config(['sunrice-visual-editor.layout_production' => true]);
        $this->assertNull(Releases::obstacle($scope));
    }

    public function test_a_super_admin_opens_the_editor_from_the_sidebar(): void
    {
        $this->actingAs($this->someone('admin@example.com', superAdmin: true));

        $page = $this->get('/admin/visual-editor?url=/about')->assertOk()->getContent();
        $this->assertStringContainsString('VisualEditor\/Editor', $page);
        // The panel's page data, as JSON: slashes escaped.
        $this->assertStringContainsString('vendor\/sunrice-visual-editor\/visual-editor.js', $page);
        // Where the code editor's script will be fetched from, when code is first shown.
        $this->assertStringContainsString('vendor\/sunrice-visual-editor\/code-editor.js', $page);
        $this->assertStringContainsString('Template code (for developers)', $page);
    }

    public function test_a_page_is_marked_for_the_editor_and_for_nobody_else(): void
    {
        $this->assertStringNotContainsString('data-sve', $this->get('/about?sve=1')->assertOk()->getContent());

        $this->actingAs($this->someone('admin@example.com', superAdmin: true));
        $this->assertStringNotContainsString('data-sve', $this->get('/about')->assertOk()->getContent());

        $marked = $this->get('/about?sve=1')->assertOk()->getContent();
        $this->assertStringContainsString('data-sve="', $marked);
        $this->assertStringContainsString('vendor/sunrice-visual-editor/bridge.js', $marked);
    }

    public function test_someone_without_a_permission_is_kept_out(): void
    {
        $this->actingAs($this->someone('author@example.com', permissions: ['sunrice.access']));

        $this->get('/admin/visual-editor')->assertForbidden();
        $this->getJson('/admin/visual-editor/api/templates')->assertForbidden();
    }

    public function test_a_designer_changes_a_template_and_only_what_was_meant(): void
    {
        $this->actingAs($this->someone('designer@example.com', permissions: ['sunrice.access', 'visual-editor.edit']));

        $template = $this->getJson('/admin/visual-editor/api/templates/'.self::HEADER)->assertOk()->json('template');
        $element = $this->siteHeader($template['tree']);

        $this->postJson('/admin/visual-editor/api/templates/'.self::HEADER.'/operations', [
            'version' => $template['version'],
            'operations' => [['type' => 'addClass', 'node' => $element['id'], 'class' => 'installed-check']],
        ])->assertOk();

        $now = (string) file_get_contents($this->header);
        $this->assertStringContainsString('installed-check', $now);
        // One class went in, and nothing else is different.
        $this->assertSame($this->original, preg_replace('/ ?installed-check/', '', $now, 1));
        $this->assertNotEmpty(File::allFiles(storage_path('app/sunrice-cms/template-backups')));

        // The page is still drawn.
        $this->get('/about')->assertOk();
    }

    public function test_a_designer_cannot_write_code(): void
    {
        $this->actingAs($this->someone('designer@example.com', permissions: ['sunrice.access', 'visual-editor.edit']));

        $template = $this->getJson('/admin/visual-editor/api/templates/'.self::HEADER)->assertOk()->json('template');
        $element = $this->siteHeader($template['tree']);

        $this->postJson('/admin/visual-editor/api/templates/'.self::HEADER.'/operations', [
            'version' => $template['version'],
            'operations' => [['type' => 'insertBefore', 'node' => $element['id'], 'blade' => "@php(file_put_contents(storage_path('owned'), '1'))"]],
        ])->assertStatus(422);

        $this->putJson('/admin/visual-editor/api/templates/'.self::HEADER.'/source', [
            'version' => $template['version'],
            'source' => "{{ config('app.key') }}\n".$this->original,
        ])->assertStatus(422);

        $this->assertSame($this->original, file_get_contents($this->header));
        $this->get('/about');
        $this->assertFileDoesNotExist(storage_path('owned'));
    }

    public function test_a_style_is_changed_in_the_theme_s_own_file(): void
    {
        $this->actingAs($this->someone('designer@example.com', permissions: ['sunrice.access', 'visual-editor.edit']));
        $css = public_path('cms/site.css');
        $before = (string) file_get_contents($css);

        try {
            $styles = $this->getJson('/admin/visual-editor/api/styles?class=site-header')->assertOk()->json('styles');
            $rule = $styles['rules'][0];
            $file = collect($styles['files'])->firstWhere('path', $rule['file']);
            $declaration = $rule['declarations'][0];

            $this->postJson('/admin/visual-editor/api/styles/files/'.$rule['file'].'/changes', [
                'version' => $file['version'],
                'changes' => [['type' => 'set', 'declaration' => $declaration['id'], 'value' => 'var(--installed-check)']],
            ])->assertOk();

            $after = (string) file_get_contents($css);
            $this->assertStringContainsString('var(--installed-check)', $after);
            $this->assertSame(strlen($before) - strlen($declaration['value']) + strlen('var(--installed-check)'), strlen($after));
        } finally {
            file_put_contents($css, $before);
        }
    }

    /**
     * @param  list<string>  $permissions
     */
    private function someone(string $email, bool $superAdmin = false, array $permissions = []): User
    {
        $user = User::query()->firstOrCreate(['email' => $email], ['name' => $email, 'password' => bcrypt('Sunrice-Demo-2026!')]);
        $guard = Access::guard();
        $role = $superAdmin
            ? Role::findOrCreate(config('sunrice-admin.super_admin_role'), $guard)
            : Role::findOrCreate('Check '.implode(' ', $permissions), $guard)->syncPermissions($permissions);

        return $user->syncRoles([$role]);
    }

    /**
     * The layout's `<header class="site-header">`: an element whose attributes may be changed, and which has a class.
     *
     * @param  array<string, mixed>  $node
     * @return array<string, mixed>
     */
    private function siteHeader(array $node): array
    {
        if (($node['type'] ?? null) === 'element' && ($node['name'] ?? null) === 'header' && in_array('attributes', array_keys(array_filter($node['can'] ?? [])), true)) {
            return $node;
        }
        foreach ($node['children'] ?? [] as $child) {
            try {
                return $this->siteHeader($child);
            } catch (\RuntimeException) {
                continue;
            }
        }

        throw new \RuntimeException('The template has no <header>.');
    }
}
