<?php

declare(strict_types=1);

use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Spatie\Permission\Models\Permission;
use Sunrice\Admin\Actions\Media\TrashMedia;
use Sunrice\Admin\Media\Media;
use Sunrice\Admin\Media\MediaUsages;
use Sunrice\Admin\Panel;
use Sunrice\Cms\Models\EntryTranslation;
use Sunrice\Cms\Site\EntryVisibility;
use Sunrice\VisualEditor\Actions\SaveLayoutDraft;
use Sunrice\VisualEditor\Actions\SaveLayoutTitle;
use Sunrice\VisualEditor\Http\Middleware\PrivateLayout;
use Sunrice\VisualEditor\Layout\BrandAssets;
use Sunrice\VisualEditor\Layout\CanvasDraft;
use Sunrice\VisualEditor\Layout\CanvasPayload;
use Sunrice\VisualEditor\Layout\FragmentImport;
use Sunrice\VisualEditor\Layout\FragmentStyle;
use Sunrice\VisualEditor\Layout\ImportRelease;
use Sunrice\VisualEditor\Layout\LayoutRenderer;
use Sunrice\VisualEditor\Layout\LibraryImage;
use Sunrice\VisualEditor\Layout\Releases;
use Sunrice\VisualEditor\Layout\Responsive;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Layout\SectionRegistry;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Support\SunriceBridge;
use Sunrice\VisualEditor\Tests\Support\WithEveryField;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;
use Workbench\App\Models\User;

uses(WithStarterSite::class, WithEveryField::class);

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
    $receipt = $this->postJson($this->url.'/save', $payload)->assertOk()->json();
    $first = $receipt['revision']['id'];
    $this->postJson($this->url.'/save', $payload)->assertOk()->assertExactJson($receipt);
    expect(DB::table('sve_layout_revisions')->count())->toBe(1);
    $stale = layoutPayload('Another tab');
    $this->postJson($this->url.'/save', $stale)->assertConflict()->assertJsonPath('conflict.id', $first);
    $stale['workspace'] = (string) Str::uuid();
    $this->postJson($this->url.'/save', $stale)->assertOk()->assertJsonPath('revision.tree.0.caption', 'Another tab');
    $next = layoutPayload('Second revision', $first);
    $this->postJson($this->url.'/save', $next)->assertOk()->assertJsonPath('revision.parent', $first);
    $this->postJson($this->url.'/save', $payload)->assertOk()->assertExactJson($receipt);
    $this->postJson($this->url.'/save', layoutPayload('Stale nonempty base', $first))->assertConflict();
    $this->getJson($this->url.'/preview-link?revision='.$first)->assertOk()->assertJsonPath('revision.tree.0.caption', 'Private caption');
    $compact = $this->url.'/preview-link?compact=1&revision='.$first;
    $link = $this->getJson($compact)->assertOk()->json();
    expect($link['revision'])->toBe(['id' => $first]);
    $this->getJson($link['url'])->assertOk()->assertJsonPath('revision', $first);
    $this->actingAs($this->other)->getJson($compact)->assertNotFound();
    $this->getJson($link['url'])->assertNotFound();
    $this->getJson($this->url.'/preview-link?revision='.$first)->assertNotFound();
    $this->get('/')->assertOk()->assertDontSee('Private caption');
});

it('validates literal imported saves and retries across transport formats without changing text', function () {
    $this->actingAs($this->designer);
    $payload = layoutPayload('  Private & literal  ');
    $payload['workspace'] = 'f5ed1700-'.substr((string) Str::uuid(), 9);
    $send = fn (string $body) => $this->call('POST', $this->url.'/save', [], [], [], [
        'CONTENT_TYPE' => 'application/octet-stream', 'HTTP_ACCEPT' => 'application/json',
        'HTTP_X_REQUESTED_WITH' => 'XMLHttpRequest', 'HTTP_X_CSRF_TOKEN' => session()->token(),
    ], $body);
    foreach (['{', 'null', str_repeat('[', 65).str_repeat(']', 65)] as $invalid) {
        $send($invalid)->assertUnprocessable();
    }
    foreach ([['tree' => [['type' => 'script']]], ['workspace' => 'main'], ['operation' => 'bad'], ['scope' => str_repeat('a', 64)]] as $invalid) {
        $send(json_encode($invalid + $payload, JSON_THROW_ON_ERROR))->assertUnprocessable();
    }
    $send(str_repeat('x', 300001))->assertStatus(413);
    $receipt = $send(json_encode($payload, JSON_THROW_ON_ERROR))->assertOk()->assertJsonPath('revision.tree.0.caption', '  Private & literal  ')->json();
    $this->postJson($this->url.'/save', $payload)->assertOk()->assertExactJson($receipt);
    expect(DB::table('sve_layout_revisions')->count())->toBe(1);
});

it('binds both halves of a Git comparison to the signed authorized render', function () {
    $this->actingAs($this->designer);
    $id = $this->postJson($this->url.'/save', layoutPayload())->assertOk()->json('revision.id');
    $url = $this->url.'/preview-link?compact=1&revision='.$id;
    $single = $this->getJson($url)->assertOk()->json('url');
    $this->getJson($single.'&compare=baseline')->assertForbidden();
    $paired = $this->getJson($url.'&compare=baseline')->assertOk()->json('url');
    $base = $this->getJson($this->url.'/preview-link')->assertOk()->json('url');
    $baseline = $this->getJson($base)->assertOk()->json();
    $this->getJson($paired)->assertOk()->assertJsonPath('revision', $id)
        ->assertJsonPath('previous.html', $baseline['html'])->assertJsonPath('previous.css', $baseline['css']);
    $this->actingAs($this->other)->getJson($paired)->assertNotFound();
});

it('rolls back the workspace head when the first revision cannot be written', function () {
    $this->actingAs($this->designer);
    DB::unprepared("create trigger sve_interrupted_draft before insert on sve_layout_revisions begin select raise(abort, 'simulated draft interruption'); end");
    try {
        $this->postJson($this->url.'/save', layoutPayload())->assertStatus(503)->assertDontSee('simulated draft interruption');
    } finally {
        DB::unprepared('drop trigger sve_interrupted_draft');
    }

    expect(DB::table('sve_layout_heads')->count())->toBe(0)
        ->and(DB::table('sve_layout_revisions')->count())->toBe(0);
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

it('keeps the proposed preview and approval when the Git baseline image is unavailable', function () {
    config([
        'sunrice-visual-editor.layout.fields' => ['cover' => 'image'],
        'sunrice-visual-editor.layout.initial' => [
            ['type' => 'image', 'field' => 'cover', 'media' => 123] + layoutPayload()['tree'][0],
        ],
    ]);
    foreach ([$this->designer, $this->reviewer] as $user) {
        $user->givePermissionTo(Permission::findOrCreate('sunrice.media.view', Access::guard()));
    }
    $id = $this->actingAs($this->designer)->postJson($this->url.'/save', layoutPayload())->assertOk()->json('revision.id');
    $this->postJson($this->url.'/review', ['revision' => $id])->assertOk();
    $this->actingAs($this->reviewer);
    $url = $this->getJson($this->url.'/preview-link?revision='.$id.'&compare=baseline')->assertOk()->json('url');
    $preview = $this->getJson($url)->assertOk()->assertJsonPath('revision', $id)->assertJsonPath('previous', null);
    expect($preview->json('html'))->toContain('Private caption');
    $this->postJson($this->url.'/approve', layoutApprovalBody($id, null, $preview->json('approvalReceipt')))->assertOk();
});

it('hands an open request over to a newly configured reviewer', function () {
    $replacement = layoutUser('replacement@example.com', Access::REVIEW);
    $this->actingAs($this->designer);
    $revision = $this->postJson($this->url.'/save', layoutPayload())->assertOk()->json('revision.id');
    $submission = ['revision' => $revision];
    $this->postJson($this->url.'/review', $submission)->assertOk();
    $preview = $this->url.'/preview-link?revision='.$revision;
    $originalGrant = $this->actingAs($this->reviewer)->getJson($preview)->assertOk()->json('url');

    config(['sunrice-visual-editor.layout.reviewer' => (string) $replacement->id]);
    $this->getJson($originalGrant)->assertNotFound();

    $grant = $this->actingAs($replacement)->getJson($preview)->assertOk()->json('url');
    $receipt = $this->getJson($grant)->assertOk()->json('approvalReceipt');
    $this->postJson($this->url.'/approve', layoutApprovalBody($revision, null, $receipt))->assertOk();
    $this->actingAs($this->reviewer)->getJson($originalGrant)->assertNotFound();
    expect(DB::table('sve_layout_revisions')->count())->toBe(1);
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

function configureLayoutRelease(User $publisher): void
{
    config([
        'sunrice-visual-editor.layout.publishers' => [(string) $publisher->id],
        'sunrice-visual-editor.layout.verified_host' => 'localhost',
        'sunrice-visual-editor.layout.renderer_version' => 'test-v1',
        'sunrice-visual-editor.layout_activation' => true,
        'sunrice-cms.cache.pages' => false,
    ]);
}

function layoutApprovalBody(string $id, ?string $epoch, string $receipt): array
{
    return ['revision' => $id, 'expected' => $epoch, 'receipt' => $receipt];
}

function releaseLayoutBody(?string $target, ?string $epoch = null, bool $rollback = false): array
{
    return ['target' => $target, 'expected' => $epoch, 'rollback' => $rollback];
}

it('activates a reviewed release atomically and restores the Blade fallback without changing entry content', function () {
    $publisher = layoutUser('publisher@example.com', Access::PUBLISH);
    configureLayoutRelease($publisher);
    $view = '<?php $fragment = app(\Sunrice\VisualEditor\Layout\ActiveLayout::class)->render(); ?>'
        .'<html><body><p>{{ $title }}</p>@if ($fragment !== null){{ $fragment }}@else<p>Git layout</p>@endif</body></html>';
    file_put_contents($this->templates.'/collections/show.blade.php', $view);
    $this->get('/')->assertOk()->assertSee('Git layout')->assertDontSee('Private caption');

    $this->actingAs($this->designer);
    config(['sunrice-visual-editor.layout.inline' => true]);
    $payload = layoutPayload();
    $payload['tree'][0]['styles'] = ['phone' => ['spacing' => 'compact']];
    $id = $this->postJson($this->url.'/save', $payload)->assertOk()->json('revision.id');
    $this->postJson($this->url.'/review', ['revision' => $id])->assertOk();

    $this->actingAs($this->reviewer);
    $url = $this->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');
    $preview = $this->getJson($url)->assertOk()->json();
    $receipt = $preview['approvalReceipt'];
    $this->postJson($this->url.'/approve', layoutApprovalBody($id, null, 'invalid'))->assertConflict();
    $phone = config('sunrice-visual-editor.layout.phone', 767);
    config(['sunrice-visual-editor.layout.phone' => 600]);
    $this->postJson($this->url.'/approve', layoutApprovalBody($id, null, $receipt))->assertConflict();
    config(['sunrice-visual-editor.layout.phone' => $phone]);
    $this->postJson($this->url.'/approve', layoutApprovalBody($id, null, $receipt))->assertOk();
    $this->postJson($this->url.'/activate', releaseLayoutBody($id))->assertForbidden();

    $this->actingAs($publisher);
    $version = config('sunrice-visual-editor.layout.renderer_version');
    config(['sunrice-visual-editor.layout_activation' => false]);
    $this->postJson($this->url.'/activate', releaseLayoutBody($id))->assertConflict();
    config(['sunrice-visual-editor.layout_activation' => true, 'sunrice-visual-editor.layout.renderer_version' => null]);
    $this->postJson($this->url.'/activate', releaseLayoutBody($id))->assertConflict();
    config(['sunrice-visual-editor.layout.renderer_version' => $version]);
    $limiter = config('cache.limiter');
    config(['cache.limiter' => 'database']);
    $this->postJson($this->url.'/activate', releaseLayoutBody($id))->assertConflict();
    config(['cache.limiter' => $limiter]);
    $result = $this->postJson($this->url.'/activate', releaseLayoutBody($id))->assertOk()->json();
    $this->postJson($this->url.'/activate', releaseLayoutBody($id))->assertConflict();

    auth(Access::guard())->forgetUser();
    $this->get('/')->assertOk()->assertSee('Private caption')->assertSee($preview['html'], false)->assertSee($preview['css'], false)->assertDontSee('Git layout');
    config(['sunrice-visual-editor.layout.verified_host' => 'elsewhere.test']);
    $this->get('/')->assertOk()->assertSee('Git layout')->assertDontSee('Private caption');
    config(['sunrice-visual-editor.layout.verified_host' => 'localhost']);
    $revision = DB::table('sve_layout_revisions')->where('id', $id);
    $original = $revision->value('tree');
    $revision->update(['tree' => str_replace('Private caption', 'Unexpected copy', $original)]);
    // What was published is stored with the release, so its page stays.
    $this->get('/')->assertOk()->assertSee('Private caption')->assertDontSee('Git layout')->assertDontSee('Unexpected copy');
    $revision->update(['tree' => $original]);
    EntryTranslation::query()->where('slug', 'home')->update(['title' => 'Updated entry title']);

    $this->actingAs($publisher);
    config(['sunrice-visual-editor.read_only' => true]);
    $this->postJson($this->url.'/activate', releaseLayoutBody(null, $result['epoch'], true))->assertForbidden();
    $this->get('/')->assertOk()->assertSee('Private caption');
    config(['sunrice-visual-editor.read_only' => false]);
    $restored = $this->postJson($this->url.'/activate', releaseLayoutBody(null, $result['epoch'], true))->assertOk()->json();
    $this->get('/')->assertOk()->assertSee('Git layout')->assertSee('Updated entry title')->assertDontSee('Private caption');
    $artifact = DB::table('sve_layout_releases')->where('id', $result['release']);
    $css = $artifact->value('css');
    $artifact->update(['css' => 'incomplete']);
    $this->postJson($this->url.'/activate', releaseLayoutBody($result['release'], $restored['epoch'], true))->assertConflict();
    $this->get('/')->assertOk()->assertSee('Git layout');
    $artifact->update(['css' => $css]);
    $this->postJson($this->url.'/activate', releaseLayoutBody($result['release'], $restored['epoch'], true))->assertOk();
    $this->get('/')->assertOk()->assertSee('Private caption')->assertSee('Updated entry title');

    expect(DB::table('sve_layout_audit')->orderBy('id')->pluck('action')->all())->toBe(['approve', 'activate', 'rollback', 'rollback'])
        ->and(DB::table('sve_layout_revisions')->count())->toBe(1)
        ->and(DB::table('sve_layout_releases')->count())->toBe(1);
});

it('names the versions on the page by when they were saved, and only those', function () {
    $this->actingAs($this->designer);
    $first = $this->postJson($this->url.'/save', layoutPayload())->assertOk()->json('revision.id');
    $second = $this->postJson($this->url.'/save', layoutPayload('Second caption', $first))->assertOk()->json('revision.id');
    $this->postJson($this->url.'/review', ['revision' => $second])->assertOk();
    $saved = DB::table('sve_layout_revisions')->where('id', $second)->value('created_at');

    foreach ([$this->designer, $this->reviewer] as $user) {
        $versions = (array) $this->actingAs($user)->get($this->url)->assertOk()->inertiaProps('versions');
        expect(array_keys($versions))->toBe([$second])
            ->and(Carbon::parse($versions[$second]['savedAt'])->equalTo($saved))->toBeTrue()
            ->and($versions[$second]['savedAt'])->toMatch('/[+-]\d\d:\d\d$/');
    }
    expect((array) $this->actingAs($this->other)->get($this->url)->assertOk()->inertiaProps('versions'))->toBe([]);
});

it('rejects expired approvals, advanced draft heads and an interrupted release transaction', function () {
    $publisher = layoutUser('publisher@example.com', Access::PUBLISH);
    configureLayoutRelease($publisher);
    $this->actingAs($this->designer);
    $id = $this->postJson($this->url.'/save', layoutPayload())->assertOk()->json('revision.id');
    $this->postJson($this->url.'/review', ['revision' => $id])->assertOk();
    $this->actingAs($this->reviewer);
    $url = $this->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');
    $receipt = $this->getJson($url)->assertOk()->json('approvalReceipt');
    $this->postJson($this->url.'/approve', layoutApprovalBody($id, null, $receipt))->assertOk();

    $this->actingAs($publisher);
    DB::unprepared("create trigger sve_interrupted_release before insert on sve_layout_audit when new.action = 'activate' begin select raise(abort, 'simulated interruption'); end");
    $this->postJson($this->url.'/activate', releaseLayoutBody($id))->assertStatus(503)->assertDontSee('simulated interruption');
    DB::unprepared('drop trigger sve_interrupted_release');
    expect(DB::table('sve_layout_active')->value('release'))->toBeNull()
        ->and(DB::table('sve_layout_active')->value('epoch'))->toBeNull()
        ->and(DB::table('sve_layout_releases')->count())->toBe(0);

    $this->travel(25)->hours();
    $this->postJson($this->url.'/activate', releaseLayoutBody($id))->assertConflict();
    $this->travelBack();
    $this->actingAs($this->designer)->postJson($this->url.'/save', layoutPayload('Newer draft', $id))->assertOk();
    $this->actingAs($publisher)->postJson($this->url.'/activate', releaseLayoutBody($id))->assertConflict();
    expect(DB::table('sve_layout_releases')->count())->toBe(0);
});

it('renews the exact current revision after approval expiry and a release epoch change', function () {
    $publisher = layoutUser('publisher@example.com', Access::PUBLISH);
    configureLayoutRelease($publisher);
    $this->actingAs($this->designer);
    $id = $this->postJson($this->url.'/save', layoutPayload())->assertOk()->json('revision.id');
    $this->postJson($this->url.'/review', ['revision' => $id])->assertOk();

    $this->actingAs($this->reviewer);
    $grant = $this->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');
    $receipt = $this->getJson($grant)->assertOk()->json('approvalReceipt');
    $this->postJson($this->url.'/approve', layoutApprovalBody($id, null, $receipt))->assertOk();

    $this->travel(25)->hours();
    $this->actingAs($publisher)->postJson($this->url.'/activate', releaseLayoutBody($id))->assertConflict();
    $this->actingAs($this->reviewer)->postJson($this->url.'/approve', layoutApprovalBody($id, null, $receipt))->assertConflict();
    $grant = $this->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');
    $receipt = $this->getJson($grant)->assertOk()->json('approvalReceipt');
    $this->postJson($this->url.'/approve', layoutApprovalBody($id, null, $receipt))->assertOk();
    $this->postJson($this->url.'/approve', layoutApprovalBody($id, null, $receipt))->assertOk();

    $this->actingAs($publisher);
    $active = $this->postJson($this->url.'/activate', releaseLayoutBody($id))->assertOk()->json('epoch');
    $epoch = $this->postJson($this->url.'/activate', releaseLayoutBody(null, $active, true))->assertOk()->json('epoch');
    $this->postJson($this->url.'/activate', releaseLayoutBody($id, $epoch))->assertConflict();

    $this->actingAs($this->reviewer);
    $this->postJson($this->url.'/approve', layoutApprovalBody($id, $epoch, $receipt))->assertConflict();
    $grant = $this->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');
    $receipt = $this->getJson($grant)->assertOk()->json('approvalReceipt');
    $this->postJson($this->url.'/approve', layoutApprovalBody($id, $epoch, $receipt))->assertOk();
    $this->actingAs($publisher)->postJson($this->url.'/activate', releaseLayoutBody($id, $epoch))->assertOk();

    expect(DB::table('sve_layout_audit')->orderBy('id')->pluck('action')->all())
        ->toBe(['approve', 'approve', 'activate', 'rollback', 'approve', 'activate'])
        ->and(DB::table('sve_layout_approvals')->count())->toBe(1)
        ->and(DB::table('sve_layout_revisions')->count())->toBe(1);
    $this->travelBack();
});

it('requires approved published media to still be available at activation', function () {
    $this->setUpEveryField();
    $publisher = layoutUser('publisher@example.com', Access::PUBLISH);
    configureLayoutRelease($publisher);
    $translation = $this->everything->mainTranslation();
    $media = $translation->values()['cover'];
    Storage::fake('public');
    Storage::disk('public')->put($media->path, 'fixture', 'public');
    config([
        'sunrice-visual-editor.layout.path' => '/things/everything',
        'sunrice-visual-editor.layout.translation' => $translation->getKey(),
        'sunrice-visual-editor.layout.fields' => ['cover' => 'image'],
    ]);

    $payload = layoutPayload();
    $payload['tree'][0]['type'] = 'image';
    $payload['tree'][0]['field'] = 'cover';
    $payload['tree'][0]['media'] = $media->getKey();
    $this->actingAs($this->designer);
    $id = $this->postJson($this->url.'/save', $payload)->assertOk()->json('revision.id');
    $this->postJson($this->url.'/review', ['revision' => $id])->assertOk();
    $this->actingAs($this->reviewer);
    $url = $this->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');
    $preview = $this->getJson($url)->assertOk();
    expect($preview->json('html'))->toContain('Alt of cover');
    $this->postJson($this->url.'/approve', layoutApprovalBody($id, null, $preview->json('approvalReceipt')))->assertOk();

    // A conflict copy from an older client retains the imported image ID but no pin or parent.
    $copy = $payload;
    $copy['workspace'] = $copy['operation'] = (string) Str::uuid();
    $copy['tree'][0]['id'] = 'f5ed1700'.substr((string) Str::uuid(), 8);
    $copyId = $this->actingAs($this->designer)->postJson($this->url.'/save', $copy)->assertOk()->json('revision.id');
    $this->postJson($this->url.'/review', ['revision' => $copyId])->assertOk();
    $link = $this->actingAs($this->reviewer)->getJson($this->url.'/preview-link?revision='.$copyId)->assertOk()->json('url');
    $proof = $this->getJson($link)->assertOk()->json('approvalReceipt');
    $this->postJson($this->url.'/approve', layoutApprovalBody($copyId, null, $proof))->assertOk();
    $this->actingAs($publisher)->postJson($this->url.'/activate', releaseLayoutBody($copyId))->assertConflict();

    Storage::disk('public')->delete($media->path);
    $this->actingAs($publisher)->postJson($this->url.'/activate', releaseLayoutBody($id))->assertUnprocessable();
    expect(DB::table('sve_layout_active')->value('release'))->toBeNull();
    expect(DB::table('sve_layout_releases')->count())->toBe(0);
});

it('keeps the action closed and returns a private retry response when rate-limit storage fails', function () {
    $throttle = Mockery::mock(ThrottleRequests::class);
    $throttle->shouldReceive('handle')->once()->andThrow(new RuntimeException('Private cache diagnostics'));
    $middleware = new PrivateLayout($throttle);

    $response = $middleware->handle(
        Request::create('/admin/visual-editor/layout/save', 'POST'),
        fn () => throw new LogicException('The write action must stay closed.'),
    );

    expect($response->getStatusCode())->toBe(503)
        ->and($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and($response->getContent())->not->toContain('Private cache diagnostics');
});

it('requires explicit opt-in, draft visibility, locale and update rights for translated titles', function () {
    $translation = EntryTranslation::query()->findOrFail(config('sunrice-visual-editor.layout.translation'));
    $body = ['scope' => Scope::forRequest(Request::create('http://localhost/'))->key(),
        'version' => $translation->version, 'title' => 'Selamat datang di pesisir', 'publish' => true];
    $url = $this->url.'/title';
    $this->actingAs($this->designer)->postJson($url, $body)->assertForbidden();
    config(['sunrice-visual-editor.layout.inline' => true]);
    $this->postJson($url, $body)->assertForbidden();
    foreach (['cms.entries.update', 'cms.entries.view-drafts'] as $permission) {
        $this->designer->givePermissionTo(Permission::findOrCreate($permission, Access::guard()));
    }
    $this->postJson($url, ['scope' => 'another locale'] + $body)->assertForbidden();
    $this->postJson($url, $body)->assertOk()->assertJsonPath('title', $body['title']);
    $this->postJson($url, $body)->assertConflict();
    expect($translation->fresh()->title)->toBe($translation->title)
        ->and($translation->fresh()->draft_data)->toBe($translation->draft_data)
        ->and($translation->fresh()->draft_title)->toBe($body['title']);
    config(['sunrice-visual-editor.read_only' => true]);
    $this->postJson($url, $body)->assertForbidden();
});

it('keeps responsive styles scoped and hidden sections out of the signed preview', function () {
    $body = layoutPayload();
    $body['tree'][0]['styles'] = ['phone' => ['spacing' => 'compact'], 'base' => ['align' => 'center']];
    $body['tree'][] = layoutPayload('Hidden copy')['tree'][0] + ['hidden' => true];
    $this->actingAs($this->designer)->postJson($this->url.'/save', $body)->assertUnprocessable();
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.phone' => 600]);
    $id = $this->postJson($this->url.'/save', $body)->assertOk()->json('revision.id');
    $link = $this->getJson($this->url.'/preview-link?revision='.$id)->json('url');
    $result = $this->getJson($link)->assertOk();
    expect($result->json('html'))->not->toContain('Hidden copy')
        ->and($result->json('html'))->toContain('class="sve-layout sve-inline-page"', 'class="sve-sheet"')
        ->and($result->json('css'))->toStartWith(file_get_contents(__DIR__.'/../../resources/css/layout-inline.css'))
        ->and($result->json('css'))->toContain('@media(max-width:600px){.sve-layout .sv-phone-spacing-compact{padding:.75rem}}');
});

it('checks media permission on save and renders intrinsic dimensions and escaped alt text', function () {
    $this->setUpEveryField();
    $translation = $this->everything->mainTranslation();
    $media = $translation->values()['cover'];
    $media->forceFill(['width' => 800, 'height' => 600])->save();
    Storage::fake('public');
    Storage::disk('public')->put($media->path, 'fixture', 'public');
    config([
        'sunrice-visual-editor.layout.inline' => true,
        'sunrice-visual-editor.layout.path' => '/things/everything',
        'sunrice-visual-editor.layout.translation' => $translation->getKey(),
        'sunrice-visual-editor.layout.fields' => ['cover' => 'image'],
    ]);
    $body = layoutPayload();
    $node = &$body['tree'][0];
    $node['type'] = 'image';
    $node['field'] = 'cover';
    $node['media'] = $media->getKey();
    $node['alt'] = '<seed>';
    $this->actingAs($this->designer)->postJson($this->url.'/save', $body)->assertForbidden();
    $this->designer->givePermissionTo(Permission::findOrCreate('sunrice.media.view', Access::guard()));
    foreach ([false, true] as $decorative) {
        $node['decorative'] = $decorative;
        $body['operation'] = (string) Str::uuid();
        $id = $this->postJson($this->url.'/save', $body)->assertOk()->json('revision.id');
        $link = $this->getJson($this->url.'/preview-link?revision='.$id)->json('url');
        $html = $this->getJson($link)->assertOk()->json('html');
        expect($html)->toContain('width="800" height="600"')->toContain($decorative ? 'alt=""' : 'alt="&lt;seed&gt;"');
        $body['base'] = $id;
    }
});

it('keeps an entry author out of layout controls even if listed for the pilot', function () {
    $author = layoutUser('author@example.com', Access::OPEN, 'cms.entries.update-own', 'cms.entries.view-drafts', 'sunrice.media.view');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.designers' => [(string) $author->id]]);
    $this->actingAs($author)->get($this->url)->assertNotFound();
    $this->postJson($this->url.'/title', ['title' => 'Forbidden', 'scope' => 'test', 'version' => 1])->assertNotFound();
    $this->postJson($this->url.'/save', layoutPayload())->assertNotFound();
    expect(DB::table('sve_layout_revisions')->count())->toBe(0);
});

it('requires a literal section list and validates every section independently of the save envelope', function () {
    $this->actingAs($this->designer);
    $url = $this->url.'/save';
    $payload = layoutPayload('  Seedlings  ');
    $missing = $payload;
    unset($missing['tree']);
    $this->postJson($url, $missing)->assertUnprocessable();
    $this->postJson($url, ['tree' => 'invalid'] + $payload)->assertUnprocessable();
    $this->postJson($url, ['tree' => [['unsupported' => true] + $payload['tree'][0]]] + $payload)->assertUnprocessable();
    $this->postJson($url, ['operation' => 'invalid'] + $payload)->assertUnprocessable();
    expect(DB::table('sve_layout_revisions')->count())->toBe(0);
    $this->postJson($url, $payload)->assertOk()->assertJsonPath('revision.tree.0.caption', '  Seedlings  ');
});

it('only resolves public images from the application origin for layout bindings', function () {
    $this->setUpEveryField();
    $media = $this->everything->mainTranslation()->values()['cover'];
    config(['app.url' => 'https://site.test']);
    foreach (['http://site.test', 'https://site.test'] as $origin) {
        $disk = Storage::fake('public', ['url' => $origin.'/storage']);
        $disk->put($media->path, 'fixture', 'public');
        $image = SunriceBridge::layoutImage($media, 'en');
        expect($image !== null)->toBe($origin === 'https://site.test');
        $disk->setVisibility($media->path, 'private');
        expect(SunriceBridge::layoutImage($media, 'en'))->toBeNull();
    }
});

it('rolls back the title write if the CMS cannot refresh the saved draft', function () {
    config(['sunrice-visual-editor.layout.inline' => true]);
    foreach (['cms.entries.update', 'cms.entries.view-drafts'] as $permission) {
        $this->designer->givePermissionTo(Permission::findOrCreate($permission, Access::guard()));
    }
    $translation = EntryTranslation::query()->findOrFail(config('sunrice-visual-editor.layout.translation'));
    $scope = Scope::forRequest(Request::create('http://localhost/'));
    EntryTranslation::retrieved(static function (EntryTranslation $entry): void {
        if ($entry->draft_title === 'Interrupted title') {
            throw new RuntimeException('Interrupted refresh');
        }
    });

    expect(fn () => app(SaveLayoutTitle::class)->handle($scope, $this->designer, $scope->key(), $translation->version, 'Interrupted title'))
        ->toThrow(RuntimeException::class, 'Interrupted refresh');
    expect($translation->fresh()->version)->toBe($translation->version)
        ->and($translation->fresh()->draft_title)->toBe($translation->draft_title);
});

it('isolates pinned library copies on Home and About and preserves older output', function () {
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true]);
    $this->actingAs($this->designer);
    $save = function (?string $base = null, int $version = 1, string $title = 'Shared headline') {
        $payload = layoutPayload(base: $base);
        $payload['tree'][0]['version'] = $version;
        $payload['tree'][0]['title'] = $title;

        return $this->postJson($this->url.'/save', $payload)->assertOk()->json('revision');
    };
    $preview = function (string $id) {
        $url = $this->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');

        return $this->getJson($url)->assertOk()->json('html');
    };
    $home = $save();
    $original = $preview($home['id']);
    expect($original)->toContain('edition-1');
    $about = EntryTranslation::query()->where('slug', 'about')->firstOrFail();
    config(['sunrice-visual-editor.layout.path' => '/about', 'sunrice-visual-editor.layout.translation' => $about->id]);
    $this->getJson($this->url.'/preview-link?revision='.$home['id'])->assertNotFound();
    $copy = $save();
    expect($copy['tree'][0]['id'])->not->toBe($home['tree'][0]['id']);
    $edited = $save($copy['id'], 2, 'About only');
    expect($preview($edited['id']))->toContain('edition-2', 'About only')
        ->and($preview($copy['id']))->toBe($original);
    config(['sunrice-visual-editor.layout.path' => '/', 'sunrice-visual-editor.layout.translation' => EntryTranslation::query()->where('slug', 'home')->firstOrFail()->id]);
    expect($preview($home['id']))->toBe($original);
    $this->postJson($this->url.'/save', layoutPayload())->assertConflict()->assertJsonPath('conflict.id', $home['id']);
});

it('keeps a prior active release intact when a reviewed preset goes missing', function () {
    $publisher = layoutUser('publisher@example.com', Access::PUBLISH);
    configureLayoutRelease($publisher);
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true]);
    file_put_contents($this->templates.'/collections/show.blade.php', '<?php echo app(\Sunrice\VisualEditor\Layout\ActiveLayout::class)->render(); ?>');
    $approve = function (array $payload, ?string $epoch) {
        $id = $this->actingAs($this->designer)->postJson($this->url.'/save', $payload)->assertOk()->json('revision.id');
        $this->postJson($this->url.'/review', ['revision' => $id])->assertOk();
        $url = $this->actingAs($this->reviewer)->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');
        $receipt = $this->getJson($url)->assertOk()->json('approvalReceipt');
        $this->postJson($this->url.'/approve', layoutApprovalBody($id, $epoch, $receipt))->assertOk();

        return $id;
    };
    $prior = $approve(layoutPayload('Last reviewed'), null);
    $epoch = $this->actingAs($publisher)->postJson($this->url.'/activate', releaseLayoutBody($prior))->assertOk()->json('epoch');
    $copy = layoutPayload('Imported, all pins removed');
    $copy['workspace'] = 'f5ed1700'.substr((string) Str::uuid(), 8);
    $copyId = $approve($copy, $epoch);
    $this->actingAs($publisher)->postJson($this->url.'/activate', releaseLayoutBody($copyId, $epoch))->assertConflict();
    $new = layoutPayload('Unreleased', $prior);
    $new['tree'][0]['version'] = 1;
    $target = $approve($new, $epoch);
    $this->actingAs($publisher)->postJson($this->url.'/activate', releaseLayoutBody($target, $epoch))->assertConflict();
    config(['sunrice-visual-editor.layout.library' => false]);
    $this->postJson($this->url.'/activate', releaseLayoutBody($target, $epoch))->assertUnprocessable();
    expect(DB::table('sve_layout_active')->value('epoch'))->toBe($epoch);
    auth(Access::guard())->forgetUser();
    $this->get('/')->assertOk()->assertSee('Last reviewed')->assertDontSee('Unreleased');
});

it('rejects unavailable pins, unsafe links, unsupported overrides and recursive grids', function () {
    $payload = layoutPayload();
    $node = ['type' => 'cta', 'version' => 1, 'href' => '/visit', 'label' => 'Visit'] + $payload['tree'][0];
    $payload['tree'] = [$node];
    $this->actingAs($this->designer)->postJson($this->url.'/save', $payload)->assertUnprocessable();
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true]);
    $this->actingAs($this->reviewer)->postJson($this->url.'/save', $payload)->assertForbidden();
    $this->actingAs($this->designer);
    foreach ([['version' => '1'], ['version' => 3], ['href' => '//outside'], ['href' => '/\\outside'], ['href' => 'javascript:alert(1)'], ['href' => '/%2fother'], ['href' => null], ['media' => 2], ['styles' => ['base' => ['color' => 'red']]], ['type' => 'card-group', 'caption' => '', 'children' => [$node]]] as $invalid) {
        $payload['tree'] = [$invalid + $node];
        $this->postJson($this->url.'/save', $payload)->assertUnprocessable();
    }
    expect(DB::table('sve_layout_revisions')->count())->toBe(0);
});

it('requires a fresh scoped review and creates an independent private workspace exactly once', function () {
    $this->actingAs($this->designer);
    $this->postJson($this->url.'/save', layoutPayload())->assertOk();
    $html = '<section class="banner"><h1>Tideline</h1><p>Local copy</p><ul><li>One</li><li>Two</li></ul><a href="/visit">Visit</a></section>';
    $send = fn (string $body, ?string $ticket = null) => $this->call('POST', $this->url.'/import', [], [], [], array_filter(['CONTENT_TYPE' => 'text/plain', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token(), 'HTTP_X_CONFIRM_IMPORT' => $ticket]), $body);
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true]);
    $send($html)->assertForbidden();
    config(['sunrice-visual-editor.layout.import' => true]);
    $send($html)->assertForbidden();
    app()->instance('env', 'local');
    $send(str_repeat('a', 100001))->assertStatus(413);
    $send(str_pad('<p>x</p>', 100000))->assertOk();
    $send(str_repeat('<p>x</p>', 500))->assertOk()->assertJsonPath('count', 1000);
    $send(str_repeat('<div>', 18).'<p>x</p>'.str_repeat('</div>', 18))->assertOk();
    $blocked = $send('<form/><p style="color:red" onclick="run()">No</p>')->assertUnprocessable();
    expect($blocked->json('message'))->toContain('#1 · a form, field or button', '#2 · p onclick')->not->toContain('run()', 'color:red');
    foreach (['<a href="//bad">Go</a>', '<img src="cover">', '<p style="background:url(https://outside)">Hi</p>', str_repeat('<p>x</p>', 501), str_repeat('<div>', 20).'<p>x</p>'.str_repeat('</div>', 20)] as $bad) {
        $send($bad)->assertStatus(422);
    }
    $report = $send($html)->assertOk()->assertJsonPath('tree.0.version', 2)->assertJsonPath('tree.1.children.1.title', 'Two')->assertJsonPath('tree.2.href', '/visit')->json();
    expect($send($html)->json('tree'))->toBe($report['tree']);
    $ticket = $report['ticket'];
    $send($html.' ', $ticket)->assertStatus(409)->assertJsonPath('message', 'The page or its photos changed since the review. Review the page again, then create the draft.');
    // Each refusal says its own reason: the screen shows it as it is.
    $this->travel(4)->minutes();
    $send($html, $ticket)->assertStatus(409)->assertJsonPath('message', 'The review was open for more than three minutes. Review the page again, then create the draft.');
    $this->travelBack();
    $heads = array_map(fn (int $n) => ['scope' => Scope::forRequest(Request::create('http://localhost/'))->key(), 'actor' => (string) $this->designer->id, 'workspace' => (string) Str::uuid(), 'revision' => null], range(1, SaveLayoutDraft::COPIES));
    DB::table('sve_layout_heads')->insert($heads);
    expect($send($html, $ticket)->assertStatus(409)->json('message'))->toContain('You have 100 drafts and copies of this page')->not->toContain('three minutes');
    DB::table('sve_layout_heads')->whereIn('workspace', array_column($heads, 'workspace'))->delete();
    $this->actingAs($this->other);
    $send($html, $ticket)->assertStatus(409);
    $this->actingAs($this->reviewer);
    $send($html)->assertForbidden();
    $this->actingAs($this->designer);
    config(['sunrice-visual-editor.read_only' => true]);
    $send($html, $ticket)->assertForbidden();
    config(['sunrice-visual-editor.read_only' => false]);
    $this->assertDatabaseCount('sve_layout_revisions', 1);
    $workspace = $send($html, $ticket)->assertOk()->json('workspace');
    $send($html, $ticket)->assertOk()->assertJsonPath('workspace', $workspace);
    $this->assertDatabaseCount('sve_layout_revisions', 2);
    $this->assertDatabaseHas('sve_layout_heads', ['workspace' => 'main']);
    $this->assertDatabaseHas('sve_layout_heads', ['workspace' => $workspace]);
    $this->travel(4)->minutes();
    $send($html, $ticket)->assertStatus(409);
});

it('keeps typed nested presentations local and revalidates them on every write', function () {
    app()->instance('env', 'local');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    $this->actingAs($this->designer);
    $this->getJson($this->url.'/preview-link')->assertOk();
    $this->withHeader('X-CSRF-TOKEN', session()->token());
    $send = fn (string $body, ?string $ticket = null) => $this->call('POST', $this->url.'/import', [], [], [], array_filter(['CONTENT_TYPE' => 'text/plain', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token(), 'HTTP_X_CONFIRM_IMPORT' => $ticket]), $body);
    foreach (['background:url(bad)', 'width:var(--size)', 'color:expression(run())', 'color:#fff;@import', 'padding:{{ code }}'] as $style) {
        $send('<p style="'.$style.'">Bad</p>')->assertUnprocessable();
    }
    $send('<p style="margin:1.5rem auto;color:rgb(12, 34, 56);box-shadow:0 4px 10px rgba(0,0,0,.5);font-weight:bold">Label</p>')
        ->assertOk()->assertJsonPath('tree.0.paint.margin', ['px', 24, 'auto'])
        ->assertJsonPath('tree.0.paint.color', ['hex', '0c2238'])
        ->assertJsonPath('tree.0.paint.box-shadow', ['shadow', 0, 4, 10, '00000080'])
        ->assertJsonPath('tree.0.paint.font-weight', ['number', 700]);
    $html = '<main style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));padding:clamp(10px,4vw,32px);position:fixed"><article style="border:1px solid #abc"><h2 style="font-size:38px;color:#112233">Seeds</h2><p style="margin:0 auto">A &amp; B</p></article></main>';
    $report = $send($html)->assertOk()->assertJsonPath('tree.0.paint.grid-template-columns', ['fit', 300])->assertJsonPath('tree.0.children.0.children.0.paint.color', ['hex', '112233'])->json();
    expect($report['warnings'][0])->toContain('position can’t be used here and was left out');
    $workspace = $send($html, $report['ticket'])->assertOk()->json('workspace');
    $revision = DB::table('sve_layout_revisions')->first();
    expect($revision->tree)->not->toContain('position', '<main', 'clamp(', 'display:grid');
    $tree = json_decode($revision->tree, true);
    expect($tree[0]['children'][0]['children'][1]['id'])->toStartWith('f5ed1700-');
    $link = $this->getJson($this->url.'/preview-link?revision='.$revision->id)->assertOk()->json('url');
    $preview = $this->getJson($link)->assertOk()->json();
    expect($preview['css'])->toContain('clamp(10px,4cqw,32px)', 'border:1px solid #abc', 'color:#112233');
    expect($preview['html'])->toContain('A &amp; B')->not->toContain('style=');
    $payload = layoutPayload();
    $payload['tree'] = $tree;
    $this->postJson($this->url.'/save', $payload)->assertForbidden();
    $payload['workspace'] = $workspace;
    $payload['base'] = $revision->id;
    foreach ([['element' => 'script'], ['paint' => ['color' => ['hex', 'fff;background:url(x)']]], ['paint' => ['width' => ['px', 1921]]], ['paint' => ['position' => ['choice', 'fixed']]], ['paint' => ['font-family' => ['font', []]]], ['paint' => ['margin' => ['px', -1]]]] as $change) {
        $bad = $payload;
        $bad['tree'][0]['children'][0] = $change + $tree[0]['children'][0];
        $this->postJson($this->url.'/save', $bad)->assertUnprocessable();
    }
    config(['sunrice-visual-editor.layout.fields' => ['cover' => 'image']]);
    $bad = $payload;
    $bad['tree'][0]['children'][0]['children'][0] = ['element' => 'img', 'type' => 'image', 'title' => '', 'field' => 'cover', 'media' => 1] + $tree[0]['children'][0]['children'][0];
    $this->postJson($this->url.'/save', $bad)->assertForbidden();
    config(['sunrice-visual-editor.layout.fields' => ['title' => 'text']]);
    $payload['tree'][0]['children'][0]['children'][0]['title'] = 'Revised';
    $this->postJson($this->url.'/save', $payload)->assertOk();
    config(['sunrice-visual-editor.layout.import' => false]);
    $this->postJson($this->url.'/save', $payload)->assertUnprocessable();
    $this->assertDatabaseCount('sve_layout_revisions', 2);
});

it('binds selected CSS bytes to the review and persists only typed matching rules', function () {
    app()->instance('env', 'local');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    $this->actingAs($this->designer);
    $this->getJson($this->url.'/preview-link')->assertOk();
    $send = fn (string $body, ?string $ticket = null) => $this->call('POST', $this->url.'/import', [], [], [], array_filter(['CONTENT_TYPE' => 'text/plain', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token(), 'HTTP_X_CONFIRM_IMPORT' => $ticket]), $body);
    $html = '<link href="./a.css" rel="stylesheet"><link rel="stylesheet" href="/css/b.css"><main id="unique"><section><p class="intro" style="padding-left:6px">Hi</p></section></main>';
    $files = [['name' => 'b.css', 'css' => 'p{color:red} @media screen and (min-width: 600px) and (max-width: 800px){main .intro{padding:20px}} p:hover{color:blue} section:is(h1,p,h2){color:red} @media print{p{padding:12px}}'], ['name' => 'a.css', 'css' => '#unique section > p.intro{color:#123} p{color:black} main > p{color:white}']];
    $body = json_encode(compact('html', 'files'));
    $send($html)->assertUnprocessable();
    foreach (['@import "x";', 'p{background:url(x)}', 'p{color:red', 'p{color:expression(x)}', str_repeat('p{color:red}', 257)] as $bad) {
        $send(str_replace('p{color:black}', $bad, $body))->assertUnprocessable();
    }
    $send(str_replace('b.css', 'a.css', $body))->assertUnprocessable();
    $send(str_replace('a.css', 'https://evil.invalid/a.css', $body))->assertUnprocessable();
    $review = $send($body)->assertOk()->json();
    expect($review['warnings'][0])->toContain('b.css: a rule can’t be used here and was left out');
    expect($review['warnings'][1])->toContain('a rule can’t be used here and was left out');
    expect($review['warnings'][2])->toContain('left out');
    $p = $review['tree'][0]['children'][0]['children'][0];
    expect($p['cascade'])->toBe([[0, null, ['color' => ['hex', '000000']]], [0, null, ['color' => ['hex', 'ff0000']]], [600, 800, ['padding' => ['px', 20]]], [0, null, ['color' => ['hex', '123']]]]);
    $send(str_replace('black', 'green', $body), $review['ticket'])->assertConflict();
    $workspace = $send($body, $review['ticket'])->assertOk()->json('workspace');
    $revision = DB::table('sve_layout_revisions')->first();
    expect($revision->tree)->not->toContain('unique', 'intro', 'a.css', '@media', '<main');
    $link = $this->getJson($this->url.'/preview-link?revision='.$revision->id)->assertOk()->json('url');
    expect($this->getJson($link)->assertOk()->json('css'))->toContain('@media (min-width:600px) and (max-width:800px)', 'padding-left:6px');
    $payload = layoutPayload();
    $payload['tree'] = json_decode($revision->tree, true);
    $payload['workspace'] = $workspace;
    $payload['base'] = $revision->id;
    foreach ([['all' => ['width' => ['choice', 'url(x)']]], ['tablet' => null], ['phone' => ['color' => ['hex', '000;display:none']]], ['@media' => $p['paint']]] as $bad) {
        $payload['tree'][0]['edits'] = $bad;
        $this->withHeader('X-CSRF-TOKEN', session()->token())->postJson($this->url.'/save', $payload)->assertUnprocessable();
    }
    $payload['tree'][0]['edits'] = ['desktop' => ['gap' => ['px', 25]], 'all' => ['gap' => ['px', 10]], 'phone' => ['gap' => ['px', 5]], 'tablet' => ['gap' => ['px', 15]]];
    $id = $this->postJson($this->url.'/save', $payload)->assertOk()->json('revision.id');
    $link = $this->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');
    $css = $this->getJson($link)->assertOk()->json('css');
    expect($css)->toContain('@media (max-width:767px)', '@media (min-width:768px) and (max-width:1023px)', '@media (min-width:1024px)');
    expect(strpos($css, 'gap:10px'))->toBeLessThan(strpos($css, 'gap:25px'));
    foreach ([['0', null, $p['paint']], [900, 500, $p['paint']], [0, null, ['color' => ['hex', 'abc;position:fixed']]], [0, '900px', $p['paint']]] as $bad) {
        $payload['tree'][0]['cascade'] = [$bad];
        $this->withHeader('X-CSRF-TOKEN', session()->token())->postJson($this->url.'/save', $payload)->assertUnprocessable();
    }
});

it('preserves compound and descendant selector boundaries around CSS comments', function () {
    $parser = new FragmentImport;
    $html = '<link rel="stylesheet" href="a.css"><section class="outer"><p class="inner">Nested</p></section><p class="outer inner">Both</p>';
    $convert = fn (string $css) => $parser->convert(json_encode(['html' => $html, 'files' => [['name' => 'a.css', 'css' => $css]]], JSON_THROW_ON_ERROR), []);
    $report = $convert('.outer/**/.inner {color:red} .outer /* note */.inner {color:blue}');
    expect($report['tree'][0]['children'][0]['cascade'])->toBe([[0, null, ['color' => ['hex', '0000ff']]]])
        ->and($report['tree'][1]['cascade'])->toBe([[0, null, ['color' => ['hex', 'ff0000']]]]);
    expect(fn () => $convert('.ou/**//**/ter {color:red}'))->toThrow(ValidationException::class);
});

it('resolves bounded root constants in link order before parsing typed values', function () {
    $parser = new FragmentImport;
    $html = '<link rel="stylesheet" href="a.css"><link rel="stylesheet" href="b.css"><p style="color:var(--Ink, red)">Test</p>';
    $convert = fn (string $css) => $parser->convert(json_encode(['html' => $html, 'files' => [
        ['name' => 'a.css', 'css' => ':root{--Ink:red} p{background:linear-gradient(90deg,var(--Ink),var(--sky, #abc));width:var(--w, 80vw)}'],
        ['name' => 'b.css', 'css' => $css],
    ]], JSON_THROW_ON_ERROR), []);
    $node = $convert(':root{--Ink:#123;--ink:#000}')['tree'][0];
    expect($node['paint']['color'])->toBe(['hex', '123'])
        ->and($node['cascade'][0][2]['background-image'])->toBe(['gradient', 90, '123', 'abc'])
        ->and($node['cascade'][0][2]['width'])->toBe(['vw', 80])
        ->and(json_encode($node))->not->toContain('--Ink', 'var(');
    foreach ([':root{--a:var(--a)}', ':root{--a:url(foo)}', 'p{--a:red}', 'p{width:var(--missing)}',
        'p{color:var(--Ink,url(x))}', 'p{color:var(--Ink,var(--ink))}', 'p{padding:var(--a,2)px}',
        ':root{'.implode(';', array_map(fn ($i) => "--x$i:red", range(1, 33))).'}'] as $bad) {
        expect(fn () => $convert($bad))->toThrow(ValidationException::class);
    }
});

function enableLayoutBindings(): void
{
    app()->instance('env', 'local');
    config([
        'sunrice-visual-editor.layout_activation' => false,
        'sunrice-visual-editor.layout.inline' => true,
        'sunrice-visual-editor.layout.library' => true,
        'sunrice-visual-editor.layout.import' => true,
        'sunrice-visual-editor.layout.bindings' => true,
    ]);
}

it('previews only authorized public collection cards and stores no content snapshot', function () {
    config([
        'sunrice-visual-editor.layout.fields' => ['recent' => 'cards'],
        'sunrice-visual-editor.layout.collections' => ['recent' => ['collection' => 'articles', 'limit' => 2]],
    ]);
    enableLayoutBindings();
    $url = '/admin/visual-editor/layout';
    $this->actingAs($this->designer)->getJson($url.'/preview-link')->assertOk();
    $this->withHeader('X-CSRF-TOKEN', session()->token());
    $body = layoutPayload();
    $body['scope'] = Scope::forRequest(request())->key();
    $body['tree'][0] = ['type' => 'card-group', 'caption' => '', 'bindings' => ['cards' => 'recent']] + $body['tree'][0];
    $id = $this->postJson($url.'/save', $body)->assertOk()->json('revision.id');
    $preview = $this->getJson($url.'/preview-link?revision='.$id)->assertOk()->json('url');
    $render = fn () => $this->getJson($preview)->assertOk()->json('html');
    expect($render())->toContain('Fifth post', 'Fourth post')->not->toContain('Third post');
    expect(DB::table('sve_layout_revisions')->value('tree'))->not->toContain('Fifth post');
    EntryTranslation::query()->where('slug', 'fifth-post')->update(['published_at' => now()->addDay()]);
    app(EntryVisibility::class)->add(static function ($query, $everyone) {
        if ($everyone) {
            $query->where('slug', '<>', 'fourth-post');
        }
    }, static fn () => 'local');
    expect($render())->toContain('Third post', 'Second post')->not->toContain('Fourth post', 'Fifth post');
    $this->designer->givePermissionTo(Permission::findOrCreate('cms.entries.pages.view', Access::guard()));
    $this->designer->revokePermissionTo('cms.entries.view');
    $this->getJson($preview)->assertUnprocessable();
    $this->designer->givePermissionTo(Permission::findOrCreate('cms.entries.articles.view', Access::guard()));
    expect($render())->toContain('Third post');
    config(['sunrice-visual-editor.layout.collections.recent.limit' => 13]);
    $this->getJson($preview)->assertUnprocessable();
});

it('projects only published plain fields and visible repeater rows with bounded queries', function () {
    enableLayoutBindings();
    $this->setUpEveryField();
    $translation = $this->everything->mainTranslation();
    $data = $translation->data;
    $data['steps'][] = ['_hidden' => true, '_id' => 'hidden', 'label' => 'Hidden row'];
    $data['removed'] = 'Orphan data';
    $data['summary'] = '<script>alert(1)</script>';
    $translation->forceFill(['data' => $data, 'draft_data' => ['summary' => 'Private draft']])->save();
    config([
        'sunrice-visual-editor.layout.path' => '/things/everything',
        'sunrice-visual-editor.layout.translation' => $translation->id,
        'sunrice-visual-editor.layout.fields' => ['summary' => 'text', 'steps' => 'cards', 'body' => 'text', 'removed' => 'text'],
        'sunrice-visual-editor.layout.cards' => ['steps' => ['title' => 'label']],
    ]);
    $this->actingAs($this->designer);
    $this->getJson($this->url.'/preview-link')->assertOk();
    $this->withHeader('X-CSRF-TOKEN', session()->token());
    $body = layoutPayload();
    $body['scope'] = Scope::forRequest(request())->key();
    $body['tree'][0]['bindings'] = ['caption' => 'summary'];
    $body['tree'][] = ['type' => 'card-group', 'caption' => '', 'bindings' => ['cards' => 'steps']] + layoutPayload()['tree'][0];
    $this->postJson($this->url.'/save', ['scope' => str_repeat('a', 64)] + $body)->assertUnprocessable();
    $id = $this->postJson($this->url.'/save', $body)->assertOk()->assertJsonPath('revision.tree.0.caption', 'Private caption')->json('revision.id');
    $preview = $this->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');
    $html = $this->getJson($preview)->assertOk()->json('html');
    expect($html)->toContain('Cut', 'Sand', '&lt;script&gt;')->not->toContain('Hidden row', 'Private draft', 'Orphan data', '<script>');
    $scope = Scope::forRequest(request());
    $renderer = app(LayoutRenderer::class);
    $measure = function (int $groups) use ($renderer, $body, $scope) {
        $tree = [];
        for ($i = 0; $i < $groups; $i++) {
            $tree[] = ['id' => (string) Str::uuid()] + $body['tree'][1];
        }
        DB::flushQueryLog();
        DB::enableQueryLog();
        $values = SunriceBridge::layoutFields($scope, $this->designer);
        expect($values)->not->toHaveKeys(['body', 'removed']);
        $renderer->render($scope, $tree, $values);
        DB::disableQueryLog();

        return count(DB::getQueryLog());
    };
    $single = $measure(1);
    expect($measure(100))->toBeLessThanOrEqual($single);
    foreach (['body', 'removed', 'steps', 'summary.upper', '{{ $x }}'] as $bad) {
        $body['operation'] = (string) Str::uuid();
        $body['tree'][0]['bindings'] = ['caption' => $bad];
        $this->postJson($this->url.'/save', $body)->assertUnprocessable();
    }
    config(['sunrice-visual-editor.layout.cards.steps.title' => 'text']);
    $this->getJson($preview)->assertUnprocessable();
    config(['sunrice-visual-editor.layout.cards.steps.title' => 'label']);
    $data['steps'] = array_map(fn ($n) => ['_id' => 'row'.$n, 'label' => 'Card '.$n], range(1, 13));
    $translation->forceFill(['data' => $data])->save();
    $this->getJson($preview)->assertUnprocessable();
    unset($data['steps']);
    $translation->forceFill(['data' => $data])->save();
    $this->getJson($preview)->assertUnprocessable();
    expect(DB::table('sve_layout_revisions')->count())->toBe(1);
});

it('isolates translated published bindings and rejects foreign scopes, unsupported slots and activation', function () {
    enableLayoutBindings();
    $this->actingAs($this->designer);
    $this->getJson($this->url.'/preview-link')->assertOk();
    $this->withHeader('X-CSRF-TOKEN', session()->token());
    $body = layoutPayload();
    $body['scope'] = Scope::forRequest(request())->key();
    $body['tree'][0]['bindings'] = ['caption' => 'title'];
    $this->postJson($this->url.'/save', ['scope' => str_repeat('a', 64)] + $body)->assertUnprocessable();
    $id = $this->postJson($this->url.'/save', $body)->assertOk()->json('revision.id');
    $url = $this->getJson($this->url.'/preview-link?revision='.$id)->json('url');
    $this->getJson($url)->assertOk()->assertSee('Home');
    $body['operation'] = (string) Str::uuid();
    $body['tree'][0]['bindings'] = ['cards' => 'title'];
    $this->postJson($this->url.'/save', $body)->assertUnprocessable();
    config(['sunrice-visual-editor.layout_activation' => true]);
    $this->getJson($url)->assertUnprocessable();
    config(['sunrice-visual-editor.layout_activation' => false, 'sunrice-cms.locales' => ['en', 'id'], 'sunrice-visual-editor.layout.locale' => 'id']);
    $this->getJson($url)->assertNotFound();
    $translation = EntryTranslation::query()->where('slug', 'home')->firstOrFail()->replicate();
    $translation->forceFill(['locale' => 'id', 'title' => 'Beranda', 'slug' => 'beranda', 'draft_title' => 'Belum terbit'])->save();
    config(['sunrice-visual-editor.layout.translation' => $translation->id, 'sunrice-visual-editor.layout.path' => SunriceBridge::pagePath($translation)]);
    $this->getJson($url)->assertNotFound();
    $body = layoutPayload();
    $body['scope'] = Scope::forRequest(request())->key();
    $body['tree'][0]['bindings'] = ['caption' => 'title'];
    $this->postJson($this->url.'/save', ['scope' => str_repeat('a', 64)] + $body)->assertUnprocessable();
    $id = $this->postJson($this->url.'/save', $body)->assertOk()->json('revision.id');
    $url = $this->getJson($this->url.'/preview-link?revision='.$id)->json('url');
    $this->getJson($url)->assertOk()->assertSee('Beranda')->assertDontSee('Belum terbit');
});

it('requires a scoped pin, public file and ongoing media permission for a replacement', function () {
    enableLayoutBindings();
    $this->setUpEveryField();
    $translation = $this->everything->mainTranslation();
    $media = $translation->values()['cover'];
    Storage::fake('public');
    Storage::disk('public')->put($media->path, 'fixture', 'public');
    config([
        'sunrice-visual-editor.layout.path' => '/things/everything',
        'sunrice-visual-editor.layout.translation' => $translation->id,
        'sunrice-visual-editor.layout.fields' => ['cover' => 'image'],
    ]);
    $this->actingAs($this->designer);
    $this->getJson($this->url.'/preview-link')->assertOk();
    $this->withHeader('X-CSRF-TOKEN', session()->token());
    $body = layoutPayload();
    $body['tree'][0] = ['type' => 'image', 'field' => 'cover', 'media' => $media->id,
        'alt' => 'Original', 'bindings' => ['image' => ['field' => 'cover', 'id' => $media->id, 'alt' => 'Replacement']]] + $body['tree'][0];
    $this->postJson($this->url.'/save', $body)->assertUnprocessable();
    $body['scope'] = Scope::forRequest(request())->key();
    $this->postJson($this->url.'/save', $body)->assertForbidden();
    $this->designer->givePermissionTo(Permission::findOrCreate('sunrice.media.view', Access::guard()));
    foreach ([['id' => $media->id + 1], ['field' => 'photos'], ['url' => '/storage/untrusted.jpg'], ['alt' => str_repeat('a', 301)]] as $extra) {
        $bad = $body;
        $bad['tree'][0]['bindings']['image'] = $extra + $bad['tree'][0]['bindings']['image'];
        $this->postJson($this->url.'/save', $bad)->assertUnprocessable();
    }
    $id = $this->postJson($this->url.'/save', $body)->assertOk()->assertJsonPath('revision.tree.0.alt', 'Original')->json('revision.id');
    $url = $this->getJson($this->url.'/preview-link?revision='.$id)->json('url');
    $this->getJson($url)->assertOk()->assertSee('Replacement');
    $this->designer->revokePermissionTo('sunrice.media.view');
    $this->getJson($url)->assertUnprocessable()->assertDontSee($media->path);
    $this->designer->givePermissionTo('sunrice.media.view');
    Storage::disk('public')->delete($media->path);
    $this->getJson($url)->assertUnprocessable();
});

it('rechecks inline media rights between preview, approval and release', function () {
    $this->setUpEveryField();
    $publisher = layoutUser('publisher@example.com', Access::PUBLISH);
    configureLayoutRelease($publisher);
    $translation = $this->everything->mainTranslation();
    $media = $translation->values()['cover'];
    Storage::fake('public');
    Storage::disk('public')->put($media->path, 'fixture', 'public');
    config([
        'sunrice-visual-editor.layout.inline' => true,
        'sunrice-visual-editor.layout.path' => '/things/everything',
        'sunrice-visual-editor.layout.translation' => $translation->id,
        'sunrice-visual-editor.layout.fields' => ['cover' => 'image'],
    ]);
    $permission = Permission::findOrCreate('sunrice.media.view', Access::guard());
    $this->designer->givePermissionTo($permission);
    $this->reviewer->givePermissionTo($permission);
    $body = layoutPayload();
    $body['tree'][0] = ['type' => 'image', 'field' => 'cover', 'media' => $media->id] + $body['tree'][0];
    $id = $this->actingAs($this->designer)->postJson($this->url.'/save', $body)->assertOk()->json('revision.id');
    $this->postJson($this->url.'/review', ['revision' => $id])->assertOk();
    $url = $this->actingAs($this->reviewer)->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');
    $approval = layoutApprovalBody($id, null, $this->getJson($url)->assertOk()->json('approvalReceipt'));
    $this->reviewer->revokePermissionTo($permission);
    $this->postJson($this->url.'/approve', $approval)->assertForbidden();
    expect(DB::table('sve_layout_approvals')->count())->toBe(0);
    $this->reviewer->givePermissionTo($permission);
    $this->postJson($this->url.'/approve', $approval)->assertOk();
    $this->actingAs($publisher)->postJson($this->url.'/activate', releaseLayoutBody($id))->assertForbidden();
    $publisher->givePermissionTo($permission);
    $this->reviewer->revokePermissionTo($permission);
    $this->postJson($this->url.'/activate', releaseLayoutBody($id))->assertConflict();
    expect(DB::table('sve_layout_releases')->count())->toBe(0)
        ->and(DB::table('sve_layout_active')->value('epoch'))->toBeNull();
});

it('validates changed style tokens and identities even when sibling cascades repeat', function () {
    enableLayoutBindings();
    $this->actingAs($this->designer);
    $this->getJson($this->url.'/preview-link')->assertOk();
    $this->withHeader('X-CSRF-TOKEN', session()->token());
    $body = layoutPayload();
    $body['workspace'] = 'f5ed1700'.substr((string) Str::uuid(), 8);
    $node = ['type' => 'fragment', 'element' => 'p', 'title' => '', 'paint' => [],
        'cascade' => [[0, 767, ['padding' => ['px', 12]]]]] + $body['tree'][0];
    $body['tree'] = [$node, ['id' => (string) Str::uuid()] + $node, $node];
    $this->postJson($this->url.'/save', $body)->assertUnprocessable();
    $body['tree'][2]['id'] = (string) Str::uuid();
    $body['tree'][2]['cascade'][0][2]['padding'][1] = '12';
    $this->postJson($this->url.'/save', $body)->assertUnprocessable();
    $body['tree'][2]['cascade'][0][2]['padding'][1] = 12;
    $this->postJson($this->url.'/save', $body)->assertOk()->assertJsonPath('revision.tree.2.cascade.0.2.padding.1', 12);
});

it('requires new local release approval for a static import and restores Git after opt out', function () {
    $publisher = layoutUser('publisher@example.com', Access::PUBLISH);
    configureLayoutRelease($publisher);
    app()->instance('env', 'local');
    config(['cache.limiter' => 'file']);
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    file_put_contents($this->templates.'/collections/show.blade.php', '{{ app(\Sunrice\VisualEditor\Layout\ActiveLayout::class)->render() ?? "Git layout" }}');
    $this->actingAs($this->designer);
    session()->start();
    $this->withHeader('X-CSRF-TOKEN', session()->token());
    $html = '<section style="padding:24px"><h1>Local launch</h1><p>Reviewed text</p></section>';
    $send = fn (?string $ticket = null) => $this->call('POST', $this->url.'/import', [], [], [], array_filter(['CONTENT_TYPE' => 'text/plain', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token(), 'HTTP_X_CONFIRM_IMPORT' => $ticket]), $html);
    $saved = $send($send()->assertOk()->json('ticket'))->assertOk();
    $workspace = $saved->json('workspace');
    $id = DB::table('sve_layout_heads')->where('workspace', $workspace)->value('revision');
    $saved->assertJsonPath('revision', $id);
    $this->postJson($this->url.'/review', ['revision' => $id])->assertOk();
    $url = $this->actingAs($this->reviewer)->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');
    $receipt = $this->getJson($url)->assertOk()->assertJsonPath('releaseEligible', false)->json('approvalReceipt');
    $this->postJson($this->url.'/approve', layoutApprovalBody($id, null, $receipt))->assertOk();
    $activate = fn () => $this->actingAs($publisher)->postJson($this->url.'/activate', releaseLayoutBody($id));
    $activate()->assertConflict();
    config(['sunrice-visual-editor.layout.import_release' => true]);
    $activate()->assertConflict();
    auth(Access::guard())->forgetUser();
    $this->get('/')->assertSee('Git layout')->assertDontSee('Local launch');
    $this->actingAs($this->reviewer)->postJson($this->url.'/approve', layoutApprovalBody($id, null, $receipt))->assertConflict();
    $preview = $this->getJson($url)->assertOk()->assertJsonPath('releaseEligible', true)->assertJsonPath('publishable', false);
    $this->postJson($this->url.'/approve', layoutApprovalBody($id, null, $preview->json('approvalReceipt')))->assertOk();
    $link = $this->actingAs($publisher)->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');
    $this->getJson($link)->assertOk()->assertJsonPath('publishable', true);
    $active = $activate()->assertOk()->json();
    $this->getJson($link)->assertOk()->assertJsonPath('publishable', false);
    $activate()->assertConflict();
    auth(Access::guard())->forgetUser();
    $this->get('/')->assertOk()->assertSee($preview->json('html'), false)->assertSee($preview->json('css'), false);
    config(['sunrice-visual-editor.layout.import_release' => false]);
    $this->get('/')->assertSee('Git layout')->assertDontSee('Local launch');
    $epoch = $this->actingAs($publisher)->postJson($this->url.'/activate', releaseLayoutBody(null, $active['epoch'], true))->assertOk()->json('epoch');
    $this->postJson($this->url.'/activate', releaseLayoutBody($active['release'], $epoch, true))->assertConflict();
    config(['sunrice-visual-editor.layout.import_release' => true]);
    auth(Access::guard())->forgetUser();
    $this->get('/')->assertSee('Git layout')->assertDontSee('Local launch');
});

it('keeps mixed trees and legacy copies private even during a local release rehearsal', function () {
    app()->instance('env', 'local');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true, 'sunrice-visual-editor.layout.import_release' => true]);
    $workspace = 'f5ed1700'.substr((string) Str::uuid(), 8);
    $leaf = ['id' => 'f5ed1700'.substr((string) Str::uuid(), 8), 'type' => 'fragment', 'element' => 'p', 'children' => []];
    $wrap = fn (array $child) => [['id' => $workspace, 'type' => 'fragment', 'element' => 'section', 'children' => [$child]]];
    $tree = $wrap($leaf);
    expect(ImportRelease::permits($workspace, $tree))->toBeTrue()
        ->and(ImportRelease::permits('main', $tree))->toBeFalse()
        ->and(ImportRelease::permits($workspace, []))->toBeFalse();
    foreach ([['bindings' => ['caption' => 'title']], ['version' => 1], ['type' => 'image', 'element' => 'img'], ['type' => 'cta', 'element' => 'a'], ['id' => (string) Str::uuid()]] as $mixed) {
        expect(ImportRelease::permits($workspace, $wrap($mixed + $leaf)))->toBeFalse();
    }
    $native = layoutPayload()['tree'][0];
    $native['children'] = [$leaf];
    expect(ImportRelease::permits('main', [$native]))->toBeFalse();
    foreach (['staging', 'production'] as $env) {
        app()->instance('env', $env);
        expect(ImportRelease::permits($workspace, $tree))->toBeFalse();
    }
});

it('matches exact local image paths to authorized fields before issuing a conversion ticket', function () {
    enableLayoutBindings();
    $this->setUpEveryField();
    $translation = $this->everything->mainTranslation();
    $media = $translation->values()['cover'];
    Storage::fake('public');
    Storage::disk('public')->put($media->path, 'fixture', 'public');
    config([
        'sunrice-visual-editor.layout.path' => '/things/everything',
        'sunrice-visual-editor.layout.translation' => $translation->id,
        'sunrice-visual-editor.layout.fields' => ['cover' => 'image'],
    ]);
    $this->actingAs($this->designer);
    $this->getJson($this->url.'/preview-link')->assertOk();
    $html = '<aside><img src="a/hero.webp" alt="First"><img src="b/hero.webp"><img src="a/hero.webp"></aside><footer><nav><p>Contact</p></nav></footer>';
    $send = fn (string $body, ?string $ticket = null) => $this->call('POST', $this->url.'/import', [], [], [], array_filter(['CONTENT_TYPE' => 'text/plain', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token(), 'HTTP_X_CONFIRM_IMPORT' => $ticket]), $body);
    $send($html)->assertUnprocessable();
    $this->designer->givePermissionTo(Permission::findOrCreate('sunrice.media.view', Access::guard()));
    $send($html)->assertOk()->assertExactJson(['paths' => ['a/hero.webp', 'b/hero.webp']]);
    $bundle = fn (array $images) => json_encode(['html' => $html, 'files' => [], 'images' => $images], JSON_THROW_ON_ERROR);
    $map = ['a/hero.webp' => 'cover', 'b/hero.webp' => 'cover'];
    $send($bundle(['a/hero.webp' => 'unknown'] + $map))->assertUnprocessable();
    $send($bundle(['unused.jpg' => 'cover'] + $map))->assertUnprocessable();
    foreach (['../hero.jpg', 'https://example.org/a.png', '//host/a.png', 'a.svg', 'a.png?x'] as $bad) {
        $send('<img src="'.$bad.'">')->assertUnprocessable();
    }
    $review = $send($bundle($map))->assertOk()->assertJsonPath('tree.0.children.0.media', $media->id)->assertJsonPath('tree.0.children.0.alt', 'First');
    $this->assertDatabaseCount('sve_layout_revisions', 0);
    $ticket = $review->json('ticket');
    $send($html, $ticket)->assertUnprocessable();
    $send($bundle(array_reverse($map)), $ticket)->assertConflict();
    $send($bundle($map), $ticket)->assertOk();
    expect(DB::table('sve_layout_revisions')->value('tree'))->not->toContain('hero.webp');
});

it('keeps site kit drafts tied to the authorized page across import, save and signed preview', function () {
    enableLayoutBindings();
    $this->setUpEveryField();
    $translation = $this->everything->mainTranslation();
    config(['sunrice-visual-editor.layout.kit_pages' => [
        'home.html' => ['path' => '/', 'translation' => config('sunrice-visual-editor.layout.translation')],
        'thing.html' => ['path' => '/things/everything', 'translation' => $translation->id],
    ]]);
    $this->actingAs($this->designer);
    $pages = $this->getJson($this->url.'/kit-pages')->assertOk()->json();
    $kit = '?kit='.$pages['thing.html']['key'];
    $body = '<section style="color:#ffffff"><h1>Kit page</h1></section>';
    $send = fn (string $query, ?string $ticket = null) => $this->call('POST', $this->url.'/import'.$query, [], [], [], array_filter(['CONTENT_TYPE' => 'text/plain', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token(), 'HTTP_X_CONFIRM_IMPORT' => $ticket]), $body);
    $proof = $send($kit)->assertOk()->json();
    $send('?kit='.$pages['home.html']['key'], $proof['ticket'])->assertConflict();
    $workspace = $send($kit, $proof['ticket'])->assertOk()->json('workspace');
    $this->get($this->url.$kit.'&copy='.$workspace)->assertOk();
    $this->get($this->url.'?kit='.$pages['home.html']['key'].'&copy='.$workspace)->assertNotFound();
    $revision = DB::table('sve_layout_revisions')->where('workspace', $workspace)->first();
    $payload = layoutPayload(base: $revision->id);
    $payload['workspace'] = $workspace;
    $this->withHeader('X-CSRF-TOKEN', session()->token());
    $this->postJson($this->url.'/save'.$kit, $payload)->assertUnprocessable();
    $payload['scope'] = $pages['thing.html']['key'];
    $id = $this->postJson($this->url.'/save'.$kit, $payload)->assertOk()->json('revision.id');
    $link = $this->getJson($this->url.'/preview-link'.$kit.'&revision='.$id)->assertOk()->json('url');
    $this->getJson($link)->assertOk()->assertJsonPath('releaseEligible', false);
    foreach (['title', 'activate', 'review', 'approve'] as $action) {
        $this->postJson($this->url.'/'.$action.$kit)->assertNotFound();
    }
    $this->actingAs($this->other)->getJson($link)->assertNotFound();
    $this->actingAs($this->reviewer)->getJson($this->url.'/kit-pages')->assertNotFound();
    $this->actingAs($this->designer);
    config(['sunrice-visual-editor.layout.kit_pages.thing' => []]);
    $this->getJson($this->url.'/kit-pages')->assertUnprocessable();
    config(['sunrice-visual-editor.layout_activation' => true]);
    $this->getJson($link)->assertNotFound();
});

it('blocks activation with unknown or nonpersistent rate limiter stores', function () {
    configureLayoutRelease(layoutUser('publisher@example.com', Access::PUBLISH));
    $scope = Scope::forRequest(Request::create('http://localhost/'));
    config(['cache.limiter' => 'pilot']);
    foreach (['null', 'failover', 'unknown', null] as $driver) {
        config(['cache.stores.pilot' => ['driver' => $driver]]);
        expect(Releases::available($scope))->toBeFalse();
    }
    config(['cache.stores.pilot' => ['driver' => 'redis']]);
    expect(Releases::available($scope))->toBeTrue();
});

it('offers the CMS picker only to a local import designer with media access', function () {
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    app()->instance('env', 'local');
    $this->actingAs($this->designer);
    $check = fn (?string $picker) => $this->get($this->url)->assertOk()->assertInertia(fn ($page) => $page->where('inline.mediaPicker', $picker));
    $check(null);
    $this->designer->givePermissionTo(Permission::findOrCreate('sunrice.media.view', Access::guard()));
    $check('/admin/media/picker');
    config(['sunrice-visual-editor.layout.import' => false]);
    $check(null);
});

it('isolates private canvas drafts and refuses stale, malformed or unauthorized saves', function () {
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    app()->instance('env', 'local');
    $this->actingAs($this->designer);
    $this->get($this->url)->assertOk();
    $url = $this->url.'/canvas-draft?copy=main&owner='.CanvasDraft::owner(Scope::forRequest(request()), $this->designer, 'main');
    $send = fn (array $body) => $this->call('POST', $url, [], [], [], ['CONTENT_TYPE' => 'application/octet-stream', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token()], json_encode($body));
    $read = ['action' => 'load', 'source' => str_repeat('a', 64)];
    $photo = ['path' => 'hero.webp', 'alt' => 'Original'];
    $draft = ['version' => 4, 'changes' => (object) ['0' => '  Private heading  '], 'text' => (object) ['0' => ['devices' => ['Phone' => ['size' => 28]]]], 'images' => (object) ['0' => $photo + ['devices' => ['Phone' => ['path' => 'phone.jpg', 'alt' => 'Detail']]]]];
    $save = ['action' => 'save', 'base' => null, 'draft' => $draft] + $read;
    $send($read)->assertNotFound();
    $id = $send($save)->assertOk()->json('revision');
    $send($save)->assertOk()->assertJsonPath('revision', $id);
    $send($read)->assertOk()->assertJsonPath('draft.changes.0', '  Private heading  ')->assertJsonPath('draft.images.0.devices.Phone.path', 'phone.jpg');
    expect(DB::table('sve_canvas_drafts')->value('payload'))->not->toContain('Private heading');
    $save['draft']['changes'] = (object) ['0' => 'New'];
    $send($save)->assertConflict();
    $save['base'] = $id;
    $send($save)->assertOk();
    $save['draft']['changes'] = (object) [];
    $send($save)->assertConflict();
    $send(['draft' => ['changes' => (object) ['0' => str_repeat('x', 270000)]] + $draft] + $save)->assertStatus(413);
    foreach ([['path' => '../x.png'], ['path' => 'https://example.invalid/p.jpg'], ['devices' => ['Watch' => $photo]], ['devices' => ['Phone' => ['path' => 'a.svg', 'alt' => '']]]] as $bad) {
        $send(['draft' => ['images' => (object) ['0' => $bad + $photo]] + $draft] + $save)->assertUnprocessable();
    }
    $send(['draft' => ['images' => (object) ['0' => ['path' => '@cms/1/'.str_repeat('a', 64)] + $photo]] + $draft] + $save)->assertForbidden();
    $this->actingAs($this->other);
    $send($read)->assertForbidden();
    $this->actingAs($this->designer);
    config(['sunrice-visual-editor.read_only' => true]);
    $send($save)->assertForbidden();
    expect(DB::table('sve_layout_revisions')->count())->toBe(0);
});

it('rechecks device-specific canvas media permission and file identity on every save and load', function () {
    $this->setUpEveryField();
    $media = $this->everything->mainTranslation()->values()['cover'];
    Storage::fake('public');
    Storage::disk('public')->put($media->path, 'fixture', 'public');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    app()->instance('env', 'local');
    $this->actingAs($this->designer);
    $this->get($this->url)->assertOk();
    $url = $this->url.'/canvas-draft?copy=main&owner='.CanvasDraft::owner(Scope::forRequest(request()), $this->designer, 'main');
    $send = fn (array $body) => $this->call('POST', $url, [], [], [], ['CONTENT_TYPE' => 'application/octet-stream', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token()], json_encode($body));
    $read = ['action' => 'load', 'source' => str_repeat('a', 64)];
    $phone = ['path' => '@cms/'.$media->id.'/'.hash('sha256', 'fixture'), 'alt' => 'Portrait'];
    $image = ['path' => 'hero.webp', 'alt' => 'Shared', 'devices' => ['Phone' => $phone]];
    $save = ['action' => 'save', 'base' => null, 'draft' => ['version' => 4, 'changes' => (object) [], 'text' => (object) [], 'images' => (object) [$image]]] + $read;
    $send($save)->assertForbidden();
    $this->designer->givePermissionTo(Permission::findOrCreate('sunrice.media.view', Access::guard()));
    $save['base'] = $send($save)->assertOk()->json('revision');
    $send($read)->assertOk()->assertJsonPath('draft.images.0.devices.Phone.alt', 'Portrait');
    $this->designer->revokePermissionTo('sunrice.media.view');
    $send($read)->assertForbidden();
    $this->designer->givePermissionTo('sunrice.media.view');
    Storage::disk('public')->put($media->path, 'different', 'public');
    $send($read)->assertUnprocessable();
    $send($save)->assertUnprocessable();
});

it('keeps project sources encrypted, scoped and separate from incremental saves', function () {
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    app()->instance('env', 'local');
    $this->actingAs($this->designer);
    $this->get($this->url)->assertOk();
    $url = $this->url.'/canvas-draft?copy=main&owner='.CanvasDraft::owner(Scope::forRequest(request()), $this->designer, 'main');
    $send = fn (array $body) => $this->call('POST', $url, [], [], [], ['CONTENT_TYPE' => 'application/octet-stream', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token()], json_encode($body));
    $read = ['action' => 'load', 'source' => str_repeat('a', 64)];
    $photo = ['path' => 'hero.webp', 'alt' => 'Original'];
    $draft = ['version' => 4, 'changes' => (object) ['0' => '  Private heading  '], 'text' => (object) ['0' => ['devices' => ['Phone' => ['size' => 28]]]], 'images' => (object) ['0' => $photo + ['devices' => ['Phone' => ['path' => 'phone.jpg', 'alt' => 'Detail']]]]];
    $save = ['action' => 'save', 'base' => null, 'draft' => $draft] + $read;
    $send($read)->assertNotFound();
    $id = $send($save)->assertOk()->json('revision');
    $url .= '&project=1';
    $project = fn (array $body) => $this->call('POST', $url, [], [], [], ['CONTENT_TYPE' => 'application/octet-stream', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token()], json_encode($body, JSON_UNESCAPED_SLASHES));
    $open = ['action' => 'open'];
    $index = ['index.html', base64_encode('<h1>Private project files</h1>')];
    $store = ['action' => 'store', 'source' => $read['source'], 'base' => $id, 'files' => [$index, ['assets/test.css', base64_encode('h1{color:red}')]]];
    $project($open)->assertNotFound();
    $project(['base' => null] + $store)->assertConflict();
    foreach ([['../index.html', 'YQ=='], ['x.js', 'YQ=='], ['.env', 'YQ=='], ['a.css', '?'], $index, ['x.webp', base64_encode(str_repeat('x', 2000001))]] as $invalid) {
        $project(['files' => [$index, $invalid]] + $store)->assertUnprocessable();
    }
    $send($store)->assertUnprocessable();
    $rev = $project($store)->assertOk()->json('revision');
    $project($store)->assertOk()->assertJsonPath('revision', $rev);
    $project(['files' => [$index]] + $store)->assertConflict();
    $project($open)->assertOk()->assertJsonPath('files', $store['files'])->assertHeader('Cache-Control', 'max-age=0, no-store, private');
    expect(DB::table('sve_canvas_projects')->value('payload'))->not->toContain($index[1]);
    $this->actingAs($this->other);
    $project($open)->assertForbidden();
    $this->actingAs($this->designer);
    $project(['action' => 'remove', 'revision' => $id])->assertConflict();
    $project(['action' => 'remove', 'revision' => $rev])->assertOk();
    $project($open)->assertNotFound();
    $send($read)->assertOk()->assertJsonPath('revision', $id);
});

it('isolates project copies, metadata and bounded private revision history', function () {
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    app()->instance('env', 'local');
    $this->actingAs($this->designer);
    $this->get($this->url)->assertOk();
    $url = $this->url.'/canvas-draft?copy=main&owner='.CanvasDraft::owner(Scope::forRequest(request()), $this->designer, 'main');
    $send = fn (array $body) => $this->call('POST', $url, [], [], [], ['CONTENT_TYPE' => 'application/octet-stream', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token()], json_encode($body));
    $read = ['action' => 'load', 'source' => str_repeat('a', 64)];
    $photo = ['path' => 'hero.webp', 'alt' => 'Original'];
    $draft = ['version' => 4, 'changes' => (object) ['0' => '  Private heading  '], 'text' => (object) ['0' => ['devices' => ['Phone' => ['size' => 28]]]], 'images' => (object) ['0' => $photo + ['devices' => ['Phone' => ['path' => 'phone.jpg', 'alt' => 'Detail']]]]];
    $save = ['action' => 'save', 'base' => null, 'draft' => $draft] + $read;
    $send($read)->assertNotFound();
    $id = $send($save)->assertOk()->json('revision');
    $url .= '&project=1';
    $project = fn (array $body) => $this->call('POST', $url, [], [], [], ['CONTENT_TYPE' => 'application/octet-stream', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token()], json_encode($body, JSON_UNESCAPED_SLASHES));
    $open = ['action' => 'open'];
    $index = ['index.html', base64_encode('<h1>Private project files</h1>')];
    $store = ['action' => 'store', 'source' => $read['source'], 'base' => $id, 'files' => [$index, ['assets/test.css', base64_encode('h1{color:red}')]]];
    $project($open)->assertNotFound();
    $project(['base' => null] + $store)->assertConflict();
    foreach ([['../index.html', 'YQ=='], ['x.js', 'YQ=='], ['.env', 'YQ=='], ['a.css', '?'], $index, ['x.webp', base64_encode(str_repeat('x', 2000001))]] as $invalid) {
        $project(['files' => [$index, $invalid]] + $store)->assertUnprocessable();
    }
    $send($store)->assertUnprocessable();
    $rev = $project($store)->assertOk()->json('revision');
    $list = ['action' => 'list'];
    $project($list)->assertJsonCount(1, 'projects')->assertJsonMissingPath('projects.0.files');
    $rename = ['action' => 'rename', 'name' => 'Website', 'revision' => $rev];
    $project($rename)->assertOk();
    $project($rename)->assertConflict();
    $rev = $project($list)->assertJsonPath('projects.0.name', 'Website')->json('projects.0.revision');
    $copy = ['action' => 'duplicate', 'target' => 1, 'revision' => $rev, 'name' => 'Second'];
    $project(['target' => 8] + $copy)->assertUnprocessable();
    $project($copy)->assertOk();
    $project($copy)->assertConflict();
    $project($list)->assertJsonCount(2, 'projects')->assertJsonPath('projects.1.name', 'Second');
    $history = ['action' => 'history'] + $read;
    $save['base'] = $id;
    for ($i = 1; $i <= 12; $i++) {
        $save['draft']['changes'] = (object) ['0' => 'Edit '.$i];
        $save['base'] = $send($save)->assertOk()->json('revision');
    }
    $recent = $send($history)->assertJsonCount(10, 'versions')->json('versions.0.revision');
    $restore = ['action' => 'previous', 'revision' => $recent] + $read;
    $send($restore)->assertOk()->assertJsonPath('draft.changes.0', 'Edit 11');
    $send(['revision' => $id] + $restore)->assertNotFound();
    $send($read)->assertJsonPath('draft.changes.0', 'Edit 12');
    $second = fn (array $data) => $this->call('POST', str_replace('&project=1', '&space=1', $url), [], [], [], ['CONTENT_TYPE' => 'application/octet-stream', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token()], json_encode($data));
    $second($read)->assertOk()->assertJsonPath('draft.changes.0', '  Private heading  ');
    $second($restore)->assertNotFound();
    $this->actingAs($this->other);
    $project($list)->assertForbidden();
    $project($copy)->assertForbidden();
    $send($restore)->assertForbidden();
});

it('stores large encrypted canvas snapshots compactly and reads existing data', function () {
    $json = json_encode(['copy' => str_repeat('Private page content. ', 2000)], JSON_THROW_ON_ERROR);
    $legacy = Crypt::encryptString($json);
    $encoded = CanvasPayload::seal($json);
    expect(CanvasPayload::read($legacy))->toBe($json)
        ->and(CanvasPayload::read($encoded))->toBe($json)
        ->and($encoded)->not->toContain('Private page content');
    if (function_exists('gzdeflate') && function_exists('gzinflate')) {
        expect(strlen($encoded))->toBeLessThan(strlen($legacy) / 2);
    }
    expect(fn () => CanvasPayload::read($encoded, 500))->toThrow(RuntimeException::class);
    expect(fn () => CanvasPayload::read(substr($encoded, 8)))->toThrow(DecryptException::class);
});

it('requires page opt-in and pins responsive public image fields and internal links', function () {
    app()->instance('env', 'local');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true, 'sunrice-visual-editor.layout.import_release' => true]);
    $workspace = 'f5ed1700'.substr((string) Str::uuid(), 8);
    $parser = new FragmentImport;
    $images = ['cover' => ['id' => 2, 'alt' => 'Cover'], 'detail' => ['id' => 3, 'alt' => 'Detail']];
    $input = $parser->convert('<header><a href="/about">About</a></header><main><img src="cover" data-phone="detail"/></main>', $images)['tree'];
    $registry = new SectionRegistry;
    $validate = fn ($nodes) => $registry->validate($nodes, ['cover' => 'image', 'detail' => 'image']);
    $tree = $validate($input);
    array_walk_recursive($tree, function (&$value, $key) {
        if ($key === 'id' && is_string($value)) {
            $value = 'f5ed1700'.substr($value, 8);
        }
    });
    expect($tree[1]['children'][0]['sources']['phone'])->toBe(['field' => 'detail', 'id' => 3])
        ->and(ImportRelease::permits($workspace, $tree))->toBeFalse();
    config(['sunrice-visual-editor.layout.page_release' => true]);
    expect(ImportRelease::permits($workspace, $tree))->toBeTrue()
        ->and(ImportRelease::permits('main', $tree))->toBeFalse();
    foreach (['phone' => ['field' => 'missing', 'id' => 3], 'watch' => ['field' => 'detail', 'id' => 3], 'tablet' => ['field' => 'detail', 'id' => 0]] as $device => $source) {
        $bad = $input;
        $bad[1]['children'][0]['sources'] = [$device => $source];
        expect(fn () => $validate($bad))->toThrow(ValidationException::class);
    }
    $rules = [];
    $main = $tree[1];
    Responsive::decorate($main, $rules);
    expect(Responsive::css($rules))->toContain('picture.sv-responsive-picture{display:contents}');
    $input[0]['children'][0]['href'] = '//example.com';
    expect(fn () => $validate($input))->toThrow(ValidationException::class);
    app()->instance('env', 'production');
    expect(ImportRelease::permits($workspace, $tree))->toBeFalse();
});

it('restricts imported covers to known layouts with a leading published image', function () {
    app()->instance('env', 'local');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    $tree = (new FragmentImport)->convert('<section data-cover="bottom"><img src="cover"/><h1>Coast</h1></section>', ['cover' => ['id' => 1, 'alt' => 'Coast']])['tree'];
    $validate = fn ($nodes) => (new SectionRegistry)->validate($nodes, ['cover' => 'image']);
    $node = $validate($tree)[0];
    expect($node['cover'])->toBe('bottom');
    $rules = [];
    Responsive::decorate($node, $rules);
    expect(Responsive::css($rules))->toContain('.sv-cover-bottom');
    foreach (['free', null, true, ['bottom']] as $bad) {
        expect(fn () => $validate([['cover' => $bad] + $tree[0]]))->toThrow(ValidationException::class);
    }
    $tree[0]['children'] = array_reverse($tree[0]['children']);
    expect(fn () => $validate($tree))->toThrow(ValidationException::class);
});

it('keeps contact and web links from an import, and opens other sites safely', function () {
    app()->instance('env', 'local');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true, 'sunrice-visual-editor.layout.import_release' => true, 'sunrice-visual-editor.layout.page_release' => true]);
    $links = ['mailto:halo@sigana.example?subject=Halo%20Sigana', 'tel:+628001000420', 'https://wa.me/628001000420?text=Halo', 'https://example.com/a?b=1&amp;c=2'];
    $html = '<div><header data-masthead="glass"><a href="/">Sigana</a><nav>'.implode('', array_map(fn ($link) => '<a href="'.$link.'">Go</a>', $links)).'<a href="">Later</a></nav></header>'
        .'<main><h1>Hi</h1></main></div>';
    $parser = new FragmentImport;
    $tree = (new SectionRegistry)->validate($parser->convert($html, [])['tree'], []);
    $prefix = function (array $nodes) use (&$prefix): array {
        return array_map(fn ($node) => ['id' => 'f5ed1700'.substr($node['id'], 8), 'children' => $prefix($node['children'])] + $node, $nodes);
    };
    $tree = $prefix($tree);
    expect(array_column($tree[0]['children'][0]['children'][1]['children'], 'href'))->toBe([...array_map(html_entity_decode(...), $links), ''])
        ->and(ImportRelease::permits('f5ed1700'.substr((string) Str::uuid(), 8), $tree))->toBeTrue();
    $rules = [];
    $page = '';
    foreach ($tree as $node) {
        Responsive::decorate($node, $rules);
        $page .= view('sunrice-visual-editor::layout.fragment', ['node' => $node, 'backdrop' => false])->render();
    }
    // Once in the page and once in the phone menu.
    expect(substr_count($page, ' href="mailto:halo@sigana.example?subject=Halo%20Sigana">Go</a>'))->toBe(2)
        ->and(substr_count($page, ' href="tel:+628001000420">Go</a>'))->toBe(2)
        ->and(substr_count($page, ' href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">Go</a>'))->toBe(2)
        ->and(substr_count($page, 'target="_blank"'))->toBe(4)
        // A link that waits for its address is text on the page and stays out of the menu.
        ->and(substr_count($page, '>Later</a>'))->toBe(1)
        ->and($page)->not->toContain('href=""');
    foreach (['javascript:alert(1)', 'java&#9;script:alert(1)', 'data:text/html,x', 'http://example.com', 'https://user@example.com', 'mailto:a@b.example?cc=c@d.example', '//example.com'] as $bad) {
        expect(fn () => $parser->convert('<a href="'.$bad.'">Go</a>', []))->toThrow(ValidationException::class, 'a link with an address that can’t be used');
    }
});

it('saves the links designers type on the canvas and refuses the rest in plain words', function () {
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true]);
    $this->actingAs($this->designer);
    $payload = layoutPayload();
    $node = ['type' => 'cta', 'version' => 1, 'href' => '/visit', 'label' => 'Visit'] + $payload['tree'][0];
    $parent = null;
    foreach (['mailto:halo@sigana.example', 'tel:+628001000420', 'https://wa.me/628001000420'] as $href) {
        $payload = layoutPayload('Links', $parent);
        $payload['tree'] = [['href' => $href] + $node];
        $parent = $this->postJson($this->url.'/save', $payload)->assertOk()->json('revision.id');
    }
    foreach (['', '#sv-target-1', 'javascript:alert(1)', "java\nscript:alert(1)", 'http://example.com'] as $href) {
        $payload = layoutPayload('Links', $parent);
        $payload['tree'] = [['href' => $href] + $node];
        $answer = $this->postJson($this->url.'/save', $payload)->assertUnprocessable();
        expect($answer->json('errors.tree.0'))->toContain('This link can’t be used', 'email address');
    }
});

it('opens a draft whose stored link is no longer allowed, and takes the corrected one', function () {
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true]);
    $this->actingAs($this->designer);
    $payload = layoutPayload();
    $payload['tree'] = [['type' => 'cta', 'version' => 1, 'href' => 'https://example.com/', 'label' => 'Visit'] + $payload['tree'][0]];
    $id = $this->postJson($this->url.'/save', $payload)->assertOk()->json('revision.id');
    $tree = str_replace('example.com', 'example.com:65536', str_replace('\\/', '/', DB::table('sve_layout_revisions')->value('tree')));
    DB::table('sve_layout_revisions')->update(['tree' => $tree, 'digest' => hash('sha256', $tree)]);
    $this->get($this->url)->assertOk()->assertInertia(fn ($page) => $page->where('head.tree.0.href', 'https://example.com:65536/'));
    $payload['base'] = $id;
    $payload['operation'] = (string) Str::uuid();
    $payload['tree'][0]['href'] = 'https://example.com:65536/';
    expect($this->postJson($this->url.'/save', $payload)->assertUnprocessable()->json('errors.tree.0'))->toContain('This link can’t be used');
    $payload['tree'][0]['href'] = 'https://example.com:8443/';
    $this->postJson($this->url.'/save', $payload)->assertOk();
});

it('only releases links to visible unique imported anchors', function () {
    app()->instance('env', 'local');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true, 'sunrice-visual-editor.layout.import_release' => true, 'sunrice-visual-editor.layout.page_release' => true]);
    $parser = new FragmentImport;
    $input = $parser->convert('<header><a href="#sv-target-1">Home</a></header><main data-anchor="sv-target-1"><p>Email sales@sunrice.example</p></main>', [])['tree'];
    $tree = (new SectionRegistry)->validate($input, []);
    array_walk_recursive($tree, function (&$value, $key) {
        if ($key === 'id' && is_string($value)) {
            $value = 'f5ed1700'.substr($value, 8);
        }
    });
    $workspace = 'f5ed1700'.substr((string) Str::uuid(), 8);
    expect(ImportRelease::permits($workspace, $tree))->toBeTrue()
        ->and(ImportRelease::permits($workspace, [$tree[0]]))->toBeFalse();
    $tree[1]['hidden'] = true;
    expect(ImportRelease::permits($workspace, $tree))->toBeFalse();
    $tree[1]['hidden'] = false;
    $tree[0]['anchor'] = 'sv-target-1';
    expect(ImportRelease::permits($workspace, $tree))->toBeFalse();
    $input[1]['anchor'] = 'other';
    expect(fn () => (new SectionRegistry)->validate($input, []))->toThrow(ValidationException::class);
    expect(fn () => $parser->convert('<p>Email sales@sunrice.example @include</p>', []))->toThrow(ValidationException::class);
});

it('bounds imported mastheads and derives mobile links only from visible content', function () {
    app()->instance('env', 'local');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    $tree = (new FragmentImport)->convert('<div><header data-masthead="inset"><a href="/home">Brand</a><nav><a href="/news">News</a><a href="/home">Home</a></nav></header></div>', [])['tree'];
    $validate = fn ($nodes) => (new SectionRegistry)->validate($nodes, []);
    $node = $validate($tree)[0];
    $rules = [];
    Responsive::decorate($node, $rules);
    expect($node['children'][0]['menu'])->toBe([['href' => '/news', 'label' => 'News'], ['href' => '/home', 'label' => 'Home']])
        ->and(Responsive::css($rules))->toContain('.sv-menu');
    $tree[0]['children'][0]['children'][1]['hidden'] = true;
    $node = $validate($tree)[0];
    Responsive::decorate($node, $rules);
    expect($node['children'][0]['menu'])->toBe([]);
    expect(fn () => $validate($tree[0]['children']))->toThrow(ValidationException::class);
    $tree[0]['children'][0]['masthead'] = 'unknown';
    expect(fn () => $validate($tree))->toThrow(ValidationException::class);
    $style = FragmentStyle::class;
    expect($style::parse('min-height', 'clamp(600px,58.3vw,860px)'))->toBe(['fluid', 600, 58.3, 860])
        ->and($style::parse('min-height', 'clamp(600px,91vw,860px)'))->toBeNull()
        ->and($style::parse('font-size', 'clamp(10px,58vw,100px)'))->toBeNull();
});

it('only applies known collection layouts to compatible imported containers', function () {
    app()->instance('env', 'local');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    $parser = new FragmentImport;
    $validate = fn ($nodes) => (new SectionRegistry)->validate($nodes, []);
    $tree = $parser->convert('<div data-flow="steps"><div><p>One</p></div><div><p>Two</p></div></div><footer data-flow="directory"><p>Contact</p></footer>', [])['tree'];
    $valid = $validate($tree);
    $rules = [];
    foreach ($valid as &$node) {
        Responsive::decorate($node, $rules);
    }
    unset($node);
    expect($valid[0]['rail'])->toBeTrue()
        ->and($valid[1]['rail'])->toBeFalse()
        ->and(substr_count(Responsive::css($rules), '.sv-flow-logos >'))->toBe(1);
    $html = view('sunrice-visual-editor::layout.fragment', ['node' => $valid[0]])->render();
    expect($html)->toContain('tabindex=0', 'sv-flow-steps', 'One', 'Two')
        ->and(substr_count($html, 'tabindex'))->toBe(1);
    foreach (['banner', 'directory', 'custom', true, null, ['steps']] as $bad) {
        $tree[0]['flow'] = $bad;
        expect(fn () => $validate($tree))->toThrow(ValidationException::class);
    }
    expect(fn () => $parser->convert('<p data-flow="steps">Invalid</p>', []))->toThrow(ValidationException::class);
    $plain = $validate($parser->convert('<section><p>Plain</p></section>', [])['tree'])[0];
    $rules = [];
    Responsive::decorate($plain, $rules);
    expect(Responsive::css($rules))->not->toContain('sv-flow-');
});

it('keeps only typed decorative paths and site controlled font faces through transfer', function () {
    app()->instance('env', 'local');
    $hash = str_repeat('a', 64);
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true,
        'sunrice-visual-editor.layout.fonts' => [
            ['family' => 'studio', 'weight' => '200 900', 'sha256' => $hash],
            ['family' => 'other', 'weight' => '400', 'sha256' => '../unapproved'],
        ]]);
    $parser = new FragmentImport;
    $validate = fn ($nodes) => (new SectionRegistry)->validate($nodes, []);
    $shape = ['0 0 32 34', 28, 30, ['M16 2l12 5v10z', 'currentColor', '#fff', 26]];
    $html = '<div data-fonts="studio,display"><a href="/" data-emblem="'.htmlspecialchars(json_encode($shape, JSON_THROW_ON_ERROR)).'">Studio</a></div>';
    $tree = $parser->convert($html, [])['tree'];
    $node = $validate($tree)[0];
    $rules = [];
    Responsive::decorate($node, $rules);
    $rendered = view('sunrice-visual-editor::layout.fragment', ['node' => $node])->render();
    expect($rendered)->toContain('sv-body-studio', 'sv-title-display', '<svg', 'stroke-width="2.6"', 'Studio')
        ->and(Responsive::css($rules))->toContain('/sve-fonts/'.$hash.'.woff2', 'font-display:swap')->not->toContain('unapproved');
    $renderer = app(LayoutRenderer::class);
    $reviewed = $renderer->dependencies($validate($tree), []);
    config(['sunrice-visual-editor.layout.fonts' => []]);
    expect($renderer->dependencies($validate($tree), []))->not->toBe($reviewed);
    foreach (['url(other)', 'red;display:none', '#00000000'] as $color) {
        $bad = $tree;
        $bad[0]['children'][0]['emblem'] = str_replace('currentColor', $color, $bad[0]['children'][0]['emblem']);
        expect(fn () => $validate($bad))->toThrow(ValidationException::class);
        expect(fn () => $parser->convert(str_replace('currentColor', $color, $html), []))->toThrow(ValidationException::class);
    }
    foreach (['studio,display,more', '../bad', ['bad'], null] as $font) {
        $bad = $tree;
        $bad[0]['fonts'] = $font;
        expect(fn () => $validate($bad))->toThrow(ValidationException::class);
    }
    $tree[0]['children'][0]['emblem'] = str_repeat('x', 4097);
    expect(fn () => $validate($tree))->toThrow(ValidationException::class);
});

it('provisions only explicitly pinned WOFF2 bytes without overwriting public assets', function () {
    $this->actingAs($this->designer);
    $this->postJson($this->url.'/save', layoutPayload())->assertOk();
    $send = fn (string $bytes) => $this->call('POST', $this->url.'/import-font', [], [], [], ['CONTENT_TYPE' => 'application/octet-stream', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token()], $bytes);
    $bytes = 'wOF2'.pack('NN', 0, 48).str_repeat("\0", 36);
    $hash = hash('sha256', $bytes);
    $face = ['family' => 'studio', 'weight' => '400', 'sha256' => $hash];
    $public = public_path();
    $root = sys_get_temp_dir().'/sve-'.Str::uuid();
    mkdir($root.'/sve-fonts', 0700, true);
    $file = $root.'/sve-fonts/'.$hash.'.woff2';
    app()->usePublicPath($root);
    try {
        config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true, 'sunrice-visual-editor.layout.fonts' => [$face]]);
        app()->instance('env', 'local');
        $send($bytes)->assertForbidden();
        config(['sunrice-visual-editor.layout.fonts' => [$face + ['auto' => true]]]);
        expect(BrandAssets::css())->toBe('');
        $this->actingAs($this->reviewer);
        $send($bytes)->assertForbidden();
        $this->actingAs($this->designer);
        $send($bytes.'!')->assertStatus(422);
        $send(str_repeat('z', 524289))->assertStatus(413);
        $send($bytes)->assertOk();
        $send($bytes)->assertOk();
        expect(file_get_contents($file))->toBe($bytes)->and(BrandAssets::css())->toContain($hash);
        file_put_contents($file, 'other');
        $send($bytes)->assertStatus(503);
        expect(file_get_contents($file))->toBe('other');
        unlink($file);
        symlink(__FILE__, $file);
        $send($bytes)->assertStatus(503);
    } finally {
        app()->usePublicPath($public);
        @unlink($file);
        rmdir($root.'/sve-fonts');
        rmdir($root);
    }
});

it('validates bounded gradient paints and group transforms before rendering', function () {
    $logo = fn (string $paint, string $transform = 'translate(1 2)rotate(20)') => BrandAssets::emblem(json_encode(['0 0 32 32', 32, 32, ['M0 0L2 4Z', $paint, 'none', 10, $transform, 'evenodd']]));
    $linear = 'linear|0%|0%|100%|0%|0%:#abc|100%:#ffffff';
    expect($logo($linear)[3][0][6][0])->toBe('linear')
        ->and($logo('radial|50%|50%|50%|0%:#000|100%:#fff')[3][0][6][0])->toBe('radial')
        ->and($logo($linear, 'scale(1)url(x)'))->toBeNull()
        ->and($logo($linear, str_repeat('scale(1)', 30)))->toBeNull();
    foreach (['url(#a)', $linear.'|30%:url(x)', str_replace('100%', '101%', $linear), $linear.str_repeat('|0%:#abc', 5)] as $bad) {
        expect($logo($bad))->toBeNull();
    }
});

it('validates and formats image focus independently for each device', function () {
    foreach ([0, 50, 100] as $x) {
        foreach ([0, 50, 100] as $y) {
            $css = "$x% $y%";
            $value = FragmentStyle::parse('object-position', $css);
            expect($value)->toBe(['focus', $x, $y])->and(FragmentStyle::format($value))->toBe($css);
            foreach (['phone', 'tablet', 'desktop'] as $scope) {
                expect(FragmentStyle::validEdits([$scope => ['object-position' => $value]]))->toBeTrue();
            }
        }
    }
    expect(FragmentStyle::parse('object-position', '20% 0%'))->toBe(['focus', 20, 0]);
    foreach ([['focus', -1, 50], ['focus', 0, 101], ['focus', 50, '50'], ['focus', 0, 50, 0], ['choice', 'fixed']] as $bad) {
        expect(FragmentStyle::valid(['object-position' => $bad]))->toBeFalse();
    }
});

/** A file of the media library, with its bytes on the public disk. */
function libraryImage(string $name = 'dunes', array $data = []): Media
{
    $media = Media::query()->create($data + ['disk' => 'public', 'path' => 'media/'.$name.'.jpg', 'filename' => $name.'.jpg',
        'mime_type' => 'image/jpeg', 'size' => 1, 'width' => 1200, 'height' => 800, 'alt' => 'Alt of '.$name]);
    Storage::disk($media->disk)->put($media->path, 'fixture', 'public');

    return $media;
}

/** A layout with one image from the library. */
function libraryPayload(Media $media, ?string $base = null): array
{
    $body = layoutPayload(base: $base);
    $body['tree'][] = ['id' => (string) Str::uuid(), 'type' => 'image', 'title' => '', 'field' => '@media/'.$media->id, 'media' => $media->id] + $body['tree'][0];

    return $body;
}

/** Lets the designer, reviewer and any other of these people see the media library. */
function allowLibrary(User ...$people): void
{
    foreach ($people as $user) {
        $user->givePermissionTo(Permission::findOrCreate('sunrice.media.view', Access::guard()));
    }
}

it('saves and previews an image from the media library for those who may see it', function (bool $inline) {
    config(['sunrice-visual-editor.layout.inline' => $inline]);
    Storage::fake('public');
    $media = libraryImage();
    $body = libraryPayload($media);
    $this->actingAs($this->designer)->postJson($this->url.'/save', $body)->assertForbidden();
    allowLibrary($this->designer);
    $id = $this->postJson($this->url.'/save', $body)->assertOk()->assertJsonPath('revision.tree.1.field', '@media/'.$media->id)->json('revision.id');
    expect(DB::table('sve_layout_revisions')->value('tree'))->not->toContain('storage')->not->toContain($media->path);

    $url = $this->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');
    expect($this->getJson($url)->assertOk()->json('html'))
        ->toContain('src="'.$media->url().'" alt="Alt of dunes" width="1200" height="800"');
    // The right is checked again on every request, not remembered from the save.
    $this->designer->revokePermissionTo('sunrice.media.view');
    $this->getJson($url)->assertUnprocessable()->assertDontSee($media->path);
    $this->postJson($this->url.'/save', ['operation' => (string) Str::uuid(), 'base' => $id] + $body)->assertForbidden();
})->with([true, false]);

it('refuses forged references and files a page may not show', function () {
    config(['sunrice-visual-editor.layout.inline' => true]);
    Storage::fake('public');
    Storage::fake('local');
    allowLibrary($this->designer);
    $media = libraryImage();
    $this->actingAs($this->designer);
    $refuse = function (array $change) use ($media): void {
        $body = libraryPayload($media);
        $body['tree'][1] = $change + $body['tree'][1];
        $this->postJson($this->url.'/save', $body)->assertUnprocessable()->assertDontSee('/storage/');
    };
    $id = $media->id;
    foreach (['@media/'.($id + 1), '@media/0'.$id, '@media/-'.$id, '@media/'.$id.' ', "@media/$id\n", '@media/', '@media/'.$id.'/../2',
        '@media/9999999999999999', '@library', '@locale', '/storage/media/dunes.jpg', 'https://example.com/dunes.jpg'] as $field) {
        $refuse(['field' => $field]);
    }
    $refuse(['media' => $id + 1]);
    $refuse(['media' => null]);
    $refuse(['url' => 'https://example.com/dunes.jpg']);
    $refuse(['missing' => true]);
    // Only an image takes one, and only as its own source.
    $refuse(['type' => 'hero', 'media' => null]);
    $refuse(['type' => 'hero']);
    $refuse(['bindings' => ['image' => ['field' => '@media/'.$id, 'id' => $id]]]);

    $svg = libraryImage('logo', ['path' => 'media/logo.svg', 'mime_type' => 'image/svg+xml']);
    $pdf = libraryImage('price-list', ['path' => 'media/price-list.pdf', 'mime_type' => 'application/pdf']);
    $private = libraryImage('contract', ['disk' => 'local', 'path' => 'private/contract.jpg']);
    $hidden = libraryImage('hidden');
    Storage::disk('public')->setVisibility($hidden->path, 'private');
    $gone = libraryImage('gone');
    Storage::disk('public')->delete($gone->path);
    $trashed = libraryImage('trashed');
    Media::query()->whereKey($trashed->id)->update(['deleted_at' => now()]);
    foreach ([$svg, $pdf, $private, $hidden, $gone, $trashed] as $file) {
        $refuse(['field' => '@media/'.$file->id, 'media' => $file->id]);
    }
    expect(DB::table('sve_layout_revisions')->count())->toBe(0)
        ->and(Storage::disk('public')->exists('private/contract.jpg'))->toBeFalse()
        ->and(Storage::disk('public')->getVisibility($hidden->path))->toBe('private');
});

it('limits how many library images a layout uses and finds them in one query', function () {
    config(['sunrice-visual-editor.layout.inline' => true]);
    Storage::fake('public');
    allowLibrary($this->designer);
    $body = layoutPayload();
    for ($i = 0; $i <= LibraryImage::LIMIT; $i++) {
        $body['tree'][] = ['id' => (string) Str::uuid()] + libraryPayload(libraryImage('photo-'.$i))['tree'][1];
    }
    $this->actingAs($this->designer)->postJson($this->url.'/save', $body)->assertUnprocessable()->assertSee('100 different images');
    array_pop($body['tree']);
    DB::enableQueryLog();
    $this->postJson($this->url.'/save', $body)->assertOk();
    expect(array_filter(array_column(DB::getQueryLog(), 'query'), fn (string $sql): bool => str_contains($sql, 'from "sunrice_media"')))->toHaveCount(1);
});

it('uses library images per device on an imported page', function () {
    Storage::fake('public');
    [$wide, $tall] = [libraryImage('wide'), libraryImage('tall')];
    $node = ['id' => (string) Str::uuid(), 'type' => 'image', 'element' => 'img', 'title' => '', 'caption' => '', 'field' => '@media/'.$wide->id, 'media' => $wide->id,
        'spacing' => 'normal', 'paint' => [], 'children' => [], 'sources' => ['phone' => ['field' => '@media/'.$tall->id, 'id' => $tall->id]]];
    enableLayoutBindings();
    $this->actingAs($this->designer)->getJson($this->url.'/preview-link')->assertOk();
    $scope = Scope::forRequest(request());
    $renderer = app(LayoutRenderer::class);
    $html = $renderer->render($scope, [$node], ['@locale' => 'en', '@library' => true])['html'];
    expect($html)->toContain('srcset="'.$tall->url().'"')->toContain('src="'.$wide->url().'"');
    foreach ([['field' => '@media/'.$tall->id, 'id' => $wide->id], ['field' => '@media/'.$tall->id, 'id' => (string) $tall->id], ['field' => 'https://example.com', 'id' => 1]] as $source) {
        expect(fn () => $renderer->render($scope, [['sources' => ['phone' => $source]] + $node], ['@locale' => 'en', '@library' => true]))->toThrow(ValidationException::class);
    }
    // Trashed after publication: the phone gets the wide picture, and then none is left.
    app(TrashMedia::class)->handle($tall);
    expect(fn () => $renderer->render($scope, [$node], ['@locale' => 'en', '@library' => true]))->toThrow(ValidationException::class);
    expect($renderer->render($scope, [$node], ['@locale' => 'en', '@library' => 'live'])['html'])->not->toContain('<source')->toContain($wide->url());
    app(TrashMedia::class)->handle($wide);
    expect($renderer->render($scope, [$node], ['@locale' => 'en', '@library' => 'live'])['html'])->not->toContain('<img');
});

it('checks library images again at approval, publication and rollback, and keeps the page when one is trashed', function () {
    $publisher = layoutUser('publisher@example.com', Access::PUBLISH);
    configureLayoutRelease($publisher);
    config(['sunrice-visual-editor.layout.inline' => true]);
    Storage::fake('public');
    Storage::fake('local');
    file_put_contents($this->templates.'/collections/show.blade.php', '{{ app(\Sunrice\VisualEditor\Layout\ActiveLayout::class)->render() ?? "Git layout" }}');
    allowLibrary($this->designer, $this->reviewer, $publisher);
    $media = libraryImage();
    $epoch = null;
    $body = libraryPayload($media);
    $review = function (array $body) use (&$epoch): array {
        $id = $this->actingAs($this->designer)->postJson($this->url.'/save', $body)->assertOk()->json('revision.id');
        $this->postJson($this->url.'/review', ['revision' => $id])->assertOk();
        $url = $this->actingAs($this->reviewer)->getJson($this->url.'/preview-link?revision='.$id)->assertOk()->json('url');

        return [$id, layoutApprovalBody($id, $epoch, $this->getJson($url)->assertOk()->json('approvalReceipt'))];
    };
    [$id, $approval] = $review($body);

    // Trashed, replaced or out of the reviewer's sight after the preview: not what was reviewed.
    app(TrashMedia::class)->handle($media);
    $this->postJson($this->url.'/approve', $approval)->assertUnprocessable()->assertSee('no longer available');
    app(TrashMedia::class)->restore($media->refresh());
    $this->postJson($this->url.'/approve', $approval)->assertOk();
    $media->forceFill(['version' => $media->version + 1])->save();
    $this->actingAs($publisher)->postJson($this->url.'/activate', releaseLayoutBody($id))->assertConflict();
    [$id, $approval] = $review(['base' => $id, 'operation' => (string) Str::uuid()] + $body);
    $this->postJson($this->url.'/approve', $approval)->assertOk();
    app(TrashMedia::class)->handle($media->refresh());
    $this->actingAs($publisher)->postJson($this->url.'/activate', releaseLayoutBody($id))->assertUnprocessable();
    expect(DB::table('sve_layout_releases')->count())->toBe(0);
    app(TrashMedia::class)->restore($media->refresh());
    $release = $this->postJson($this->url.'/activate', releaseLayoutBody($id))->assertOk()->json();
    $epoch = $release['epoch'];

    // The library knows, and a visitor needs no media permission.
    expect(app(MediaUsages::class)->of($media))->toHaveCount(1)
        ->and(app(MediaUsages::class)->of($media)[0]['label'])->toBe('Page layout: /');
    auth()->logout();
    $this->get('/')->assertOk()->assertSee($media->refresh()->url(), false)->assertSee('Private caption');
    app(TrashMedia::class)->handle($media);
    $this->get('/')->assertOk()->assertSee('Private caption')->assertDontSee('<img', false)->assertDontSee($media->path)->assertDontSee('Git layout');
    app(TrashMedia::class)->restore($media->refresh());
    $this->get('/')->assertOk()->assertSee('<img', false);

    // Another layout goes live; going back to one whose image is gone shows it without, and with it once restored.
    [$next, $approval] = $review(layoutPayload('Without a picture', $id));
    $this->postJson($this->url.'/approve', $approval)->assertOk();
    $epoch = $this->actingAs($publisher)->postJson($this->url.'/activate', releaseLayoutBody($next, $epoch))->assertOk()->json('epoch');
    expect(app(MediaUsages::class)->of($media))->toBe([]);
    app(TrashMedia::class)->handle($media->refresh());
    $epoch = $this->postJson($this->url.'/activate', releaseLayoutBody($release['release'], $epoch, true))->assertOk()->json('epoch');
    $this->get('/')->assertSee('Private caption')->assertDontSee('<img', false)->assertDontSee($media->path);
    app(TrashMedia::class)->restore($media->refresh());
    $this->get('/')->assertSee('Private caption')->assertSee('<img', false);
    $epoch = $this->postJson($this->url.'/activate', releaseLayoutBody(DB::table('sve_layout_releases')->where('revision', $next)->value('id'), $epoch, true))->assertOk()->json('epoch');
    $publisher->revokePermissionTo('sunrice.media.view');
    $this->postJson($this->url.'/activate', releaseLayoutBody($release['release'], $epoch, true))->assertStatus(422);
    allowLibrary($publisher);
    $epoch = $this->postJson($this->url.'/activate', releaseLayoutBody($release['release'], $epoch, true))->assertOk()->json('epoch');
    expect(app(MediaUsages::class)->of($media))->toHaveCount(1);
    $this->get('/')->assertSee('Private caption')->assertSee($media->path);
    $this->postJson($this->url.'/activate', releaseLayoutBody(null, $epoch, true))->assertOk();
    expect(app(MediaUsages::class)->of($media))->toBe([]);
});

it('offers the panel\'s own library, and uploads only through it', function () {
    config(['sunrice-visual-editor.layout.inline' => true]);
    Storage::fake('public');
    $library = fn () => $this->get($this->url)->assertOk()->inertiaProps('inline.mediaLibrary');
    $this->actingAs($this->designer);
    expect($library())->toBeNull();
    $this->getJson('/admin/media/picker')->assertForbidden();
    allowLibrary($this->designer);
    expect($library())->toBe('/admin/media/picker');
    $this->getJson('/admin/media/picker?types[]=image')->assertOk()->assertJsonPath('canUpload', false);
    // Existing images can be chosen without the right to upload; the panel refuses the upload itself.
    $file = UploadedFile::fake()->image('new.jpg', 40, 30);
    $this->postJson('/admin/media', ['file' => $file])->assertForbidden();
    $this->designer->givePermissionTo(Permission::findOrCreate('sunrice.media.upload', Access::guard()));
    $id = $this->postJson('/admin/media', ['file' => $file])->assertCreated()->json('id');
    $this->postJson($this->url.'/save', libraryPayload(Media::query()->findOrFail($id)))->assertOk();
    $routes = array_filter(array_map(fn ($route) => $route->uri(), iterator_to_array(app('router')->getRoutes())), fn (string $uri): bool => str_contains($uri, 'visual-editor') && str_contains($uri, 'media'));
    expect($routes)->toBe([]);
});

it('draws a page in the edition it was imported with, and one without an edition as it always was', function () {
    Storage::fake('public');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true]);
    $photos = collect(['wide', 'second', 'third', 'tall'])->map(fn (string $name) => libraryImage($name, ['width' => 1600, 'height' => $name === 'tall' ? 2400 : 900]));
    [$wide, , , $tall] = $photos;
    $id = fn (int $n) => 'f5ed1700-0000-4000-8000-00000000000'.$n;
    $photo = fn (Media $media, int $n) => ['id' => $id($n), 'type' => 'image', 'element' => 'img', 'title' => '', 'caption' => '', 'field' => '@media/'.$media->id, 'media' => $media->id, 'spacing' => 'normal', 'paint' => [], 'children' => [], 'alt' => 'Dunes'];
    $page = ['id' => $id(0), 'type' => 'fragment', 'element' => 'div', 'title' => '', 'caption' => '', 'field' => null, 'media' => null, 'spacing' => 'normal', 'paint' => [], 'children' => [
        ['sources' => ['phone' => ['field' => '@media/'.$tall->id, 'id' => $tall->id]]] + $photo($wide, 1), $photo($photos[1], 2), $photo($photos[2], 3),
    ]];
    enableLayoutBindings();
    $this->actingAs($this->designer)->getJson($this->url.'/preview-link')->assertOk();
    $render = fn (array $root) => app(LayoutRenderer::class)->render(Scope::forRequest(request()), [$root], ['@locale' => 'en', '@library' => true]);

    $before = $render($page);
    // To the byte: what a page without an edition printed before there were editions.
    $img = fn (Media $media, int $n) => '<img  class="sv-element sv-e-'.$id($n).'" src="'.$media->url().'" alt="Dunes">'."\n";
    expect($before['html'])->toBe('<div class="sve-layout sve-inline-page"><div class="sve-sheet">'."\n        ".'<div class="sv-element sv-e-'.$id(0).'"><picture class="sv-responsive-picture">'."\n"
        .'<source media="(max-width: 767px)" srcset="'.$tall->url().'">'."\n".$img($wide, 1)."</picture>\n".$img($photos[1], 2).$img($photos[2], 3)."</div>\n</div>\n</div>\n")
        ->and($before['css'])->not->toContain('aspect-ratio')->not->toContain('sv-edition');

    $after = $render(['edition' => 2] + $page);
    expect($after['html'])->toContain('sv-element sv-edition-2')
        // What is on the first screen loads at once, the rest when it comes near.
        ->toContain('<img  class="sv-element sv-e-'.$id(1).'" src="'.$wide->url().'" alt="Dunes" width="1600" height="900"')
        ->toContain('<img loading="lazy" decoding="async"  class="sv-element sv-e-'.$id(3).'"')
        ->and(substr_count($after['html'], 'loading="lazy"'))->toBe(1)
        ->and($after['css'])->toContain('sv-e-'.$id(1).'{aspect-ratio:auto 1600/900}')->toMatch('/max-width:\d+px\)\{[^{}]*sv-e-'.$id(1).'\{aspect-ratio:auto 1600\/2400\}/');
    // The smaller copies of the media library, where it has them.
    $sized = fn (bool $lazy) => LayoutRenderer::photoAttributes(['image' => ['width' => 1600, 'height' => 900], 'sized' => ['lazy' => $lazy, 'srcset' => '/a.jpg?v=1&w=2 480w, /b.jpg 1600w']]);
    expect($sized(false))->toBe(' width="1600" height="900" srcset="/a.jpg?v=1&amp;w=2 480w, /b.jpg 1600w" sizes="100vw"')
        ->and($sized(true))->toEndWith('sizes="auto, 100vw"');
});

it('has one way in: the canvas for the page\'s designers, the template code for those who write it', function () {
    $links = function (User $user) {
        app()->instance('request', Request::create(config('sunrice-visual-editor.layout.path', '/'), 'GET'));

        return collect(app(Panel::class)->navigationFor($user))->flatMap(fn (array $group) => $group['items'])->whereIn('key', ['visual-editor', 'visual-editor-layout', 'visual-editor-templates'])
            ->map(fn (array $item) => $item['label'].' '.$item['key'].' '.$item['icon'])->values()->all();
    };
    $code = layoutUser('code@example.com', Access::OPEN, Access::EDIT, Access::CODE);
    expect($links($this->designer))->toBe(['Visual editor visual-editor-layout layout-template'])
        ->and($links($code))->toBe(['Template code visual-editor file-text']);
    $this->designer->givePermissionTo(Access::CODE);
    expect($links($this->designer->fresh()))->toBe(['Visual editor visual-editor-layout layout-template', 'Template code visual-editor-templates file-text']);
    // Also for someone whose page isn't the first.
    $second = layoutUser('second@example.com', Access::OPEN, Access::DRAFT);
    expect($links($second))->toBe(['Template code visual-editor file-text']);
    config(['sunrice-visual-editor.layout.pages' => [['path' => '/second', 'designers' => [(string) $second->id]]]]);
    // Who may open the template editor always finds it, also when the canvas has nothing to show.
    expect($links($second))->toBe(['Visual editor visual-editor-layout layout-template', 'Template code visual-editor-templates file-text']);
});

it('shows a page, not JSON, to someone who opens the canvas without access', function () {
    $nobody = layoutUser('nobody@example.com');
    $this->actingAs($nobody);
    foreach ([['text/html,application/xhtml+xml', false], ['application/json', true]] as [$accept, $json]) {
        $answer = $this->get($this->url, ['Accept' => $accept]);
        expect($answer->status())->toBe(403)->and(str_contains((string) $answer->headers->get('Content-Type'), 'json'))->toBe($json);
    }
});

it('refuses an edition it does not know instead of drawing the page another way', function () {
    app()->instance('env', 'local');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    $parser = new FragmentImport;
    $tree = $parser->convert('<div data-edition="2"><p>Open every day</p></div>', [])['tree'];
    $validate = fn (array $nodes) => (new SectionRegistry)->validate($nodes, []);
    expect($validate($tree)[0]['edition'])->toBe(2);
    foreach ([1, 4, '2', null, [2]] as $edition) {
        expect(fn () => $validate([['edition' => $edition] + $tree[0]]))->toThrow(ValidationException::class, 'made with a newer version');
    }
    $inside = $tree;
    $inside[0]['children'][0]['edition'] = 2;
    expect(fn () => $validate($inside))->toThrow(ValidationException::class);
    foreach (['<div data-edition="4"><p>x</p></div>', '<section data-edition="2"><p>x</p></section>'] as $html) {
        expect(fn () => $parser->convert($html, []))->toThrow(ValidationException::class);
    }
});

it('hides a link only where the import marked it as one that skips to the content', function () {
    app()->instance('env', 'local');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    enableLayoutBindings();
    $this->actingAs($this->designer)->getJson($this->url.'/preview-link')->assertOk();
    $parser = new FragmentImport;
    $registry = fn (array $nodes) => (new SectionRegistry)->validate($nodes, []);
    $html = fn (string $mark) => '<div data-edition="2"><a href="#sv-target-1"'.$mark.'>See prices</a><section data-anchor="sv-target-1"><p>From two nights</p></section></div>';
    $print = fn (string $mark) => app(LayoutRenderer::class)->render(Scope::forRequest(request()), $registry($parser->convert($html($mark), [])['tree']), ['@locale' => 'en', '@library' => true]);
    expect($print('')['html'])->not->toContain('sv-skip')
        ->and($print(' data-skip="true"')['html'])->toContain('class="sv-element sv-skip ')
        ->and($print('')['css'])->toContain('a.sv-skip:is(')->not->toContain(':first-child:not(:focus)');
    $tree = $parser->convert($html(''), [])['tree'];
    foreach ([['children', 0, 'skip', 1], ['children', 1, 'skip', true]] as [$list, $n, $key, $value]) {
        $forged = $tree;
        $forged[0][$list][$n][$key] = $value;
        expect(fn () => $registry($forged))->toThrow(ValidationException::class, 'This page has a part that can’t be saved');
    }
});

it('imports photos of the media library by their record, for those who may see it', function () {
    Storage::fake('public');
    app()->instance('env', 'local');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    $wide = libraryImage('wide');
    $tall = libraryImage('tall');
    $private = libraryImage('private', ['disk' => 'local']);
    $this->actingAs($this->designer);
    $this->getJson($this->url.'/preview-link')->assertOk();
    $send = fn (string $body, ?string $ticket = null) => $this->call('POST', $this->url.'/import', [], [], [], array_filter(['CONTENT_TYPE' => 'text/plain', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token(), 'HTTP_X_CONFIRM_IMPORT' => $ticket]), $body);
    $body = json_encode(['html' => '<section><img src="@media/'.$wide->id.'" data-phone="@media/'.$tall->id.'" alt="Dunes"></section>', 'files' => []], JSON_THROW_ON_ERROR);

    $send($body)->assertUnprocessable();
    allowLibrary($this->designer);
    $review = $send($body)->assertOk()
        ->assertJsonPath('tree.0.children.0.field', '@media/'.$wide->id)
        ->assertJsonPath('tree.0.children.0.media', $wide->id)
        ->assertJsonPath('tree.0.children.0.alt', 'Dunes')
        ->assertJsonPath('tree.0.children.0.sources.phone', ['field' => '@media/'.$tall->id, 'id' => $tall->id]);
    $send($body, $review->json('ticket'))->assertOk();
    expect(DB::table('sve_layout_revisions')->value('tree'))->toContain('media')->not->toContain($wide->path);

    foreach (['@media/'.$private->id, '@media/999999', '@media/0', '@media/1/../2', '@media/x', '@media'] as $bad) {
        $send(json_encode(['html' => '<section><img src="'.$bad.'"></section>', 'files' => []], JSON_THROW_ON_ERROR))->assertUnprocessable();
    }
});

it('takes ordinary text with an at sign or a smaller-than sign and refuses template code', function () {
    app()->instance('env', 'local');
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true, 'sunrice-visual-editor.layout.import' => true]);
    $this->actingAs($this->designer);
    $this->getJson($this->url.'/preview-link')->assertOk();
    $send = fn (string $body) => $this->call('POST', $this->url.'/import', [], [], [], ['CONTENT_TYPE' => 'text/plain', 'HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => session()->token()], $body);
    foreach (['Follow @tideline on Instagram', 'Groups &lt; 10 people', 'halo@example.com'] as $text) {
        $send('<p>'.$text.'</p>')->assertOk()->assertJsonPath('tree.0.caption', html_entity_decode($text));
    }
    foreach (["@include('secret')", '@php', '{{ config() }}', '{!! $x !!}', '&lt;?php echo 1', '&lt;?= 1', '&lt;x-icon name="a"'] as $code) {
        $send('<p>'.$code.'</p>')->assertUnprocessable();
    }
});
