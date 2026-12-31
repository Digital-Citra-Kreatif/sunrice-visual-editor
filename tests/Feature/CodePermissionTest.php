<?php

declare(strict_types=1);

use Illuminate\Support\Facades\Blade;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Inertia\Testing\AssertableInertia;
use Spatie\Permission\Models\Permission;
use Sunrice\Admin\Panel;
use Sunrice\VisualEditor\Blade\Node;
use Sunrice\VisualEditor\Blade\Template;
use Sunrice\VisualEditor\Guard\CodeGuard;
use Sunrice\VisualEditor\Guard\Compiled;
use Sunrice\VisualEditor\Layout\FragmentImport;
use Sunrice\VisualEditor\Layout\LayoutRenderer;
use Sunrice\VisualEditor\Layout\Scope;
use Sunrice\VisualEditor\Support\Access;
use Sunrice\VisualEditor\Tests\Support\WithEveryField;
use Sunrice\VisualEditor\Tests\Support\WithStarterSite;

use function Pest\Laravel\actingAs;
use function Pest\Laravel\get;
use function Pest\Laravel\getJson;
use function Pest\Laravel\postJson;
use function Pest\Laravel\putJson;

/*
 * The editor's three permissions, and the line between the last two:
 * someone who may edit but not edit code can't make a template run PHP it
 * did not run before, by any operation, whatever they send.
 */

uses(WithStarterSite::class, WithEveryField::class);

const SVE_HERO = 'blocks/hero.blade.php';
const SVE_HERO_API = '/admin/visual-editor/api/templates/'.SVE_HERO;

/** What would run on the server if it got into a template as code. */
const SVE_CODE = [
    'an echo' => '{{ phpinfo() }}',
    'an echo of a secret' => '{{ config(\'app.key\') }}',
    'a raw echo' => '{!! system(\'id\') !!}',
    'a short @php' => '@php(system(\'id\'))',
    'a @php block' => "@php system('id'); @endphp",
    'PHP tags' => "<?php system('id'); ?>",
    'a PHP echo tag' => "<?= system('id') ?>",
    'an include of a view that is not the site\'s' => "@include('sunrice-admin::app')",
    'a condition' => "@if (system('id')) x @endif",
    'a loop' => "@foreach (glob('/etc/*') as \$found) {{ \$found }} @endforeach",
    'a component given code' => '<x-sunrice-cms::entries collection="articles" :where="system(\'id\')" />',
    'a directive that prints' => '@json($_SERVER)',
    'a call on a value that is there' => '{{ $block->delete() }}',
    'code in an attribute' => '<a href="{{ phpinfo() }}">x</a>',
    'code in a tag' => '<a @if (system(\'id\')) x @endif>y</a>',
];

beforeEach(function () {
    $this->setUpStarterSite();
    $this->setUpEveryField();
    File::deleteDirectory(storage_path('app/sunrice-cms/template-backups'));
    $this->hero = $this->templates.'/'.SVE_HERO;
    $this->original = File::get($this->hero);

    /** Signs in someone who may use the admin and has these of the editor's permissions. */
    $this->as = function (string ...$permissions) {
        $user = createUser(email: implode('-', array_map(fn (string $name) => substr($name, 14), $permissions) ?: ['nobody']).'@example.com');
        foreach (['sunrice.access', ...$permissions] as $name) {
            $user->givePermissionTo(Permission::findOrCreate($name, Access::guard()));
        }
        actingAs($user, Access::guard());

        return $user;
    };
    /** The id of the first node of the hero whose own text has $marker in it. */
    $this->node = function (string $marker, ?string $source = null): string {
        foreach (Template::open($source ?? File::get($this->hero))->root->walk() as $node) {
            if (str_contains($node->open, $marker)) {
                return $node->id();
            }
        }
        throw new RuntimeException("No node has \"{$marker}\".");
    };
    /** Sends operations for the hero as it is now. */
    $this->send = fn (array ...$operations) => postJson(SVE_HERO_API.'/operations', ['version' => sha1(File::get($this->hero)), 'operations' => $operations]);
    /** What the hero runs now that it did not run to begin with: the PHP in what Blade compiles it to. */
    $this->runsNew = fn (): array => array_keys(array_diff_key(Compiled::islands(File::get($this->hero)), Compiled::islands($this->original)));
    /** Everything the picker lists at a node of the hero, flat. */
    $this->picked = function (string $node, bool $inside = false): array {
        $values = [];
        $walk = function (array $all) use (&$walk, &$values): void {
            foreach ($all as $value) {
                $values[] = $value;
                foreach ($value['groups'] as $group) {
                    $walk($group['fields']);
                }
            }
        };
        $walk(getJson(SVE_HERO_API.'/fields?'.http_build_query(['version' => sha1(File::get($this->hero)), 'node' => $node] + ($inside ? ['inside' => 1] : [])))->assertOk()->json('variables'));

        return $values;
    };
});

afterEach(fn () => File::deleteDirectory(storage_path('app/sunrice-cms/template-backups')));

// --- Who may what --------------------------------------------------------------

it('registers its permissions with Sunrice, for roles to be given', function () {
    expect(collect(app(Panel::class)->getPermissions())->where('group', 'Visual editor')->pluck('label', 'name')->all())->toBe([
        'visual-editor.layout-draft' => 'Design page layouts as private drafts',
        'visual-editor.layout-review' => 'Review and approve page layouts',
        'visual-editor.layout-publish' => 'Publish approved page layouts and put earlier versions back',
        'visual-editor.open' => 'Open the template code (for developers)',
        'visual-editor.edit' => 'Change templates and styles in the template code (for developers)',
        'visual-editor.code' => 'Write code in the template code (for developers)',
        // Apart from the three: it is in none of them.
        'visual-editor.build' => 'Run the site’s build command from the template code (for developers)',
    ]);
});

it('counts each permission as having the ones below it', function (array $has, array $may) {
    $user = ($this->as)(...$has);

    expect([Access::may($user, Access::OPEN), Access::may($user, Access::EDIT), Access::may($user, Access::CODE)])->toBe($may)
        ->and(Access::allowed($user))->toBe($may[0]);
})->with([
    'none' => [[], [false, false, false]],
    'open' => [[Access::OPEN], [true, false, false]],
    'edit' => [[Access::EDIT], [true, true, false]],
    'code' => [[Access::CODE], [true, true, true]],
    'open and edit' => [[Access::OPEN, Access::EDIT], [true, true, false]],
]);

it('gives a Super Admin all three, and nobody any while the editor is off', function () {
    $admin = actingAsSuperAdmin();
    expect(Access::may($admin, Access::CODE))->toBeTrue();

    config(['sunrice-visual-editor.enabled' => false]);
    expect(Access::may($admin, Access::OPEN))->toBeFalse()
        ->and(Access::may(null, Access::OPEN))->toBeFalse();
});

it('tells the screen what whoever opened it may do', function (array $has, ?array $can) {
    ($this->as)(...$has);

    $can === null
        ? get('/admin/visual-editor')->assertForbidden()
        : get('/admin/visual-editor')->assertOk()->assertInertia(fn (AssertableInertia $page) => $page->where('can', $can));
})->with([
    'none' => [[], null],
    'open' => [[Access::OPEN], ['edit' => false, 'code' => false, 'build' => false]],
    'edit' => [[Access::EDIT], ['edit' => true, 'code' => false, 'build' => false]],
    // Writing code is not running the site's build: that is a permission of its own (BuildTest).
    'code' => [[Access::CODE], ['edit' => true, 'code' => true, 'build' => false]],
]);

it('lets someone who may only open the editor read everything and change nothing', function () {
    ($this->as)(Access::OPEN);
    $version = sha1($this->original);

    foreach (['templates', 'templates/'.SVE_HERO, 'templates/'.SVE_HERO.'/fields?version='.$version, 'inserts', 'site', 'styles?class=card'] as $read) {
        getJson('/admin/visual-editor/api/'.$read)->assertOk();
    }

    $css = File::get($this->theme.'/site.css');
    $layout = File::get($this->templates.'/layout.blade.php');
    foreach ([
        ['POST', 'templates/'.SVE_HERO.'/operations', ['version' => $version, 'operations' => [['type' => 'addClass', 'node' => ($this->node)('<h1>'), 'class' => 'x']]]],
        ['PUT', 'templates/'.SVE_HERO.'/source', ['version' => $version, 'source' => '<p>x</p>']],
        ['POST', 'templates/term.blade.php/copy', []],
        ['POST', 'styles/files/site.css/changes', ['version' => sha1($css), 'changes' => [['type' => 'rule', 'selector' => '.x']]]],
        ['PUT', 'styles/files/site.css/source', ['version' => sha1($css), 'source' => '']],
        ['POST', 'styles/link', ['template' => 'layout.blade.php', 'version' => sha1($layout), 'stylesheet' => 'site.css']],
    ] as [$method, $uri, $body]) {
        $this->json($method, '/admin/visual-editor/api/'.$uri, $body)->assertForbidden()->assertJsonPath('reason', 'forbidden');
    }

    expect(File::get($this->hero))->toBe($this->original)
        ->and(File::get($this->theme.'/site.css'))->toBe($css)
        ->and(File::get($this->templates.'/layout.blade.php'))->toBe($layout);
});

it('lets nobody in who has none of the permissions', function () {
    ($this->as)();

    getJson('/admin/visual-editor/api/templates')->assertForbidden()->assertJsonPath('reason', 'forbidden');
    getJson('/admin/visual-editor/api/styles')->assertForbidden();
});

it('lets someone who may edit change stylesheets, link one and copy a view: none of it is code', function () {
    ($this->as)(Access::EDIT);
    $css = File::get($this->theme.'/site.css');
    File::delete($this->templates.'/taxonomies/show.blade.php');

    postJson('/admin/visual-editor/api/styles/files/site.css/changes', ['version' => sha1($css), 'changes' => [['type' => 'rule', 'selector' => '.x', 'declarations' => [['color', 'red']]]]])->assertOk();
    postJson('/admin/visual-editor/api/styles/files/editor.css/changes', ['version' => sha1(''), 'changes' => [['type' => 'rule', 'selector' => '.y']]])->assertOk();
    postJson('/admin/visual-editor/api/styles/link', ['template' => 'layout.blade.php', 'version' => sha1(File::get($this->templates.'/layout.blade.php')), 'stylesheet' => 'editor.css'])->assertOk();
    postJson('/admin/visual-editor/api/templates/term.blade.php/copy')->assertCreated();
});

it('lets only someone who may edit code write the custom script, which runs in every visitor\'s browser', function () {
    $script = $this->theme.'/custom.js';

    ($this->as)(Access::EDIT);
    getJson('/admin/visual-editor/api/scripts/custom')->assertOk();
    putJson('/admin/visual-editor/api/scripts/custom', ['version' => sha1(''), 'source' => 'alert(document.cookie);'])->assertForbidden();
    expect(File::exists($script))->toBeFalse();

    ($this->as)(Access::CODE);
    putJson('/admin/visual-editor/api/scripts/custom', ['version' => sha1(''), 'source' => 'console.log(1);'])->assertOk();
    expect(File::get($script))->toBe('console.log(1);');
});

// --- Code can't be got in: each operation ------------------------------------------

it('refuses code inserted into a template', function (string $type, string $code) {
    ($this->as)(Access::EDIT);

    ($this->send)(['type' => $type, 'node' => ($this->node)(in_array($type, ['append', 'prepend'], true) ? '<section' : '<h1>'), 'blade' => $code])
        ->assertStatus(422)->assertJsonPath('reason', 'rejected')->assertJsonPath('operation', null);

    expect(File::get($this->hero))->toBe($this->original);
})->with(['insertBefore', 'insertAfter', 'append', 'prepend'])->with(SVE_CODE);

it('writes what is typed as a text as text, which runs nothing', function (string $code) {
    ($this->as)(Access::EDIT);
    File::put($this->hero, $this->original = str_replace('<h1>{{ $block->heading }}</h1>', '<h1>Plain</h1>', $this->original));

    ($this->send)(['type' => 'setText', 'node' => ($this->node)('Plain'), 'text' => $code])->assertOk();

    expect(($this->runsNew)())->toBe([])
        ->and(File::get($this->hero))->not->toBe($this->original);
})->with(SVE_CODE);

it('writes an attribute given as text as text, and refuses one given as Blade unless it is a field', function (string $code) {
    ($this->as)(Access::EDIT);
    $h1 = ($this->node)('<h1>');

    ($this->send)(['type' => 'setAttribute', 'node' => $h1, 'name' => 'title', 'value' => $code, 'blade' => true])->assertStatus(422)->assertJsonPath('reason', 'rejected');
    expect(File::get($this->hero))->toBe($this->original);

    ($this->send)(['type' => 'setAttribute', 'node' => $h1, 'name' => 'title', 'value' => $code])->assertOk();
    expect(($this->runsNew)())->toBe([]);
})->with(SVE_CODE);

it('refuses markup in an attribute given as Blade, which ends a textarea around it and runs', function (string $value) {
    ($this->as)(Access::EDIT);
    // An element anyone may make a textarea: inside one, the browser ends it at "</textarea>", quoted or not.
    ($this->send)(['type' => 'setTag', 'node' => ($this->node)('<section'), 'tag' => 'textarea'])->assertOk();
    $tagged = File::get($this->hero);

    ($this->send)(['type' => 'setAttribute', 'node' => ($this->node)('<h1'), 'name' => 'title', 'value' => $value, 'blade' => true])
        ->assertStatus(422)->assertJsonPath('reason', 'rejected');
    expect(File::get($this->hero))->toBe($tagged)
        ->and(get('/')->getContent())->not->toContain('onerror');

    // As text it is written escaped, and stays inside the attribute.
    ($this->send)(['type' => 'setAttribute', 'node' => ($this->node)('<h1'), 'name' => 'title', 'value' => $value])->assertOk();
    expect(get('/')->getContent())->not->toContain('<img');
})->with([
    'markup alone' => '</textarea><img src=x onerror=alert(1)>',
    'markup beside a field' => '{{ $block->heading }}</textarea><img src=x onerror=alert(1)>',
    'markup in a Blade comment' => '{{-- </textarea><img src=x onerror=alert(1)> --}}',
    'an echo that ends early' => "{{ '}}' }}</textarea><img src=x onerror=alert(1)>",
    'a raw echo' => '{!! $block->heading !!}',
    // Printed as written, not escaped: what looks like an echo inside them is text.
    'a verbatim block' => '@verbatim{{ </textarea><img src=x onerror=alert(1)> }}@endverbatim',
    'an echo Blade leaves alone' => '@{{ </textarea><img src=x onerror=alert(1)> }}',
]);

it('takes a field in an attribute given as Blade, inside a textarea too', function () {
    ($this->as)(Access::EDIT);
    ($this->send)(['type' => 'setTag', 'node' => ($this->node)('<section'), 'tag' => 'textarea'])->assertOk();

    ($this->send)(['type' => 'setAttribute', 'node' => ($this->node)('<h1'), 'name' => 'title', 'value' => 'About {{ $block->heading }}', 'blade' => true])->assertOk();
    expect(File::get($this->hero))->toContain('title="About {{ $block->heading }}"')
        ->and(($this->runsNew)())->toBe([]);
});

it('lets no code in through a name: of an attribute, a class, an id or a tag', function (array $operation, string $code) {
    ($this->as)(Access::EDIT);

    // Refused as no name at all, or written as text: either way nothing new runs.
    ($this->send)(array_map(fn ($value) => $value === '{code}' ? $code : $value, $operation) + ['node' => ($this->node)('<h1>')]);

    expect(($this->runsNew)())->toBe([]);
})->with([
    'an attribute\'s name' => [['type' => 'setAttribute', 'name' => '{code}', 'value' => 'x']],
    'a class' => [['type' => 'addClass', 'class' => '{code}']],
    'an id' => [['type' => 'setId', 'id' => '{code}']],
    'a tag' => [['type' => 'setTag', 'tag' => '{code}']],
])->with([...SVE_CODE, 'a name that ends the tag' => 'x"> {{ phpinfo() }} <i class="', 'a name with a directive' => 'x @php(system(\'id\')) y']);

it('refuses an expression, a condition, a loop and a node rewritten by hand', function (array $operation, string $at) {
    ($this->as)(Access::EDIT);

    ($this->send)($operation + ['node' => ($this->node)($at)])->assertStatus(422)->assertJsonPath('reason', 'rejected');

    expect(File::get($this->hero))->toBe($this->original);
})->with([
    'what an echo prints' => [['type' => 'setExpression', 'expression' => 'phpinfo()'], '{{ $block->heading }}'],
    'what an echo prints, a field and more' => [['type' => 'setExpression', 'expression' => '$block->heading.system(\'id\')'], '{{ $block->heading }}'],
    'a condition' => [['type' => 'setArguments', 'arguments' => "system('id')"], '@if ($block->subheading)'],
    'a condition, a field and more' => [['type' => 'setArguments', 'arguments' => "\$block->subheading && system('id')"], '@if ($block->subheading)'],
    'a condition compared with code' => [['type' => 'setArguments', 'arguments' => "\$block->subheading == system('id')"], '@if ($block->subheading)'],
    'a condition compared with a text that holds code' => [['type' => 'setArguments', 'arguments' => '$block->subheading == "{$block->delete()}"'], '@if ($block->subheading)'],
    'a condition compared with two things' => [['type' => 'setArguments', 'arguments' => "\$block->subheading == 'a'.phpinfo()"], '@if ($block->subheading)'],
    'the arguments of a @php' => [['type' => 'setArguments', 'arguments' => "system('id')"], '@php($link'],
    'a node as code' => [['type' => 'setCode', 'code' => '{{ phpinfo() }}'], '<h1>'],
    'a node as code, with PHP tags' => [['type' => 'setCode', 'code' => "<h1><?php system('id'); ?></h1>"], '<h1>'],
    'a wrapper with code' => [['type' => 'wrap', 'wrapper' => "@if (system('id'))\n@endif"], '<h1>'],
    'a wrapper with code in its tag' => [['type' => 'wrap', 'wrapper' => '<div title="{{ phpinfo() }}"></div>'], '<h1>'],
    'a wrapper that is a loop' => [['type' => 'wrap', 'wrapper' => "@foreach (glob('/etc/*') as \$found)\n@endforeach"], '<h1>'],
]);

it('refuses a loop over anything but a list that is there, under any name but a plain one', function (string $arguments) {
    ($this->as)(Access::EDIT);
    File::put($this->hero, $this->original = str_replace('<h1>', "@foreach ([] as \$item)\n    <i></i>\n    @endforeach\n    <h1>", $this->original));

    ($this->send)(['type' => 'setArguments', 'node' => ($this->node)('@foreach'), 'arguments' => $arguments])->assertStatus(422)->assertJsonPath('reason', 'rejected');

    expect(File::get($this->hero))->toBe($this->original);
})->with([
    "glob('/etc/*') as \$found",
    "cms_menu('main') ?? [] as \$item->x",
    "cms_menu('main') ?? [] as \$this",
    "cms_menu(system('id')) ?? [] as \$item",
    "cms_menu('main') ?? system('id') as \$item",
]);

it('refuses a whole text that runs anything new, and takes one that does not', function (string $code) {
    ($this->as)(Access::EDIT);

    putJson(SVE_HERO_API.'/source', ['version' => sha1($this->original), 'source' => str_replace('<h1>', $code.'<h1>', $this->original)])
        ->assertStatus(422)->assertJsonPath('reason', 'rejected');
    expect(File::get($this->hero))->toBe($this->original);
})->with(SVE_CODE);

it('requires code permission for a hand-written source, even when it adds no PHP', function () {
    ($this->as)(Access::EDIT);
    // A paragraph added, the heading's echo moved into it, the subheading's condition gone: nothing new.
    $changed = str_replace(['<h1>{{ $block->heading }}</h1>', "    @if (\$block->subheading)\n", "    @endif\n    {{--"], ['<h1>Hello</h1><p class="lead">{{ $block->heading }}</p>', '', '    {{--'], $this->original);

    putJson(SVE_HERO_API.'/source', ['version' => sha1($this->original), 'source' => $changed])->assertStatus(422);
    expect(File::get($this->hero))->toBe($this->original);

    ($this->as)(Access::CODE);
    putJson(SVE_HERO_API.'/source', ['version' => sha1($this->original), 'source' => $changed])->assertOk();

    expect(File::get($this->hero))->toBe($changed)->not->toBe($this->original);
});

it('checks a whole text against the version it replaces, not against what the file was a moment before', function (bool $aimedAtWhatComes) {
    ($this->as)(Access::EDIT);
    // Someone who may edit code takes the code out of the template while the other's text is being
    // checked: here, the first time the check compiles anything.
    $without = "<section class=\"block hero\">\n    <h1>Nothing runs here</h1>\n</section>\n";
    $landed = false;
    Blade::precompiler(function (string $blade) use (&$landed, $without): string {
        if (! $landed) {
            $landed = true;
            File::put($this->hero, $without);
        }

        return $blade;
    });
    // The other's text keeps the code the template had, and says it is for whichever version.
    $kept = str_replace('<h1>', '<p>Mine</p><h1>', $this->original);

    putJson(SVE_HERO_API.'/source', ['version' => sha1($aimedAtWhatComes ? $without : $this->original), 'source' => $kept])
        ->assertStatus(409)->assertJsonPath('reason', 'conflict');

    // Their text is not written either way: the code taken out can't come back with it. Aimed at the
    // version before, it meets the other's save; aimed at the one coming, it is turned away before
    // anything is compared, while the file is still the one with the code.
    expect(File::get($this->hero))->toBe($aimedAtWhatComes ? $this->original : $without);
})->with([
    'said to be for the version before' => [false],
    'said to be for the version that is coming' => [true],
])->after(fn () => File::put($this->hero, $this->original));

// --- What the editor offers is not held back ---------------------------------------

it('takes everything the Insert library offers', function () {
    ($this->as)(Access::EDIT);
    $inserts = getJson('/admin/visual-editor/api/inserts')->assertOk()->json('inserts');
    // All but the block of PHP, which is for those who may write PHP.
    expect(count($inserts))->toBeGreaterThan(20)
        ->and(array_column($inserts, 'id'))->not->toContain('blade.php')->toContain('blade.if', 'blade.foreach');

    foreach ($inserts as $insert) {
        File::put($this->hero, $this->original);
        $response = ($this->send)(['type' => 'insertAfter', 'node' => ($this->node)('<h1>'), 'blade' => $insert['blade']]);
        expect($response->status())->toBe(200, $insert['id'].': '.$response->json('message'));
    }
});

it('takes every field and value the picker lists, each way it can be inserted', function (string $marker, bool $inside) {
    ($this->as)(Access::EDIT);
    $node = ($this->node)($marker);
    $tried = 0;

    foreach (($this->picked)($node, $inside) as $value) {
        foreach ($value['inserts'] as $insert) {
            File::put($this->hero, $this->original);
            ($this->send)(['type' => $inside ? 'append' : 'insertAfter', 'node' => $node, 'blade' => $insert['blade']])->assertOk();
            $tried++;
        }
    }

    expect($tried)->toBeGreaterThan(40);
})->with([
    'after the heading' => ['<h1>', false],
    'inside the section' => ['<section', true],
]);

it('takes a field for what an echo prints, for an attribute and for a text, and prints it either way', function () {
    ($this->as)(Access::EDIT);
    $echo = ($this->node)('{{ $block->heading }}');
    $printable = array_values(array_filter(($this->picked)($echo), fn (array $value) => $value['expression'] !== null));
    expect(count($printable))->toBeGreaterThan(20);

    foreach ($printable as $value) {
        File::put($this->hero, $this->original);
        ($this->send)(['type' => 'setExpression', 'node' => $echo, 'expression' => $value['expression']], ['type' => 'setEchoRaw', 'node' => $echo, 'raw' => str_starts_with($value['print'], '{!!')])->assertOk();

        File::put($this->hero, $this->original);
        ($this->send)(['type' => 'setAttribute', 'node' => ($this->node)('<h1>'), 'name' => 'title', 'value' => '{{ '.$value['expression'].' }}', 'blade' => true])->assertOk();
    }

});

it('takes a condition built from choices about any value at the place', function () {
    ($this->as)(Access::EDIT);
    $head = ($this->node)('@if ($block->subheading)');
    $values = array_values(array_filter(($this->picked)($head), fn (array $value) => is_string($value['asked'] ?? null)));
    expect(count($values))->toBeGreaterThan(20);
    $not = fn (string $code) => str_starts_with($code, '! ') ? substr($code, 2) : (preg_match('/^\S+$/', $code) === 1 ? '! '.$code : '! ('.$code.')');

    foreach ($values as $value) {
        // As condition() in lib/builders.ts writes each test.
        foreach ([
            $value['asked'],
            $not($value['asked']),
            $value['compared']." == 'it\\'s; } ) (x'",
            $value['compared'].' != 10',
            $value['compared'].' > -2.5',
            $value['compared'].' < true',
            'str_contains((string) '.$value['compared'].", 'a')",
            "in_array('a', (array) ".$value['compared'].')',
            $value['compared'].'?->isPast()',
            $value['compared'].'?->isFuture()',
        ] as $condition) {
            File::put($this->hero, $this->original);
            $response = ($this->send)(['type' => 'setArguments', 'node' => $head, 'arguments' => $condition]);
            expect($response->status())->toBe(200, $condition.': '.$response->json('message'));
        }
    }
});

it('refuses a condition compared with a text Blade would make something of', function (string $text) {
    ($this->as)(Access::EDIT);
    // A text in quotes is no code to PHP. Blade reads the template first, and takes these for its own wherever they stand.
    ($this->send)(['type' => 'setArguments', 'node' => ($this->node)('@if ($block->subheading)'), 'arguments' => "\$block->subheading == '".$text."'"]);

    expect(($this->runsNew)())->toBe([])
        ->and(File::get($this->hero))->toBe($this->original);
})->with([
    'PHP tags' => ['<?php system("id"); ?>'],
    'a PHP echo tag' => ['<?= system("id") ?>'],
    'the start of a @php block' => ['@php system("id"); __halt_compiler(); '],
    'an echo' => ['{{ system("id") }}'],
    'a raw echo' => ['{!! system("id") !!}'],
    'a directive' => ['@json($_SERVER)'],
]);

it('takes a text written out for what an echo prints, and an interface text', function () {
    ($this->as)(Access::EDIT);
    $echo = ($this->node)('{{ $block->heading }}');

    foreach (["'Hello'", '42', "__('sunrice::frontend.learn_more')", "__('Read more')"] as $expression) {
        File::put($this->hero, $this->original);
        ($this->send)(['type' => 'setExpression', 'node' => $echo, 'expression' => $expression])->assertOk();
    }
    foreach (["__(system('id'))", "__('a', [system('id')])", "'a'.phpinfo()", '"a{$block->delete()}"', "__('<?php system(1); ?>')"] as $expression) {
        File::put($this->hero, $this->original);
        ($this->send)(['type' => 'setExpression', 'node' => $echo, 'expression' => $expression]);
        expect(File::get($this->hero))->toBe($this->original, $expression);
    }
});

it('takes a loop over any list at the place, each item under a plain name', function () {
    ($this->as)(Access::EDIT);
    File::put($this->hero, $this->original = str_replace('<h1>', "@foreach ([] as \$item)\n    <i></i>\n    @endforeach\n    <h1>", $this->original));
    $head = ($this->node)('@foreach');
    $lists = array_values(array_filter(($this->picked)($head), fn (array $value) => $value['looped'] !== null));
    expect($lists)->not->toBeEmpty();

    foreach ($lists as $value) {
        foreach ([' as $item', ' as $index => $each'] as $names) {
            File::put($this->hero, $this->original);
            ($this->send)(['type' => 'setArguments', 'node' => $head, 'arguments' => $value['looped'].$names])->assertOk();
        }
    }
});

it('takes the wrappers the Settings panel offers, which are the ones it lists', function () {
    ($this->as)(Access::EDIT);
    preg_match_all("/wrapper: '((?:[^'\\\\]|\\\\.)*)'/", (string) file_get_contents(dirname(__DIR__, 2).'/resources/js/lib/move.ts'), $listed);
    expect(array_map(stripcslashes(...), $listed[1]))->toBe(CodeGuard::WRAPPERS);

    foreach (CodeGuard::WRAPPERS as $wrapper) {
        File::put($this->hero, $this->original);
        ($this->send)(['type' => 'wrap', 'node' => ($this->node)('<h1>'), 'wrapper' => $wrapper])->assertOk();
    }
});

it('takes plain values for what a component is given, and refuses code there', function () {
    ($this->as)(Access::EDIT);
    $entries = collect(getJson('/admin/visual-editor/api/inserts')->json('inserts'))->first(fn (array $insert) => str_contains($insert['blade'], '<x-sunrice-cms::entries'));
    ($this->send)(['type' => 'insertAfter', 'node' => ($this->node)('<h1>'), 'blade' => $entries['blade']])->assertOk();
    $this->original = File::get($this->hero);
    $tag = fn () => ($this->node)('<x-sunrice-cms::entries');

    // As the Entries controls send them: several at once for one tag.
    ($this->send)(
        ['type' => 'setAttribute', 'node' => $tag(), 'name' => 'collection', 'value' => 'things', 'blade' => false],
        ['type' => 'setAttribute', 'node' => $tag(), 'name' => ':limit', 'value' => '3', 'blade' => true],
        ['type' => 'setAttribute', 'node' => $tag(), 'name' => 'order-by', 'value' => '-published_at', 'blade' => false],
        ['type' => 'setAttribute', 'node' => $tag(), 'name' => ':where', 'value' => "[['price', '>', 10], ['title', '!=', 'it\\'s']]", 'blade' => true],
    )->assertOk();
    ($this->send)(['type' => 'removeAttribute', 'node' => $tag(), 'name' => ':limit'], ['type' => 'setAttribute', 'node' => $tag(), 'name' => ':paginate', 'value' => 'true', 'blade' => true])->assertOk();
    expect(File::get($this->hero))->toContain(':paginate="true"')->toContain(":where=\"[['price', '>', 10], ['title', '!=', 'it\\'s']]\"")->not->toContain(':limit');

    $now = File::get($this->hero);
    foreach ([
        [':where', "system('id')", true],
        [':where', "[['price', '>', system('id')]]", true],
        [':where', '[["price", ">", "{$x}"]]', true],
        [':where', "[['price', '>', '<?php system(1); ?>']]", true],
        [':where', "[['price', '>', '@php system(1); __halt_compiler();']]", true],
        [':limit', 'phpinfo()', true],
        [':limit', '$_GET[1]', true],
        ['collection', '{{ phpinfo() }}', true],
        ['collection', "x\" :where=\"system('id')", true],
        ['x-on:y', '@php(system(\'id\'))', true],
    ] as [$name, $value, $blade]) {
        ($this->send)(['type' => 'setAttribute', 'node' => $tag(), 'name' => $name, 'value' => $value, 'blade' => $blade]);

        expect(array_keys(array_diff_key(Compiled::islands(File::get($this->hero)), Compiled::islands($now))))->toBe([], "{$name}=\"{$value}\"");
        File::put($this->hero, $now);
    }
});

// --- Undo and redo --------------------------------------------------------------------

it('lets a change be undone and done again by writing the template as it was', function () {
    ($this->as)(Access::EDIT);
    $field = collect(($this->picked)(($this->node)('<h1>')))->first(fn (array $value) => $value['print'] !== null && str_contains($value['code'], 'cms_page()'));

    ($this->send)(['type' => 'insertAfter', 'node' => ($this->node)('<h1>'), 'blade' => $field['print']])->assertOk();
    $changed = File::get($this->hero);
    expect(($this->runsNew)())->not->toBe([]);

    // Undo: the file as it was, which runs less. Redo: the file as it was after, which is one it has been.
    putJson(SVE_HERO_API.'/source', ['version' => sha1($changed), 'source' => $this->original])->assertOk();
    putJson(SVE_HERO_API.'/source', ['version' => sha1($this->original), 'source' => $changed])->assertOk();
    expect(File::get($this->hero))->toBe($changed);

    // Not a text that only looks like one it has been.
    putJson(SVE_HERO_API.'/source', ['version' => sha1($changed), 'source' => $changed.'{{ phpinfo() }}'])->assertStatus(422);
    expect(File::get($this->hero))->toBe($changed);
});

// --- Those who may edit code ----------------------------------------------------------

it('lets someone who may edit code write any', function (string $code) {
    ($this->as)(Access::CODE);

    $status = ($this->send)(['type' => 'insertAfter', 'node' => ($this->node)('<h1>'), 'blade' => $code])->status();
    // Held to what holds for everyone, the syntax check and the tree, and to nothing more.
    expect($status === 200 ? ($this->runsNew)() : ['refused'])->not->toBe([]);

    putJson(SVE_HERO_API.'/source', ['version' => sha1(File::get($this->hero)), 'source' => $this->original."\n{{ phpinfo() }}\n"])->assertOk();
})->with([SVE_CODE['an echo'], SVE_CODE['a short @php'], SVE_CODE['a condition'], SVE_CODE['a component given code']]);

it('lets an editor insert the offered array-backed menu condition without adding arbitrary code', function () {
    ($this->as)(Access::EDIT);
    $node = ($this->node)('<section');
    $menu = collect(($this->picked)($node, true))->firstWhere('code', "cms_menu('main')");
    expect($menu)->not->toBeNull();
    ($this->send)(['type' => 'append', 'node' => $node, 'blade' => $menu['inserts'][1]['blade']])->assertOk();
    get('/')->assertOk();
});

it('refuses executable browser markup without code permission through inserts and source writes', function (string $payload) {
    ($this->as)(Access::EDIT);
    ($this->send)(['type' => 'insertAfter', 'node' => ($this->node)('<h1>'), 'blade' => $payload])
        ->assertStatus(422)->assertJsonPath('reason', 'rejected');
    putJson(SVE_HERO_API.'/source', ['version' => sha1($this->original), 'source' => $this->original.$payload])
        ->assertStatus(422)->assertJsonPath('reason', 'rejected');
    expect(File::get($this->hero))->toBe($this->original);
    get('/')->assertOk()->assertDontSee('window.__sveXss', false);
})->with([
    '<script>window.__sveXss=1</script>',
    '<img src=x onerror="window.__sveXss=1">',
    '<div onclick="window.__sveXss=1">Click</div>',
    '<a href="javascript:window.__sveXss=1">Click</a>',
    '<a href="java&#x09;script:window.__sveXss=1">Click</a>',
    '<iframe srcdoc="&lt;script>window.__sveXss=1&lt;/script>"></iframe>',
    '<svg onload="window.__sveXss=1"></svg>',
    "@{{ '<script>window.__sveXss=1</script>' }}",
    '<!--><img src=x onerror="window.__sveXss=1">',
    '@verbatim<script>window.__sveXss=1</script>@endverbatim',
]);

it('refuses browser code through attribute, tag, wrapper and raw echo operations', function (array $operation) {
    ($this->as)(Access::EDIT);
    ($this->send)($operation + ['node' => ($this->node)('<h1>')])->assertStatus(422);
    expect(File::get($this->hero))->toBe($this->original);
})->with([
    [['type' => 'setAttribute', 'name' => 'onerror', 'value' => 'alert(1)']],
    [['type' => 'setAttribute', 'name' => 'onclick', 'value' => 'alert(1)']],
    [['type' => 'setAttribute', 'name' => 'href', 'value' => 'JaVaScRiPt:alert(1)']],
    [['type' => 'setAttribute', 'name' => 'srcdoc', 'value' => '<script>alert(1)</script>']],
    [['type' => 'setTag', 'tag' => 'script']],
    [['type' => 'wrap', 'wrapper' => '<div onclick="alert(1)"></div>']],
    [['type' => 'setCode', 'code' => '<p>Raw markup</p>']],
]);

it('refuses a link whose address could turn into a script, however it is written', function (string $value, bool $blade = true) {
    // An echo that prints nothing on this page, and one that prints text an entry's editor typed.
    File::put($this->hero, $this->original = str_replace('<h1>', '<a href="/about">About</a> {{ $block->nothing }} <h1>', $this->original));
    ($this->as)(Access::EDIT);

    ($this->send)(['type' => 'setAttribute', 'node' => ($this->node)('<a href="/about"'), 'name' => 'href', 'value' => $value, 'blade' => $blade])
        ->assertStatus(422)->assertJsonPath('reason', 'rejected');
    expect(File::get($this->hero))->toBe($this->original);
})->with([
    'after an echo' => ['{{ $block->nothing }}javascript:alert(1)'],
    'after two echoes' => ['{{ $block->nothing }}{{ $block->nothing }}javascript:alert(1)'],
    'between echoes' => ['java{{ $block->nothing }}script:alert(1)'],
    'finished by an echo' => ['java{{ $block->heading }}'],
    'finished by an echo after the colon' => ['javascript:{{ $block->heading }}'],
    'split by a Blade comment' => ['java{{-- x --}}script:alert(1)'],
    'after a Blade comment' => ['{{-- x --}}javascript:alert(1)'],
    'spaces and an echo' => ["{{ \$block->nothing }} \t\njavascript:alert(1)"],
    'as an entity after an echo' => ['{{ $block->nothing }}&#106;avascript&colon;alert(1)'],
    // Browsers read a numbered entity without its ";", PHP does not.
    'as an entity without its end' => ['&#106avascript:alert(1)'],
    'as a hexadecimal entity without its end' => ['javascript&#x3Aalert(1)'],
    'another scheme' => ['{{ $block->nothing }}data:text/html,<b>x'],
    'a text typed in the CMS' => ['{{ $block->heading }}'],
    'a text typed in the CMS, and a path' => ['{{ $block->heading }}/about'],
]);

it('takes the addresses a link may have without code', function (string $value) {
    File::put($this->hero, str_replace('<h1>', '<a href="/about">About</a> <a href="{{ route(\'home\') }}">{{ $block->heading }}</a> <h1>', $this->original));
    ($this->as)(Access::EDIT);

    ($this->send)(['type' => 'setAttribute', 'node' => ($this->node)('<a href="/about"'), 'name' => 'href', 'value' => $value, 'blade' => true])->assertOk();
    expect(File::get($this->hero))->toContain('<a href="'.$value.'">About</a>');
})->with([
    '', '#top', '/about', 'about', '?q={{ $block->heading }}', '/search/{{ $block->heading }}', 'https://example.com/?a=1&amp;b=2',
    'mailto:{{ $block->heading }}', 'tel:+62123', '/a:b', 'https://example.com/{{ $block->heading }}#x',
    // An echo that starts an address in this template already.
    '{{ route(\'home\') }}', '{{ route(\'home\') }}#top', '{{ route(\'home\') }}/x?y={{ $block->heading }}',
]);

it('takes the fields that hold an address for a link, and no other text', function () {
    ($this->as)(Access::EDIT);
    File::put($this->hero, $this->original = str_replace('<h1>', '<a href="/about">About</a> <h1>', $this->original));
    $link = ($this->node)('<a href="/about"');
    $values = array_values(array_filter(($this->picked)($link), fn (array $value) => $value['expression'] !== null));
    $taken = [];
    foreach ($values as $value) {
        File::put($this->hero, $this->original);
        $response = ($this->send)(['type' => 'setAttribute', 'node' => $link, 'name' => 'href', 'value' => '{{ '.$value['expression'].' }}', 'blade' => true]);
        $response->status() === 200 ? $taken[] = $value['expression'] : $response->assertStatus(422);
    }

    expect($taken)->not->toBeEmpty()
        ->and(array_filter($taken, fn (string $code) => preg_match('/(?:url|Url)(?:\(|\'\]|$)/', $code) !== 1))->toBe([])
        ->and($taken)->not->toContain('$block->heading');
});

it('prints as HTML only what the CMS keeps as rich text', function () {
    ($this->as)(Access::EDIT);
    $echo = ($this->node)('{{ $block->heading }}');
    ($this->send)(['type' => 'setEchoRaw', 'node' => $echo, 'raw' => true])->assertStatus(422)->assertJsonPath('reason', 'rejected');
    expect(File::get($this->hero))->toBe($this->original);

    $tried = ['rich' => 0, 'plain' => 0];
    foreach (($this->picked)($echo) as $value) {
        if ($value['expression'] === null) {
            continue;
        }
        $rich = str_starts_with($value['print'], '{!!');
        File::put($this->hero, $this->original);
        ($this->send)(['type' => 'setExpression', 'node' => $echo, 'expression' => $value['expression']], ['type' => 'setEchoRaw', 'node' => $echo, 'raw' => true])->assertStatus($rich ? 200 : 422);
        $tried[$rich ? 'rich' : 'plain']++;
    }
    expect($tried['rich'])->toBeGreaterThan(0)->and($tried['plain'])->toBeGreaterThan(10);

    // Text from a field put into an echo that prints HTML already is the same thing.
    File::put($this->hero, $this->original = str_replace('{{ $block->heading }}', '{!! $block->body !!}', $this->original));
    ($this->send)(['type' => 'setExpression', 'node' => ($this->node)('{!! $block->body !!}'), 'expression' => '$block->heading'])->assertStatus(422);
    expect(File::get($this->hero))->toBe($this->original);
    // Back to text is always allowed.
    ($this->send)(['type' => 'setEchoRaw', 'node' => ($this->node)('{!! $block->body !!}'), 'raw' => false])->assertOk();
});

it('refuses to point the page\'s scripts elsewhere, or to turn data into a script', function (string $markup, array $operation) {
    File::put($this->hero, $this->original = str_replace('<h1>', $markup.'<h1>', $this->original));
    ($this->as)(Access::EDIT);
    ($this->send)($operation + ['node' => ($this->node)(substr($markup, 0, 5))])->assertStatus(422);
    expect(File::get($this->hero))->toBe($this->original);
})->with([
    'the base of every address' => ['<base href="/">', ['type' => 'setAttribute', 'name' => 'href', 'value' => 'https://example.org/']],
    'the type of a data block' => ['<script type="application/json">{"a":1}</script>', ['type' => 'removeAttribute', 'name' => 'type']],
    'the sandbox of a frame' => ['<iframe sandbox src="/about"></iframe>', ['type' => 'removeAttribute', 'name' => 'sandbox']],
]);

it('does not let an escaped literal become executable through a combined raw echo edit', function () {
    ($this->as)(Access::EDIT);
    $echo = ($this->node)('{{ $block->heading }}');
    ($this->send)(['type' => 'setExpression', 'node' => $echo, 'expression' => "'<img src=x onerror=alert(1)>'"], ['type' => 'setEchoRaw', 'node' => $echo, 'raw' => true])->assertStatus(422);
    expect(File::get($this->hero))->toBe($this->original);
});

it('keeps raw markup available to people with code permission', function () {
    ($this->as)(Access::CODE);
    ($this->send)(['type' => 'insertAfter', 'node' => ($this->node)('<h1>'), 'blade' => '<button onclick="alert(1)">Code</button>'])->assertOk();
    expect(File::get($this->hero))->toContain('onclick="alert(1)"');
});

it('keeps duplicate, move and delete available with only edit permission', function () {
    ($this->as)(Access::EDIT);
    ($this->send)(['type' => 'duplicate', 'node' => ($this->node)('<h1>')])->assertOk();
    ($this->send)(['type' => 'move', 'node' => ($this->node)('<h1>'), 'target' => ($this->node)('<section'), 'position' => 'inside'])->assertOk();
    ($this->send)(['type' => 'remove', 'node' => ($this->node)('<h1>')])->assertOk();
    expect(($this->runsNew)())->toBe([]);
});

it('refuses executable attributes forwarded through CMS components', function (string $name, string $value) {
    ($this->as)(Access::EDIT);
    $entry = collect(getJson('/admin/visual-editor/api/inserts')->json('inserts'))->first(fn (array $insert) => str_contains($insert['blade'], '<x-sunrice-cms::entries'));
    ($this->send)(['type' => 'insertAfter', 'node' => ($this->node)('<h1>'), 'blade' => $entry['blade']])->assertOk();
    $before = File::get($this->hero);
    ($this->send)(['type' => 'setAttribute', 'node' => ($this->node)('<x-sunrice-cms::entries'), 'name' => $name, 'value' => $value, 'blade' => true])->assertStatus(422);
    expect(File::get($this->hero))->toBe($before);
})->with([
    [':x-init', "'alert(1)'"],
    [':x-data', "'{init(){alert(1)}}'"],
    [':onclick', "'alert(1)'"],
    [':href', "'javascript:alert(1)'"],
    ['href', 'javascript:alert(1)'],
]);

it('allows offered siblings beside executable elements while refusing inserts inside them', function (string $type, string $markup, string $tag) {
    ($this->as)(Access::EDIT);
    $before = str_replace('<h1>', $markup.'<h1>', $this->original);
    File::put($this->hero, $before);
    $response = ($this->send)(['type' => $type, 'node' => ($this->node)('<'.$tag), 'blade' => '<p>Text</p>'])->assertOk();
    $written = File::get($this->hero);
    $inserted = Template::open($written)->find($response->json('focus'));
    expect($inserted?->parent?->name)->toBe('section');
    ($this->send)(['type' => 'append', 'node' => ($this->node)('<'.$tag), 'blade' => '<p>Text</p>'])->assertStatus(422);
    expect(File::get($this->hero))->toBe($written);
    if ($tag === 'svg') {
        ($this->send)(['type' => 'insertAfter', 'node' => ($this->node)('<path'), 'blade' => '<p>Text</p>'])->assertStatus(422);
        expect(File::get($this->hero))->toBe($written);
    }
})->with(['insertBefore', 'insertAfter'])->with([
    ['<svg><path d="M0 0"></path></svg>', 'svg'],
    ['<script>/* existing code */</script>', 'script'],
    ['<style>.existing { color: red; }</style>', 'style'],
    ['<iframe src="/about"></iframe>', 'iframe'],
]);

it('renders library button text without compiling it as Blade', function () {
    config(['sunrice-visual-editor.layout.inline' => true, 'sunrice-visual-editor.layout.library' => true]);
    $label = '{{ 9 * 9 }}<script>alert(1)</script>';
    $scope = new Scope('test', 'localhost', '/', 'show', 'en', 1, [], [], [], [], []);
    $render = app(LayoutRenderer::class)->render($scope, [[
        'id' => (string) Str::uuid(), 'type' => 'cta', 'version' => 1, 'spacing' => 'normal', 'children' => [], 'href' => '/visit', 'label' => $label,
    ]], []);
    expect($render['html'])->toContain(e($label))->not->toContain('<script>');
});

it('rejects active content before conversion to layout sections', function () {
    $parser = new FragmentImport;
    foreach (['<script/>', '<svg/>', '<form/>', '<iframe/>', '<template/>', '<img src="https://example.org/a"/>', '<p onclick="run()">Hi</p>', '<p>{{ phpinfo() }}</p>', '<p>&#64;php</p>', '<!DOCTYPE a><p>&file;</p>', '<p>broken'] as $fragment) {
        expect(fn () => $parser->convert($fragment, []))->toThrow(ValidationException::class);
    }
});

it('blocks executable or remote input in designer supplied sheets', function () {
    $parser = new FragmentImport;
    $html = '<link rel="stylesheet" href="theme.css"><p>Hi</p>';
    foreach (['@import "remote.css";', 'p{background:url(https://example.org)}', 'p{color:expression(run())}', 'p{color:{{ phpinfo() }}}', '</style><script/>', 'p{background:u\\72l(x)}'] as $css) {
        $body = json_encode(['html' => $html, 'files' => [['name' => 'theme.css', 'css' => $css]]], JSON_THROW_ON_ERROR);
        expect(fn () => $parser->convert($body, []))->toThrow(ValidationException::class);
    }
});
