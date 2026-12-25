<?php

declare(strict_types=1);

use Illuminate\Database\Eloquent\Builder;
use Spatie\Permission\Models\Permission;
use Sunrice\Admin\Panel;
use Sunrice\Cms\Models\EntryTranslation;
use Sunrice\Cms\Site\EntryVisibility;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Tests\Support\WithEveryField;
use Sunrice\VisualEditor\Tests\Support\WithPublishedLayout;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;

/* What people may read who may not open the template editor, or not every entry. */

uses(WithStarterSite::class, WithEveryField::class, WithPublishedLayout::class);

beforeEach(fn () => $this->setUpPublishedLayout());

it('keeps template source from people who only work on layouts', function () {
    $api = '/admin/visual-editor/api/';
    foreach ([$this->designer, $this->reviewer, $this->publisher] as $person) {
        $this->actingAs($person)->get('/admin/visual-editor')->assertForbidden();
        foreach (['templates', 'templates/collections/show.blade.php', 'styles', 'styles/custom', 'scripts/custom', 'site', 'inserts', 'field-editors'] as $path) {
            $this->getJson($api.$path)->assertForbidden();
        }
        foreach (['pages?q=about', 'template-search?q=show'] as $search) {
            $this->getJson($api.$search)->assertOk()->assertExactJson(['items' => []]);
        }
        // Their own screen works, without a way to one they can't open.
        expect(($this->props)($person)['endpoints']['source'])->toBeNull();
    }
    $this->designer->givePermissionTo(Permission::findOrCreate(Access::OPEN, Access::guard()));
    expect(($this->props)($this->designer)['endpoints']['source'])->toBe('/admin/visual-editor');
    $this->getJson($api.'templates')->assertOk();
});

it('keeps people who only edit templates out of layouts', function () {
    foreach ([Access::OPEN, Access::EDIT, Access::CODE] as $permission) {
        $this->actingAs($this->livePerson(str_replace('.', '-', $permission).'@example.com', $permission))->getJson($this->url)->assertNotFound();
    }
    $this->actingAs($this->livePerson('none@example.com'))->getJson($this->url)->assertForbidden();
});

it('finds a page hidden from visitors only for who may view it in the CMS', function () {
    $about = EntryTranslation::query()->where('title', 'About')->firstOrFail();
    app(EntryVisibility::class)->add(fn (Builder $query) => $query->where('entry_id', '!=', $about->entry_id), fn (): string => '');
    $search = fn (string $words): array => $this->getJson('/admin/visual-editor/api/pages?q='.$words)->assertOk()->json('items');

    $template = createUser(email: 'templates@example.com');
    foreach ([Panel::ACCESS, Access::OPEN] as $permission) {
        $template->givePermissionTo(Permission::findOrCreate($permission, Access::guard()));
    }
    $this->actingAs($template);
    // What every visitor can open is no secret.
    expect($search('about'))->toBe([])->and($search('post'))->not->toBe([]);
    $this->actingAs($this->livePerson('both@example.com', Access::OPEN));
    expect($search('about'))->toHaveCount(1);
});
