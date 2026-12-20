<?php

declare(strict_types=1);

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Permission;
use Sunrice\Admin\Panel;
use Sunrice\Cms\Models\EntryTranslation;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;
use Workbench\App\Models\User;

uses(WithStarterSite::class);

function layoutUser(string $email, string ...$permissions): User
{
    $user = createUser(email: $email);
    foreach ([Panel::ACCESS, 'cms.entries.view', ...$permissions] as $permission) {
        $user->givePermissionTo(Permission::findOrCreate($permission, Access::guard()));
    }

    return $user;
}

function layoutPayload(string $caption = 'Private caption', ?string $base = null): array
{
    return ['workspace' => 'main', 'base' => $base, 'operation' => (string) Str::uuid(), 'tree' => [[
        'id' => (string) Str::uuid(), 'type' => 'hero', 'title' => 'Coastal seeds', 'caption' => $caption,
        'field' => null, 'media' => null, 'spacing' => 'normal', 'children' => [],
    ]]];
}

beforeEach(function () {
    $this->setUpStarterSite();
    $this->designer = layoutUser('designer@example.com', Access::DRAFT);
    $this->reviewer = layoutUser('reviewer@example.com', Access::REVIEW);
    $this->other = layoutUser('other@example.com', Access::DRAFT);
    $translation = EntryTranslation::query()->where('slug', 'home')->firstOrFail();
    config(['sunrice-visual-editor.layout' => [
        'site' => 'test-site',
        'host' => 'localhost',
        'path' => '/',
        'template' => 'cms.collections.show',
        'locale' => $translation->locale,
        'translation' => $translation->id,
        'designers' => [(string) $this->designer->id, (string) $this->other->id],
        'reviewer' => (string) $this->reviewer->id,
        'fields' => ['title' => 'text'],
        'initial' => [],
    ]]);
    $this->url = '/admin/visual-editor/layout';
});

it('keeps revisions private, retries a lost acknowledgement, and preserves a stale edit as a private copy', function () {
    $this->actingAs($this->designer);
    $payload = layoutPayload();
    $first = $this->postJson($this->url.'/save', $payload)->assertOk()->json('revision.id');
    $this->postJson($this->url.'/save', $payload)->assertOk()->assertJsonPath('revision.id', $first);
    expect(DB::table('sve_layout_revisions')->count())->toBe(1);
    $stale = layoutPayload('Another tab');
    $this->postJson($this->url.'/save', $stale)->assertConflict()->assertJsonPath('conflict.id', $first);
    $stale['workspace'] = (string) Str::uuid();
    $this->postJson($this->url.'/save', $stale)->assertOk()->assertJsonPath('revision.tree.0.caption', 'Another tab');
    $this->getJson($this->url.'/preview-link?revision='.$first)->assertOk()->assertJsonPath('revision.tree.0.caption', 'Private caption');
    $this->actingAs($this->other)->getJson($this->url.'/preview-link?revision='.$first)->assertNotFound();
    $this->get('/')->assertOk()->assertDontSee('Private caption');
});

it('authorizes signed preview per request and restricts the assigned reviewer to the submitted revision', function () {
    $this->actingAs($this->designer);
    $revision = $this->postJson($this->url.'/save', layoutPayload())->assertOk()->json('revision.id');
    $this->postJson($this->url.'/review', ['revision' => $revision])->assertOk();
    $other = $this->postJson($this->url.'/save', layoutPayload('Still private', $revision))->assertOk()->json('revision.id');
    $url = $this->getJson($this->url.'/preview-link?revision='.$revision)->assertOk()->json('url');
    $this->getJson($url)->assertOk()->assertHeader('X-Robots-Tag', 'noindex, nofollow')->assertJsonPath('revision', $revision);
    $this->actingAs($this->reviewer)->getJson($url)->assertNotFound();
    $this->getJson($this->url.'/preview-link?revision='.$other)->assertNotFound();
    $reviewUrl = $this->getJson($this->url.'/preview-link?revision='.$revision)->assertOk()->json('url');
    expect($this->getJson($reviewUrl)->assertOk()->headers->get('Cache-Control'))->toContain('no-store');
    $this->postJson('http://localhost'.$this->url.'/save', layoutPayload())->assertForbidden();
    $this->reviewer->revokePermissionTo(Access::REVIEW);
    $this->getJson($reviewUrl)->assertForbidden();
});

it('requires the configured site, content policy, current permissions and a valid tree', function () {
    $this->actingAs($this->designer);
    $this->getJson('http://different.example'.$this->url.'/preview-link')->assertNotFound();
    $invalid = layoutPayload();
    $invalid['tree'][0]['unknown'] = 'unsupported';
    $this->postJson('http://localhost'.$this->url.'/save', $invalid)->assertUnprocessable();

    config(['sunrice-visual-editor.read_only' => true]);
    $this->postJson('http://localhost'.$this->url.'/save', layoutPayload())->assertForbidden();
    $this->designer->revokePermissionTo('cms.entries.view');
    $this->getJson('http://localhost'.$this->url.'/preview-link')->assertNotFound();
});

it('encodes submitted caption text without invoking the Blade compiler on it', function () {
    $this->actingAs($this->designer);
    $caption = '<strong>Literal</strong> {{ 5 + 5 }}';
    $revision = $this->postJson($this->url.'/save', layoutPayload($caption))->assertOk()->json('revision.id');
    $url = $this->getJson($this->url.'/preview-link?revision='.$revision)->assertOk()->json('url');
    $html = $this->getJson($url)->assertOk()->json('html');
    expect($html)->toContain('&lt;strong&gt;Literal&lt;/strong&gt; {{ 5 + 5 }}')->not->toContain('<strong>');
    $this->travel(4)->minutes();
    $this->getJson($url)->assertForbidden();
});
