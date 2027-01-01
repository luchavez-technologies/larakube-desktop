<?php

use App\Enums\RunKind;
use App\Enums\RunStatus;
use App\Models\Project;
use App\Models\Run;
use App\Models\Server;
use App\Models\ServerDomain;
use App\Services\FolderPicker;
use App\Services\LaraKube\LaravelOptions;
use App\Services\LaraKube\ProjectInspector;
use App\Services\LaraKube\ToolLocator;
use App\Services\TerminalLauncher;
use Illuminate\Process\PendingProcess;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Process;
use Inertia\Testing\AssertableInertia;
use Native\Desktop\Events\ChildProcess\ProcessExited;
use Native\Desktop\Facades\ChildProcess;

/**
 * A fake HOME holding a fake larakube and an app folder, so projects pass
 * the "inside your home folder" check.
 *
 * @return array{home: string, bin: string, app: string}
 */
function projectsSandbox(): array
{
    $home = storage_path('framework/testing/home-'.bin2hex(random_bytes(6)));
    $bin = "{$home}/bin";
    $app = "{$home}/code/shop";
    File::ensureDirectoryExists($bin);
    File::ensureDirectoryExists($app);
    File::put("{$bin}/larakube", "#!/bin/sh\n");
    chmod("{$bin}/larakube", 0755);
    $_SERVER['HOME'] = realpath($home);
    app()->instance(ToolLocator::class, new ToolLocator([$bin]));

    return ['home' => realpath($home), 'bin' => $bin, 'app' => realpath($app)];
}

function projectsPicker(?string $path): void
{
    app()->instance(FolderPicker::class, new class($path) extends FolderPicker
    {
        public function __construct(private ?string $path) {}

        public function pick(string $title, ?string $defaultPath = null): ?string
        {
            return $this->path;
        }
    });
}

function projectsStacks(): void
{
    Process::fake(['*cloud:stacks*' => Process::result(output: json_encode(['success' => true, 'stacks' => [
        ['name' => 'workshop-demo', 'provider' => 'gcp', 'kind' => 'vps', 'region' => 'asia-east1', 'ip' => '203.0.113.21', 'context' => 'larakube-203.0.113.21', 'account' => null, 'projectId' => null, 'status' => 'ready'],
    ]]))]);
}

test('adding a project takes a folder inside the home folder only', function () {
    $sandbox = projectsSandbox();

    projectsPicker('/etc');
    $this->post(route('projects.store'))->assertSessionHasErrors('path');
    expect(Project::count())->toBe(0);

    projectsPicker($sandbox['app']);
    $this->post(route('projects.store'))->assertRedirect(route('projects.show', Project::sole()));
    expect(Project::sole()->path)->toBe($sandbox['app']);

    File::deleteDirectory($sandbox['home']);
});

test('adding a project via json returns path and redirect without page reload', function () {
    $sandbox = projectsSandbox();

    // Cancelled
    projectsPicker(null);
    $this->postJson(route('projects.store'))
        ->assertOk()
        ->assertExactJson(['path' => null]);
    expect(Project::count())->toBe(0);

    // Outside home / system folder
    projectsPicker('/etc');
    $this->postJson(route('projects.store'))
        ->assertStatus(422)
        ->assertJson(['path' => null, 'error' => 'Choose a folder inside your home folder.']);
    expect(Project::count())->toBe(0);

    // Valid folder inside home
    projectsPicker($sandbox['app']);
    $response = $this->postJson(route('projects.store'));
    $project = Project::sole();
    $response->assertOk()
        ->assertExactJson([
            'path' => $sandbox['app'],
            'redirect' => route('projects.show', $project),
        ]);
    expect($project->path)->toBe($sandbox['app']);

    File::deleteDirectory($sandbox['home']);
});

test('a project page reads its framework, host and bound server from the .larakube files', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    projectsFrameworks();
    File::put("{$sandbox['app']}/.larakube.json", json_encode(['name' => 'shop', 'framework' => 'astro', 'environments' => ['production' => ['hosts' => ['web' => 'shop.example.com']]]]));
    File::put("{$sandbox['app']}/.larakube.local.json", json_encode(['environments' => ['production' => ['cloud' => ['ip' => '203.0.113.21']]]]));
    $project = Project::create(['path' => $sandbox['app']]);

    $this->get(route('projects.show', $project))
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->component('projects/show')
            ->where('project.framework', 'astro')
            ->where('project.webHost', 'shop.example.com')
            ->where('project.deployable', true)
            ->where('project.environments.production.serverName', 'workshop-demo')
            ->where('project.environments.production.serverProvider', 'gcp')
            ->where('readyServers.0.provider', 'gcp')
            ->where('server.name', 'workshop-demo'));

    File::deleteDirectory($sandbox['home']);
});

test('a project added via an existing folder, never initialized, reports itself as not initialized', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    projectsFrameworks();
    $project = Project::create(['path' => $sandbox['app']]);

    $this->get(route('projects.show', $project))
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->component('projects/show')
            ->where('project.initialized', false));

    File::deleteDirectory($sandbox['home']);
});

test('a project page reports whether its environment host falls under a zone ExternalDNS already manages', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    projectsFrameworks();
    File::put("{$sandbox['app']}/.larakube.json", json_encode(['name' => 'docs', 'framework' => 'astro', 'environments' => ['production' => ['hosts' => ['web' => 'docs.larakube.app']]]]));
    File::put("{$sandbox['app']}/.larakube.local.json", json_encode(['environments' => ['production' => ['cloud' => ['ip' => '203.0.113.21', 'context' => 'larakube-203.0.113.21']]]]));
    $project = Project::create(['path' => $sandbox['app']]);

    $server = Server::create([
        'name' => 'workshop-demo',
        'role' => 'deploy',
        'provider' => 'gcp',
        'kind' => 'vps',
        'context' => 'larakube-203.0.113.21',
        'status' => 'ready',
        // Already "fresh" so DomainCatalog reads these seeded rows directly
        // instead of dispatching SyncServerDomainsJob (QUEUE_CONNECTION=sync
        // in tests, which would run it inline against a real, unfaked CLI
        // call and delete these rows as stale).
        'domains_sync_status' => 'fresh',
        'domains_last_synced_at' => now(),
    ]);

    ServerDomain::create([
        'server_id' => $server->id,
        'domain' => 'larakube.app',
        'external_dns' => true,
        'dns_provider' => 'cloudflare',
        'tls' => true,
        'in_use' => true,
    ]);

    $this->get(route('projects.show', $project))
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->component('projects/show')
            ->loadDeferredProps(fn (AssertableInertia $page) => $page
                ->has('domains.production', 1)
                ->where('domains.production.0.domain', 'larakube.app')
                ->where('domains.production.0.externalDns', true)));

    File::deleteDirectory($sandbox['home']);
});

test('set up, address and deploy run the CLI inside the project folder', function () {
    $sandbox = projectsSandbox();
    projectsFrameworks();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();

    $this->post(route('projects.init', $project), ['framework' => 'rails'])->assertSessionHasErrors('framework');
    $this->post(route('projects.init', $project), ['framework' => 'vite'])->assertRedirect();
    $this->post(route('projects.host', $project), ['host' => 'https://shop.example.com'])->assertSessionHasErrors('host');
    $this->post(route('projects.host', $project), ['host' => 'shop.example.com'])->assertRedirect();
    $this->post(route('projects.deploy', $project))->assertRedirect();

    $bin = "{$sandbox['bin']}/larakube";
    foreach ([
        ['init', '--framework=vite', '--fast'],
        ['cloud:configure', 'production', '--only=hosts', '--web-host=shop.example.com'],
        ['cloud:deploy', 'production'],
    ] as $arguments) {
        $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [$bin, ...$arguments, '--no-interaction'] && $cwd === $sandbox['app']);
    }

    expect(Run::pluck('kind')->all())->toBe([RunKind::InitProject, RunKind::ConfigureHost, RunKind::DeployApp])
        ->and(Run::first()->subject)->toBe("project:{$project->id}");

    File::deleteDirectory($sandbox['home']);
});

test('multi-environment server linking, host configuration, and deployment', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();

    $this->post(route('projects.link', $project), ['server' => 'workshop-demo', 'environment' => 'staging', 'web_host' => 'staging.example.com'])->assertRedirect();
    $this->post(route('projects.host', $project), ['host' => 'staging.example.com', 'environment' => 'staging'])->assertRedirect();
    $this->post(route('projects.deploy', $project), ['environment' => 'staging'])->assertRedirect();

    $bin = "{$sandbox['bin']}/larakube";
    foreach ([
        ['cloud:configure', 'staging', '--only=target', '--context=larakube-203.0.113.21', '--rebind', '--web-host=staging.example.com', '--web-hosts='],
        ['cloud:configure', 'staging', '--only=hosts', '--web-host=staging.example.com'],
        ['cloud:deploy', 'staging'],
    ] as $arguments) {
        $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [$bin, ...$arguments, '--no-interaction'] && $cwd === $sandbox['app']);
    }

    expect(Run::where('subject', "project:{$project->id}")->get()->pluck('meta.environment')->all())
        ->toBe(['staging', 'staging', 'staging']);

    $this->get(route('projects.show', $project))
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->component('projects/show')
            ->has('runs', 3)
            ->where('runs.0.environment', 'staging')
        );

    File::deleteDirectory($sandbox['home']);
});

test('creating a server for a project binds its production environment', function () {
    $sandbox = projectsSandbox();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();

    $this->post(route('servers.store'), ['provider' => 'do', 'stack_name' => 'shop-server', 'region' => 'sgp1', 'size' => 's-1vcpu-2gb', 'api_token' => 't', 'project_id' => $project->id])
        ->assertRedirect();

    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => end($cmd) === '--no-interaction'
        && $cmd[count($cmd) - 2] === 'production'
        && $cwd === $sandbox['app']);

    File::deleteDirectory($sandbox['home']);
});

test('framework detection preselects the right deployable framework', function (array $files, ?string $expected) {
    $sandbox = projectsSandbox();
    foreach ($files as $name => $contents) {
        File::put("{$sandbox['app']}/{$name}", $contents);
    }

    expect(app(ProjectInspector::class)->detect($sandbox['app']))->toBe($expected);

    File::deleteDirectory($sandbox['home']);
})->with([
    'laravel' => [['artisan' => '', 'composer.json' => '{"require":{"laravel/framework":"^13"}}'], 'laravel'],
    'statamic' => [['artisan' => '', 'composer.json' => '{"require":{"statamic/cms":"^6"}}'], 'statamic'],
    'wordpress' => [['wp-config-sample.php' => ''], 'wordpress'],
    'nextjs' => [['package.json' => '{"dependencies":{"next":"16"}}'], 'nextjs'],
    'docusaurus' => [['package.json' => '{"dependencies":{"@docusaurus/core":"3"}}'], 'docusaurus'],
    'astro' => [['package.json' => '{"dependencies":{"astro":"5"}}'], 'astro'],
    'vite' => [['package.json' => '{"devDependencies":{"vite":"8"}}'], 'vite'],
    'unknown' => [['README.md' => ''], null],
]);

test('a new project runs its framework\'s scaffolder in the chosen folder', function (string $framework, array $answers, array $arguments) {
    $sandbox = projectsSandbox();
    $parent = dirname($sandbox['app']);
    projectsFrameworks();
    $fake = ChildProcess::fake();

    $this->post(route('projects.scaffold'), ['framework' => $framework, 'parent' => $parent, 'answers' => ['name' => 'blog'] + $answers])->assertRedirect();

    $bin = "{$sandbox['bin']}/larakube";
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [$bin, ...$arguments, '--no-interaction'] && $cwd === $parent);

    $project = Project::sole();
    expect($project->path)->toBe("{$parent}/blog")
        ->and(Run::sole()->kind)->toBe(RunKind::NewProject)
        ->and(Run::sole()->meta)->toBe(['project' => (string) $project->id, 'arguments' => json_encode($arguments), 'cwd' => $parent]);

    File::deleteDirectory($sandbox['home']);
})->with([
    'vite' => ['vite', ['template' => 'react-ts'], ['vite:new', 'blog', '--fast', '--template=react-ts']],
    'astro' => ['astro', [], ['astro:new', 'blog', '--fast']],
]);

test('a new project refuses bad names, taken folders and folders outside home', function () {
    $sandbox = projectsSandbox();
    $parent = dirname($sandbox['app']);
    projectsFrameworks();
    ChildProcess::fake();
    $answers = fn (string $name): array => ['name' => $name, 'template' => 'react-ts'];

    $this->post(route('projects.scaffold'), ['framework' => 'vite', 'parent' => $parent, 'answers' => $answers('My App')])->assertSessionHasErrors('answers.name');
    $this->post(route('projects.scaffold'), ['framework' => 'vite', 'parent' => $parent, 'answers' => $answers('console')])->assertSessionHasErrors('answers.name');
    $this->post(route('projects.scaffold'), ['framework' => 'vite', 'parent' => $parent, 'answers' => $answers('shop')])->assertSessionHasErrors('answers.name');
    $this->post(route('projects.scaffold'), ['framework' => 'rails', 'parent' => $parent, 'answers' => $answers('blog')])->assertSessionHasErrors('framework');
    $this->post(route('projects.scaffold'), ['framework' => 'vite', 'parent' => '/tmp', 'answers' => $answers('blog')])->assertSessionHasErrors('parent');

    expect(Project::count())->toBe(0)->and(Run::count())->toBe(0);

    File::deleteDirectory($sandbox['home']);
});

test('choosing where to create a project keeps what was typed', function () {
    $sandbox = projectsSandbox();
    $parent = dirname($sandbox['app']);

    projectsPicker($parent);
    $this->post(route('projects.choose-folder'), ['name' => 'blog', 'framework' => 'astro'])
        ->assertRedirect(route('projects.create', ['name' => 'blog', 'framework' => 'astro', 'parent' => $parent]));

    projectsPicker('/etc');
    $this->post(route('projects.choose-folder'), ['name' => 'blog'])->assertSessionHasErrors('parent');

    projectsFrameworks();
    $this->get(route('projects.create', ['parent' => $parent, 'name' => 'blog', 'framework' => 'astro']))
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->component('projects/create')
            ->where('parent', $parent)
            ->where('name', 'blog')
            ->where('framework', 'astro'));

    File::deleteDirectory($sandbox['home']);
});

test('choosing where to create a project via json returns path without redirect', function () {
    $sandbox = projectsSandbox();
    $parent = dirname($sandbox['app']);

    projectsPicker($parent);
    $response = $this->postJson(route('projects.choose-folder'), [
        'name' => 'blog',
        'framework' => 'astro',
        'parent' => $parent,
    ]);

    $response->assertOk()
        ->assertExactJson(['path' => $parent]);

    // When cancelled
    projectsPicker(null);
    $this->postJson(route('projects.choose-folder'), [
        'name' => 'blog',
        'framework' => 'astro',
    ])->assertOk()->assertExactJson(['path' => null]);

    // When choosing a system folder outside home
    projectsPicker('/etc');
    $this->postJson(route('projects.choose-folder'), [
        'name' => 'blog',
        'framework' => 'astro',
    ])->assertStatus(422)->assertJson(['path' => null, 'error' => 'Choose a folder inside your home folder.']);

    File::deleteDirectory($sandbox['home']);
});

/**
 * What `new:frameworks --json` sends: a trimmed catalog with the shapes the form depends on.
 */
function projectsFrameworks(bool $available = true): void
{
    $option = fn (string $value, array $unavailableWith = []): array => ['value' => $value, 'label' => ucfirst($value), 'flag' => "--{$value}", 'unavailableWith' => $unavailableWith];
    $name = ['key' => 'name', 'type' => 'text', 'label' => 'App name', 'description' => 'Lowercase letters, numbers and dashes.', 'required' => true, 'arg' => 'positional', 'pattern' => '^[a-z][a-z0-9]*(-[a-z0-9]+)*$', 'maxLength' => 50, 'reserved' => ['console'], 'group' => 'essential'];
    $email = ['key' => 'email', 'type' => 'text', 'label' => 'Your email', 'required' => true, 'flag' => '--email=', 'format' => 'email', 'group' => 'essential'];
    $select = fn (string $key, string $label, array $options, array $extra = []): array => array_replace(['key' => $key, 'type' => 'select', 'label' => $label, 'required' => true, 'multiple' => false, 'nullable' => false, 'default' => null, 'options' => $options, 'group' => 'advanced'], $extra);
    $framework = fn (string $slug, string $label, string $category, array $fields, array $extra = []): array => array_replace(['slug' => $slug, 'label' => $label, 'description' => "{$label} app", 'category' => $category, 'tech' => 'PHP', 'logo' => $slug, 'deployable' => true, 'hidden' => false, 'comingSoon' => false, 'command' => "{$slug}:new", 'args' => ['--fast'], 'fields' => $fields], $extra);

    $optOut = ['key' => 'selfContained', 'type' => 'confirm', 'role' => 'commons-opt-out', 'label' => 'Keep this app self-contained', 'required' => false, 'default' => false, 'flag' => '--no-plex', 'group' => 'essential'];
    $laravel = $framework('laravel', 'Laravel', 'fullstack', [
        $name, $email,
        $select('server', 'Server variation', [$option('fpm-nginx'), $option('frankenphp')], ['default' => 'frankenphp', 'suggested' => 'fpm-nginx', 'implies' => ['frankenphp' => ['features' => 'octane']]]),
        $select('frontend', 'Frontend stack', [$option('react'), $option('vue')], ['required' => false, 'nullable' => true, 'suggested' => 'react', 'group' => 'essential']),
        ['key' => 'features', 'type' => 'multiselect', 'label' => 'Laravel features', 'required' => false, 'multiple' => true, 'nullable' => false, 'default' => null, 'options' => [$option('queues'), $option('horizon'), $option('scout'), $option('octane', ['frankenphp'])], 'conflicts' => [['horizon', 'queues']], 'group' => 'advanced'],
        $select('search', 'Search driver for Scout', [$option('meilisearch')], ['default' => 'meilisearch', 'visibleWhen' => ['features' => 'scout'], 'requiresFeature' => 'scout']),
        $select('database', 'Database', [$option('mysql') + ['commons' => 'mysql'], $option('postgres') + ['commons' => 'postgres'], $option('sqlite', ['frankenphp'])], ['default' => 'mysql', 'suggested' => 'postgres', 'group' => 'essential']),
        $optOut,
    ], ['command' => 'new', 'initEmail' => true]);
    $statamic = $framework('statamic', 'Statamic', 'cms', [$name, $email, $select('content', 'Where content lives', [['value' => 'database', 'label' => 'Database'], ['value' => 'files', 'label' => 'Files']], ['default' => 'database', 'flag' => '--content='])], ['args' => ['--fast', '--no-plex'], 'initEmail' => true]);
    $vite = $framework('vite', 'Vite', 'frontend', [$name, $select('template', 'Template', [['value' => 'react-ts', 'label' => 'React'], ['value' => 'vue-ts', 'label' => 'Vue']], ['default' => 'react-ts', 'flag' => '--template=', 'group' => 'essential']), ['key' => 'typescript', 'type' => 'confirm', 'label' => 'Use TypeScript', 'required' => false, 'default' => true, 'flag' => '--typescript', 'group' => 'essential']]);
    $astro = $framework('astro', 'Astro', 'frontend', [$name]);
    $wordpress = $framework('wordpress', 'WordPress', 'cms', [$name], ['hidden' => true]);
    $emdash = $framework('emdash', 'Emdash', 'cms', [$name], ['comingSoon' => true]);

    Process::fake(['*new:frameworks*' => $available
        ? Process::result(output: json_encode(['success' => true, 'categories' => [['id' => 'fullstack', 'label' => 'Full Stack'], ['id' => 'cms', 'label' => 'CMS'], ['id' => 'frontend', 'label' => 'Frontend']], 'frameworks' => [$laravel, $statamic, $vite, $astro, $wordpress, $emdash]]))
        : Process::result(errorOutput: 'Command "new:frameworks" is not defined.', exitCode: 1)]);
}

test('the New project page lists what the CLI offers, minus what it hides', function () {
    $sandbox = projectsSandbox();
    projectsFrameworks();

    $this->get(route('projects.create', ['framework' => 'wordpress']))
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->component('projects/create')
            ->where('framework', 'laravel')
            ->loadDeferredProps(fn (AssertableInertia $page) => $page
                ->has('catalog.frameworks', 5)
                ->has('catalog.categories', 3)
                ->where('catalog.frameworks.0.slug', 'laravel')));

    File::deleteDirectory($sandbox['home']);
});

test('the Laravel form starts from what the CLI suggests, not its --fast defaults', function () {
    projectsSandbox();
    projectsFrameworks();

    $questions = collect(app(LaravelOptions::class)->questions())->keyBy('key');

    expect($questions['server']['default'])->toBe('fpm-nginx')
        ->and($questions['database']['default'])->toBe('postgres')
        ->and($questions['frontend']['default'])->toBe('react')
        ->and($questions['features']['default'])->toBeNull()
        ->and($questions->has('name'))->toBeFalse();
});

test('a new Laravel app turns the form answers into new flags', function () {
    $sandbox = projectsSandbox();
    $parent = dirname($sandbox['app']);
    projectsFrameworks();
    $fake = ChildProcess::fake();

    $this->post(route('projects.scaffold'), [
        'framework' => 'laravel', 'parent' => $parent,
        'answers' => ['name' => 'blog', 'email' => 'dev@example.com', 'server' => 'fpm-nginx', 'frontend' => 'react', 'features' => ['queues', 'octane'], 'database' => 'postgres'],
    ])->assertRedirect();

    $bin = "{$sandbox['bin']}/larakube";
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'new', 'blog', '--fast', '--email=dev@example.com', '--fpm-nginx', '--react', '--queues', '--octane', '--postgres', '--no-interaction',
    ] && $cwd === $parent);

    File::deleteDirectory($sandbox['home']);
});

test('any framework is created from its own schema: its command, fixed arguments and flags', function () {
    $sandbox = projectsSandbox();
    $parent = dirname($sandbox['app']);
    projectsFrameworks();
    $fake = ChildProcess::fake();

    $this->post(route('projects.scaffold'), ['framework' => 'statamic', 'parent' => $parent, 'answers' => ['name' => 'site', 'email' => 'dev@example.com', 'content' => 'files']])->assertRedirect();
    $this->post(route('projects.scaffold'), ['framework' => 'vite', 'parent' => $parent, 'answers' => ['name' => 'spa', 'template' => 'vue-ts', 'typescript' => true]])->assertRedirect();

    $bin = "{$sandbox['bin']}/larakube";
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [$bin, 'statamic:new', 'site', '--fast', '--no-plex', '--email=dev@example.com', '--content=files', '--no-interaction']);
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [$bin, 'vite:new', 'spa', '--fast', '--template=vue-ts', '--typescript', '--no-interaction']);

    File::deleteDirectory($sandbox['home']);
});

test('a new app refuses answers the CLI would not offer', function (array $overrides, string $error) {
    $sandbox = projectsSandbox();
    projectsFrameworks();
    ChildProcess::fake();

    $this->post(route('projects.scaffold'), array_replace_recursive([
        'framework' => 'laravel', 'parent' => dirname($sandbox['app']),
        'answers' => ['name' => 'blog', 'email' => 'dev@example.com', 'server' => 'frankenphp', 'frontend' => null, 'features' => [], 'database' => 'mysql'],
    ], $overrides))->assertSessionHasErrors($error);

    expect(Run::count())->toBe(0)->and(Project::count())->toBe(0);

    File::deleteDirectory($sandbox['home']);
})->with([
    'SQLite on FrankenPHP' => [['answers' => ['database' => 'sqlite']], 'answers.database'],
    'Octane named on FrankenPHP' => [['answers' => ['features' => ['octane']]], 'answers.features'],
    'Horizon with Queues' => [['answers' => ['features' => ['horizon', 'queues']]], 'answers.features'],
    'no database' => [['answers' => ['database' => null]], 'answers.database'],
    'no email' => [['answers' => ['email' => '']], 'answers.email'],
    'a bad email' => [['answers' => ['email' => 'nope']], 'answers.email'],
    'a bad name' => [['answers' => ['name' => 'My App']], 'answers.name'],
    'the reserved name' => [['answers' => ['name' => 'console']], 'answers.name'],
]);

test('a new app needs a LaraKube CLI that lists its frameworks, and never a hidden one', function (string $framework, bool $available) {
    $sandbox = projectsSandbox();
    projectsFrameworks($available);
    ChildProcess::fake();

    $this->post(route('projects.scaffold'), ['framework' => $framework, 'parent' => dirname($sandbox['app']), 'answers' => ['name' => 'blog', 'email' => 'dev@example.com']])
        ->assertSessionHasErrors('framework');

    expect(Run::count())->toBe(0);

    File::deleteDirectory($sandbox['home']);
})->with([
    'an old CLI' => ['laravel', false],
    'a hidden framework' => ['wordpress', true],
    'an unknown framework' => ['cobol', true],
]);

test('a new project can go straight into the home folder, the form\'s default', function () {
    $sandbox = projectsSandbox();
    $fake = ChildProcess::fake();

    projectsFrameworks();
    $this->post(route('projects.scaffold'), ['framework' => 'vite', 'parent' => $sandbox['home'], 'answers' => ['name' => 'blog', 'template' => 'react-ts']])->assertRedirect();

    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => $cwd === $sandbox['home']);
    expect(Project::sole()->path)->toBe("{$sandbox['home']}/blog");

    // Adding the home folder itself as a project is still refused.
    projectsPicker($sandbox['home']);
    $this->post(route('projects.store'))->assertSessionHasErrors('path');

    File::deleteDirectory($sandbox['home']);
});

/**
 * A create run that ended with $status, for a project whose folder was never made.
 *
 * @param  array<string, string>|null  $meta
 */
function projectsFailedScaffold(string $parent, RunStatus $status = RunStatus::Failed, ?array $meta = null): Project
{
    $project = Project::create(['path' => "{$parent}/blog"]);
    Run::create([
        'label' => 'Create Vite app blog', 'kind' => RunKind::NewProject, 'subject' => "project:{$project->id}", 'status' => $status, 'command' => ['larakube'],
        'meta' => $meta ?? ['project' => (string) $project->id, 'arguments' => json_encode(['vite:new', 'blog', '--fast']), 'cwd' => $parent],
    ]);

    return $project;
}

test('a failed create shows as such on the list and can be tried again with the same answers', function () {
    $sandbox = projectsSandbox();
    $parent = dirname($sandbox['app']);
    $project = projectsFailedScaffold($parent);
    $fake = ChildProcess::fake();

    $this->get(route('projects.index'))
        ->assertInertia(fn (AssertableInertia $page) => $page->where('projects.0.scaffoldStatus', RunStatus::Failed->value)->where('projects.0.exists', false));

    $this->post(route('projects.retry', $project))->assertRedirect();

    $bin = "{$sandbox['bin']}/larakube";
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [$bin, 'vite:new', 'blog', '--fast', '--no-interaction'] && $cwd === $parent);
    expect(Run::query()->latest('id')->first()->status)->toBe(RunStatus::Running);

    File::deleteDirectory($sandbox['home']);
});

test('a create is not retried while running, once its folder exists, or without a record of what it ran', function (Closure $arrange) {
    $sandbox = projectsSandbox();
    $project = $arrange(dirname($sandbox['app']));
    ChildProcess::fake();

    $this->post(route('projects.retry', $project))->assertNotFound();

    File::deleteDirectory($sandbox['home']);
})->with([
    'still running' => [fn (string $parent): Project => projectsFailedScaffold($parent, RunStatus::Running)],
    'folder exists' => [function (string $parent): Project {
        File::ensureDirectoryExists("{$parent}/blog");

        return projectsFailedScaffold($parent);
    }],
    'nothing recorded' => [fn (string $parent): Project => projectsFailedScaffold($parent, meta: ['project' => '1'])],
]);

test('setting up a PHP app passes the email, and Laravel also its options minus the detected frontend', function () {
    $sandbox = projectsSandbox();
    projectsFrameworks();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();

    $this->post(route('projects.init', $project), ['framework' => 'statamic'])->assertSessionHasErrors('email');

    $this->post(route('projects.init', $project), ['framework' => 'statamic', 'email' => 'dev@example.com'])->assertRedirect();
    $this->post(route('projects.init', $project), [
        'framework' => 'laravel', 'email' => 'dev@example.com',
        'laravel' => ['server' => 'fpm-nginx', 'frontend' => 'vue', 'features' => [], 'database' => 'postgres'],
    ])->assertRedirect();

    $bin = "{$sandbox['bin']}/larakube";
    foreach ([
        ['init', '--framework=statamic', '--fast', '--email=dev@example.com'],
        ['init', '--framework=laravel', '--fast', '--email=dev@example.com', '--fpm-nginx', '--postgres'],
    ] as $arguments) {
        $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [$bin, ...$arguments, '--no-interaction']);
    }

    File::deleteDirectory($sandbox['home']);
});

test('a blueprint with no framework reads as Laravel, as the LaraKube CLI does', function () {
    $sandbox = projectsSandbox();
    projectsFrameworks();
    File::put("{$sandbox['app']}/.larakube.json", json_encode(['name' => 'shop', 'framework' => null, 'blueprints' => ['laravel']]));

    expect(app(ProjectInspector::class)->inspect($sandbox['app']))
        ->framework->toBe('laravel')
        ->deployable->toBeTrue();

    File::deleteDirectory($sandbox['home']);
});

test('the reserved publish environment is not one of the project environments', function () {
    $sandbox = projectsSandbox();
    projectsFrameworks();
    File::put("{$sandbox['app']}/.larakube.json", json_encode(['name' => 'shop', 'framework' => 'laravel', 'environments' => ['local' => [], 'staging' => [], 'publish' => ['replicas' => ['web' => 2]]]]));

    expect(array_keys(app(ProjectInspector::class)->inspect($sandbox['app'])['environments']))->toBe(['local', 'staging']);

    File::deleteDirectory($sandbox['home']);
});

test('project inspector resolves global tld from GlobalSettings when no local override is set', function () {
    $sandbox = projectsSandbox();
    projectsFrameworks();

    File::ensureDirectoryExists("{$sandbox['home']}/.larakube");
    File::put("{$sandbox['home']}/.larakube/config.json", json_encode(['localTld' => 'internal']));

    File::put("{$sandbox['app']}/.larakube.json", json_encode(['name' => 'shop', 'framework' => 'vite']));

    $inspection = app(ProjectInspector::class)->inspect($sandbox['app']);

    expect($inspection['localTld'])->toBeNull()
        ->and($inspection['globalTld'])->toBe('internal')
        ->and($inspection['effectiveTld'])->toBe('internal')
        ->and($inspection['environments']['local']['webHost'])->toBe('shop.internal');

    File::deleteDirectory($sandbox['home']);
});

test('linking a ready server creates the production environment on it, with no prompts', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();

    $this->post(route('projects.link', $project), ['server' => 'not-a-server', 'web_host' => 'shop.example.com'])->assertSessionHasErrors('server');
    $this->post(route('projects.link', $project), ['server' => 'workshop-demo'])->assertSessionHasErrors('web_host');
    $this->post(route('projects.link', $project), ['server' => 'workshop-demo', 'web_host' => 'shop.example.com'])->assertRedirect();

    $bin = "{$sandbox['bin']}/larakube";
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'cloud:configure', 'production', '--only=target', '--context=larakube-203.0.113.21', '--rebind', '--web-host=shop.example.com', '--web-hosts=', '--no-interaction',
    ] && $cwd === $sandbox['app']);
    expect(Run::sole()->kind)->toBe(RunKind::LinkServer);

    File::deleteDirectory($sandbox['home']);
});

test('project lifecycle commands dispatch correctly for local and custom environments', function () {
    $sandbox = projectsSandbox();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();
    $bin = "{$sandbox['bin']}/larakube";

    $this->post(route('projects.up', $project))->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'up', 'local', '--no-console', '--no-test', '--no-interaction',
    ] && $cwd === $sandbox['app']);

    $this->post(route('projects.heal', $project))->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'heal', '--force', '--prune', '--no-interaction',
    ] && $cwd === $sandbox['app']);

    $this->post(route('projects.down', $project))->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'down', 'local', '--force', '--no-interaction',
    ] && $cwd === $sandbox['app']);

    $this->post(route('projects.start', $project))->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'start', 'local', '--no-interaction',
    ] && $cwd === $sandbox['app']);

    $this->post(route('projects.stop', $project))->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'stop', 'local', '--no-interaction',
    ] && $cwd === $sandbox['app']);

    File::deleteDirectory($sandbox['home']);
});

test('tld endpoint can pin and clear project localTld in blueprint', function () {
    $sandbox = projectsSandbox();
    $project = Project::create(['path' => $sandbox['app']]);
    File::put("{$sandbox['app']}/.larakube.json", json_encode(['name' => 'shop', 'localTld' => null]));

    $this->post(route('projects.tld', $project), ['tld' => 'test'])->assertRedirect();
    $saved = json_decode((string) file_get_contents("{$sandbox['app']}/.larakube.json"), true);
    expect($saved['localTld'])->toBe('test');

    $this->post(route('projects.tld', $project), ['tld' => ''])->assertRedirect();
    $cleared = json_decode((string) file_get_contents("{$sandbox['app']}/.larakube.json"), true);
    expect($cleared['localTld'])->toBeNull();

    File::deleteDirectory($sandbox['home']);
});

test('removing an environment dispatches env:remove --force and never touches local', function () {
    $sandbox = projectsSandbox();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();

    $this->post(route('projects.removeEnvironment', $project), ['environment' => 'local'])
        ->assertSessionHasErrors('environment');

    $this->post(route('projects.removeEnvironment', $project), ['environment' => 'production'])
        ->assertRedirect();

    $bin = "{$sandbox['bin']}/larakube";
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'env:remove', 'production', '--force', '--no-interaction',
    ] && $cwd === $sandbox['app']);
    expect(Run::sole()->kind)->toBe(RunKind::RemoveEnvironment);

    File::deleteDirectory($sandbox['home']);
});

test('deleting an environment completely dispatches env:destroy --force and never touches local', function () {
    $sandbox = projectsSandbox();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();

    $this->post(route('projects.destroyEnvironment', $project), ['environment' => 'local'])
        ->assertSessionHasErrors('environment');

    $this->post(route('projects.destroyEnvironment', $project), ['environment' => 'staging'])
        ->assertRedirect();

    $bin = "{$sandbox['bin']}/larakube";
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'env:destroy', 'staging', '--force', '--no-interaction',
    ] && $cwd === $sandbox['app']);
    expect(Run::sole()->kind)->toBe(RunKind::DestroyEnvironment);

    File::deleteDirectory($sandbox['home']);
});

test('linking a server supports custom environments like staging', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();

    $this->post(route('projects.link', $project), [
        'server' => 'workshop-demo',
        'environment' => 'staging',
        'web_host' => 'staging.example.com',
    ])->assertRedirect();

    $bin = "{$sandbox['bin']}/larakube";
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'cloud:configure', 'staging', '--only=target', '--context=larakube-203.0.113.21', '--rebind', '--web-host=staging.example.com', '--web-hosts=', '--no-interaction',
    ] && $cwd === $sandbox['app']);

    File::deleteDirectory($sandbox['home']);
});

test('a coming soon framework cannot be scaffolded', function () {
    $sandbox = projectsSandbox();
    projectsFrameworks();
    ChildProcess::fake();

    $this->post(route('projects.scaffold'), ['framework' => 'emdash', 'parent' => dirname($sandbox['app']), 'answers' => ['name' => 'my-emdash-blog']])->assertSessionHasErrors('framework');

    expect(Run::count())->toBe(0);

    File::deleteDirectory($sandbox['home']);
});

test('purging a project deletes its data, so its name has to be typed back', function () {
    $sandbox = projectsSandbox();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();
    $bin = "{$sandbox['bin']}/larakube";
    $name = basename($sandbox['app']);

    $this->post(route('projects.down', $project), ['purge' => true])->assertSessionHasErrors('confirm');
    $this->post(route('projects.down', $project), ['purge' => true, 'confirm' => 'wrong'])->assertSessionHasErrors('confirm');
    expect(Run::count())->toBe(0);

    $this->post(route('projects.down', $project), ['purge' => true, 'confirm' => $name])->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'down', 'local', '--force', '--full', '--no-interaction',
    ]);

    File::deleteDirectory($sandbox['home']);
});

test('purging every local project needs "purge all" typed', function () {
    $sandbox = projectsSandbox();
    Project::create(['path' => $sandbox['app']]);
    ChildProcess::fake();

    $this->post(route('projects.down-all'), ['purge' => true])->assertSessionHasErrors('confirm');
    expect(Run::count())->toBe(0);

    File::deleteDirectory($sandbox['home']);
});

test('a new Laravel app joins the Commons unless the form says it is self-contained', function (bool $selfContained) {
    $sandbox = projectsSandbox();
    projectsFrameworks();
    $fake = ChildProcess::fake();

    $this->post(route('projects.scaffold'), [
        'framework' => 'laravel', 'parent' => dirname($sandbox['app']),
        'answers' => ['name' => 'blog', 'email' => 'dev@example.com', 'server' => 'fpm-nginx', 'frontend' => null, 'features' => [], 'database' => 'postgres', 'selfContained' => $selfContained],
    ])->assertRedirect();

    $bin = "{$sandbox['bin']}/larakube";
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'new', 'blog', '--fast', '--email=dev@example.com', '--fpm-nginx', '--postgres', ...($selfContained ? ['--no-plex'] : []), '--no-interaction',
    ]);

    File::deleteDirectory($sandbox['home']);
})->with([[false], [true]]);

test('the New project page reports the local Commons so the form can say what it will start', function () {
    $sandbox = projectsSandbox();
    File::put("{$sandbox['bin']}/kubectl", "#!/bin/sh\n");
    chmod("{$sandbox['bin']}/kubectl", 0755);
    projectsFrameworks();
    Process::fake([
        '*current-context*' => Process::result(output: "orbstack\n"),
        '*cluster-info*' => Process::result(output: 'ok'),
        '*plex:show*' => Process::result(output: json_encode([
            'initialized' => true,
            'context' => 'orbstack',
            'services' => ['postgres' => ['enabled' => true], 'redis' => ['enabled' => false]],
            'tenants' => ['tool' => [], 'project' => [], 'custom' => []],
        ])),
        '*new:frameworks*' => Process::result(output: json_encode(['success' => true, 'categories' => [], 'frameworks' => []])),
    ]);

    $this->get(route('projects.create'))
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->loadDeferredProps(fn (AssertableInertia $page) => $page
                ->where('commons.context', 'orbstack')
                ->where('commons.initialized', true)
                ->where('commons.services.postgres.enabled', true)
                ->where('commons.services.redis.enabled', false)));

    File::deleteDirectory($sandbox['home']);
});

function projectsBackingFake(): void
{
    Process::fake(['*services:show*' => fn ($process) => Process::result(output: json_encode(['success' => true, 'commons' => true, 'services' => [
        ['kind' => 'database', 'label' => 'Database', 'driver' => 'postgres', 'name' => 'PostgreSQL', 'mode' => 'commons', 'details' => [['label' => 'Username', 'value' => 'blog_local', 'secret' => false], ['label' => 'Password', 'value' => str_contains(is_array($process->command) ? implode(' ', $process->command) : (string) $process->command, '--reveal') ? 's3cret' : null, 'secret' => true]]],
        ['kind' => 'storage', 'label' => 'Object storage', 'driver' => 'seaweedfs', 'name' => 'SeaweedFS', 'mode' => 'commons', 'details' => [['label' => 'Bucket', 'value' => 'blog-local', 'secret' => false]]],
    ]]))]);
}

test('the project page shows each environment\'s backing services as the CLI reports them, with secrets withheld', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    projectsBackingFake();
    File::put("{$sandbox['app']}/.larakube.json", json_encode(['name' => 'shop', 'framework' => 'laravel', 'environments' => ['local' => ['plex' => ['postgres']]]]));
    $project = Project::create(['path' => $sandbox['app']]);

    $this->get(route('projects.show', $project))
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->component('projects/show')
            ->loadDeferredProps(fn (AssertableInertia $page) => $page
                ->where('backing.local.commons', true)
                ->where('backing.local.services.0.name', 'PostgreSQL')
                ->where('backing.local.services.0.details.1.value', null)
                ->where('backing.local.services.1.details.0.value', 'blog-local')));

    Process::assertRan(function ($process): bool {
        $command = is_array($process->command) ? implode(' ', $process->command) : (string) $process->command;

        return str_contains($command, 'services:show local --json') && ! str_contains($command, '--reveal');
    });

    File::deleteDirectory($sandbox['home']);
});

test('revealing asks the CLI again with --reveal and never caches the answer', function () {
    $sandbox = projectsSandbox();
    projectsBackingFake();
    $project = Project::create(['path' => $sandbox['app']]);

    $this->getJson(route('projects.services', ['project' => $project, 'environment' => 'local']))
        ->assertOk()
        ->assertHeader('Cache-Control', 'no-store, private')
        ->assertJsonPath('services.0.details.1.value', 's3cret');

    $this->getJson(route('projects.services', ['project' => $project]))->assertUnprocessable();

    File::deleteDirectory($sandbox['home']);
});

test('configuring CI starts cloud:configure with --only=ci and appropriate flags', function () {
    $sandbox = projectsSandbox();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();

    $this->post(route('projects.ci', $project), [
        'environment' => 'staging',
        'registry' => 'ghcr',
        'image' => 'acme/shop',
        'branch' => 'develop',
        'strict' => '1',
        'with_tests' => '1',
        'no_gitleaks' => '1',
    ])->assertRedirect();

    $run = Run::sole();
    expect($run->kind)->toBe(RunKind::ConfigureCi)
        ->and($run->environment)->toBe('staging');

    $fake->assertStarted(function (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest) use ($sandbox): bool {
        $slice = array_slice((array) $cmd, 4);

        return in_array('cloud:configure', $slice, true)
            && in_array('staging', $slice, true)
            && in_array('--only=ci', $slice, true)
            && in_array('--registry=ghcr', $slice, true)
            && in_array('--image=acme/shop', $slice, true)
            && in_array('--branch=develop', $slice, true)
            && in_array('--strict', $slice, true)
            && in_array('--with-tests', $slice, true)
            && in_array('--no-gitleaks', $slice, true)
            && $cwd === $sandbox['app'];
    });

    File::deleteDirectory($sandbox['home']);
});

test('configuring CI supports secret rotation flag', function () {
    $sandbox = projectsSandbox();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();

    $this->post(route('projects.ci', $project), [
        'environment' => 'production',
        'rotate' => '1',
    ])->assertRedirect();

    $run = Run::sole();
    expect($run->kind)->toBe(RunKind::ConfigureCi)
        ->and($run->environment)->toBe('production');

    $fake->assertStarted(function (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest) use ($sandbox): bool {
        $slice = array_slice((array) $cmd, 4);

        return in_array('cloud:configure', $slice, true)
            && in_array('production', $slice, true)
            && in_array('--only=ci', $slice, true)
            && in_array('--rotate', $slice, true)
            && $cwd === $sandbox['app'];
    });

    File::deleteDirectory($sandbox['home']);
});

test('project inspector detects git forge, workflow, and blueprint registry configuration', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    projectsFrameworks();

    // Create fake git directory with remote origin
    File::ensureDirectoryExists("{$sandbox['app']}/.git");
    File::put("{$sandbox['app']}/.git/config", "[remote \"origin\"]\n\turl = git@github.com:acme/cool-shop.git\n");
    File::ensureDirectoryExists("{$sandbox['app']}/.github/workflows");
    // The CLI's real generated filename (ConfiguresCloudEnvironment), never
    // a literal deploy.yml — this fixture used to use the wrong name and
    // still passed, which is exactly how the ProjectInspector bug went
    // undetected: the test and the code shared the same wrong assumption.
    File::put("{$sandbox['app']}/.github/workflows/larakube-deploy-production.yml", "name: Deploy\n");

    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'shop',
        'framework' => 'laravel',
        'environments' => [
            'production' => [
                'hosts' => ['web' => 'shop.example.com'],
                'registry' => ['provider' => 'ghcr', 'image' => 'acme/cool-shop'],
                'securityAudit' => ['strict' => true, 'withTests' => true],
            ],
        ],
    ]));

    $project = Project::create(['path' => $sandbox['app']]);

    $this->get(route('projects.show', $project))
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->component('projects/show')
            ->where('project.git.platform', 'github')
            ->where('project.git.repoSlug', 'acme/cool-shop')
            ->where('project.git.hasWorkflow', true)
            ->where('project.environments.production.ci.platform', 'github')
            ->where('project.environments.production.ci.hasWorkflow', true)
            ->where('project.environments.production.ci.registry.provider', 'ghcr')
            ->where('project.environments.production.ci.registry.image', 'acme/cool-shop')
            ->where('project.environments.production.ci.securityAudit.strict', true));

    File::deleteDirectory($sandbox['home']);
});

test('project scaling endpoints trigger replicas, autoscale, and resources runs', function () {
    $sandbox = projectsSandbox();
    ChildProcess::fake();

    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'shop',
        'framework' => 'laravel',
        'environments' => [
            'production' => [
                'replicas' => ['web' => 3],
                'autoscale' => ['web' => ['min' => 2, 'max' => 6, 'cpu' => 75]],
                'resources' => ['web' => ['requests' => ['cpu' => '250m']]],
            ],
        ],
    ]));

    $project = Project::create(['path' => $sandbox['app']]);

    // 1. Replicas
    $response = $this->post(route('projects.scaling.replicas', $project), [
        'environment' => 'production',
        'component' => 'web',
        'count' => 5,
    ]);
    $response->assertRedirect();
    $run = Run::latest('id')->first();
    expect($run->kind)->toBe(RunKind::ConfigureReplicas)
        ->and($run->command)->toContain('replicas', 'production', '--component=web', '--count=5');

    // 2. Autoscale
    $response = $this->post(route('projects.scaling.autoscale', $project), [
        'environment' => 'production',
        'component' => 'web',
        'min' => 2,
        'max' => 8,
        'cpu' => 80,
    ]);
    $response->assertRedirect();
    $run = Run::latest('id')->first();
    expect($run->kind)->toBe(RunKind::ConfigureAutoscale)
        ->and($run->command)->toContain('autoscale', 'production', '--component=web', '--min=2', '--max=8', '--cpu=80');

    // 3. Resources
    $response = $this->post(route('projects.scaling.resources', $project), [
        'environment' => 'production',
        'component' => 'web',
        'tier' => 'standard',
    ]);
    $response->assertRedirect();
    $run = Run::latest('id')->first();
    expect($run->kind)->toBe(RunKind::ConfigureResources)
        ->and($run->command)->toContain('resources', 'production', '--component=web', '--tier=standard');

    File::deleteDirectory($sandbox['home']);
});

test('project dotenv endpoints trigger push, pull, and return drift status', function () {
    $sandbox = projectsSandbox();
    ChildProcess::fake();

    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'shop',
        'framework' => 'laravel',
        'environments' => [
            'production' => [],
        ],
    ]));

    $project = Project::create(['path' => $sandbox['app']]);

    // Push
    $this->post(route('projects.dotenv.push', $project), ['environment' => 'production'])
        ->assertRedirect();
    $run = Run::latest('id')->first();
    expect($run->kind)->toBe(RunKind::DotenvPush)
        ->and($run->command)->toContain('dotenv:push', 'production');

    // Pull
    $this->post(route('projects.dotenv.pull', $project), ['environment' => 'production'])
        ->assertRedirect();
    $run = Run::latest('id')->first();
    expect($run->kind)->toBe(RunKind::DotenvPull)
        ->and($run->command)->toContain('dotenv:pull', 'production');

    // Status json
    Process::fake([
        '*dotenv*--json*' => Process::result(output: json_encode([
            'success' => true,
            'environment' => 'production',
            'items' => [
                ['key' => 'APP_KEY', 'status' => 'drift', 'isSecret' => true, 'isExcluded' => false, 'local' => '••••••', 'cluster' => '••••••'],
            ],
            'summary' => [
                'drift' => 1,
                'inSync' => 5,
            ],
        ])),
    ]);

    $res = $this->getJson(route('projects.dotenv.status', ['project' => $project, 'environment' => 'production']));
    $res->assertOk()
        ->assertJsonPath('environment', 'production')
        ->assertJsonPath('status.summary.drift', 1);

    File::deleteDirectory($sandbox['home']);
});

test('folder picker and project paths adapt seamlessly on Windows WSL', function () {
    $windowsLocator = new ToolLocator(windows: true, wslFeatureEnabled: true);
    app()->instance(ToolLocator::class, $windowsLocator);
    projectsFrameworks();

    // 1. Host path resolution on Windows
    $wslProject = new Project(['path' => '/home/larakube/projects/blog']);
    expect($wslProject->hostPath())->toBe('\\\\wsl.localhost\\larakube-ubuntu\\home\\larakube\\projects\\blog');

    $mountProject = new Project(['path' => '/mnt/c/Users/student/projects/blog']);
    expect($mountProject->hostPath())->toBe('C:\\Users\\student\\projects\\blog');

    // 2. Folder picker converts Windows paths and UNC paths to Linux paths inside WSL
    projectsPicker('\\\\wsl.localhost\\larakube-ubuntu\\home\\larakube\\projects');
    $this->post(route('projects.choose-folder'), ['name' => 'blog', 'framework' => 'laravel'])
        ->assertRedirect(route('projects.create', [
            'name' => 'blog',
            'framework' => 'laravel',
            'parent' => '/home/larakube/projects',
        ]));

    projectsPicker('C:\\Users\\Student\\Projects');
    $this->post(route('projects.choose-folder'), ['name' => 'blog', 'framework' => 'laravel'])
        ->assertRedirect(route('projects.create', [
            'name' => 'blog',
            'framework' => 'laravel',
            'parent' => '/mnt/c/Users/Student/Projects',
        ]));

    // 3. System directories on Windows are rejected
    projectsPicker('C:\\Windows');
    $this->post(route('projects.choose-folder'), ['name' => 'blog'])
        ->assertSessionHasErrors('parent');

    projectsPicker('C:\\');
    $this->post(route('projects.choose-folder'), ['name' => 'blog'])
        ->assertSessionHasErrors('parent');

    projectsPicker('C:\\Program Files');
    $this->post(route('projects.choose-folder'), ['name' => 'blog'])
        ->assertSessionHasErrors('parent');

    // Linux system paths inside WSL are also rejected
    projectsPicker('/etc');
    $this->post(route('projects.choose-folder'), ['name' => 'blog'])
        ->assertSessionHasErrors('parent');

    // 4. JSON endpoint translates Windows UNC and drive paths to WSL Linux paths
    projectsPicker('\\\\wsl.localhost\\larakube-ubuntu\\home\\larakube\\projects');
    $this->postJson(route('projects.choose-folder'), ['name' => 'blog', 'framework' => 'laravel'])
        ->assertOk()
        ->assertExactJson(['path' => '/home/larakube/projects']);

    projectsPicker('C:\\Users\\Student\\Projects');
    $this->postJson(route('projects.choose-folder'), ['name' => 'blog', 'framework' => 'laravel'])
        ->assertOk()
        ->assertExactJson(['path' => '/mnt/c/Users/Student/Projects']);

    // System directories on Windows return 422 JSON error
    projectsPicker('C:\\Windows');
    $this->postJson(route('projects.choose-folder'), ['name' => 'blog'])
        ->assertStatus(422)
        ->assertJson(['path' => null, 'error' => 'Choose a folder inside your home folder.']);

    // 5. Store endpoint translates Windows UNC paths to WSL Linux paths
    projectsPicker('\\\\wsl.localhost\\larakube-ubuntu\\home\\larakube\\projects\\shop');
    $res = $this->postJson(route('projects.store'));
    $res->assertOk()
        ->assertJsonPath('path', '/home/larakube/projects/shop');
});

test('projects index returns available editors, default editor, and matches serverName and serverProvider', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    projectsFrameworks();

    $server = Server::create([
        'name' => 'prod-doks',
        'provider' => 'doks',
        'kind' => 'kubernetes',
        'status' => 'ready',
        'ip' => '203.0.113.21',
    ]);

    $project = Project::create([
        'path' => $sandbox['app'],
        'server_id' => $server->id,
    ]);

    $this->get(route('projects.index'))
        ->assertOk()
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->component('projects/index')
            ->has('editors')
            ->has('defaultEditor')
            ->where('projects.0.serverName', 'prod-doks')
            ->where('projects.0.serverProvider', 'doks')
        );

    File::deleteDirectory($sandbox['home']);
});

test('projects.show passes k9sInstalled flag', function () {
    $sandbox = projectsSandbox();
    projectsStacks();

    $project = Project::create([
        'path' => $sandbox['app'],
    ]);

    $this->get(route('projects.show', $project))
        ->assertOk()
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->component('projects/show')
            ->has('k9sInstalled')
        );

    File::deleteDirectory($sandbox['home']);
});

test('projects.k9s launches k9s scoped to the environment context and namespace when installed', function () {
    $sandbox = projectsSandbox();
    Process::fake([
        '*cloud:stacks*' => Process::result(output: json_encode(['success' => true, 'stacks' => [
            ['name' => 'workshop-demo', 'provider' => 'gcp', 'kind' => 'vps', 'region' => 'asia-east1', 'ip' => '203.0.113.21', 'context' => 'larakube-203.0.113.21', 'account' => null, 'projectId' => null, 'status' => 'ready'],
        ]])),
        '*' => Process::result(),
    ]);
    app()->instance(TerminalLauncher::class, new TerminalLauncher(windows: false, darwin: true));

    $project = Project::create([
        'path' => $sandbox['app'],
    ]);

    // When k9s is not installed, it errors with session error
    $this->post(route('projects.k9s', $project), ['environment' => 'local'])
        ->assertSessionHasErrors('k9s');

    // Install fake k9s binary
    File::put("{$sandbox['bin']}/k9s", "#!/bin/sh\n");
    chmod("{$sandbox['bin']}/k9s", 0755);
    Cache::flush();

    $this->post(route('projects.k9s', $project), ['environment' => 'local'])
        ->assertRedirect();

    Process::assertRan(fn ($process): bool => str_contains(implode(' ', $process->command), 'k9s') && str_contains(implode(' ', $process->command), "-n 'shop-local'"));

    File::deleteDirectory($sandbox['home']);
});

test('projects.pods.logs returns json with container logs', function () {
    $sandbox = projectsSandbox();
    File::put("{$sandbox['bin']}/kubectl", "#!/bin/sh\n");
    chmod("{$sandbox['bin']}/kubectl", 0755);

    Process::fake([
        '*logs*' => Process::result(output: "Booting Laravel application...\n"),
        '*' => Process::result(),
    ]);

    $project = Project::create([
        'path' => $sandbox['app'],
    ]);

    $res = $this->getJson(route('projects.pods.logs', ['project' => $project, 'pod' => 'shop-web-123', 'environment' => 'local']));
    $res->assertOk()
        ->assertJson(['logs' => "Booting Laravel application...\n"]);

    File::deleteDirectory($sandbox['home']);
});

test('projects.logs returns the CLI merged stream for the environment', function () {
    $sandbox = projectsSandbox();
    $payload = ['success' => true, 'components' => ['web'], 'lines' => [['time' => '2026-11-23T01:00:00Z', 'pod' => 'web-1', 'container' => 'php', 'component' => 'web', 'line' => 'GET /up']]];

    Process::fake([
        '*logs*--json*' => Process::result(output: json_encode($payload)),
        '*' => Process::result(),
    ]);

    $project = Project::create(['path' => $sandbox['app']]);

    $this->getJson(route('projects.logs', ['project' => $project, 'environment' => 'local', 'component' => 'web']))
        ->assertOk()
        ->assertJson($payload);

    Process::assertRan(fn ($process): bool => str_contains(implode(' ', (array) $process->command), '--environment=local')
        && str_contains(implode(' ', (array) $process->command), '--component=web')
        && str_contains(implode(' ', (array) $process->command), '--since=15m'));

    File::deleteDirectory($sandbox['home']);
});

test('projects.logs accepts a Kubernetes nanosecond timestamp as the start time', function () {
    $sandbox = projectsSandbox();
    Process::fake([
        '*logs*--json*' => Process::result(output: json_encode(['success' => true, 'components' => [], 'lines' => []])),
        '*' => Process::result(),
    ]);
    $project = Project::create(['path' => $sandbox['app']]);

    $this->getJson(route('projects.logs', ['project' => $project, 'environment' => 'local', 'since_time' => '2026-11-23T03:18:55.221884191Z']))
        ->assertOk();

    Process::assertRan(fn ($process): bool => str_contains(implode(' ', (array) $process->command), '--since-time=2026-11-23T03:18:55.221884191Z'));
    File::deleteDirectory($sandbox['home']);
});

test('projects.logs rejects an environment that is not a plain name', function () {
    $sandbox = projectsSandbox();
    Process::fake();
    $project = Project::create(['path' => $sandbox['app']]);

    $this->getJson(route('projects.logs', ['project' => $project, 'environment' => '--context=other']))
        ->assertUnprocessable();

    Process::assertNothingRan();
    File::deleteDirectory($sandbox['home']);
});

test('projects.pods.restart restarts the specified pod and redirects back', function () {
    $sandbox = projectsSandbox();
    File::put("{$sandbox['bin']}/kubectl", "#!/bin/sh\n");
    chmod("{$sandbox['bin']}/kubectl", 0755);

    Process::fake([
        '*delete pod*' => Process::result(),
        '*' => Process::result(),
    ]);

    $project = Project::create([
        'path' => $sandbox['app'],
    ]);

    $this->post(route('projects.pods.restart', ['project' => $project, 'pod' => 'shop-web-123', 'environment' => 'local']))
        ->assertRedirect();

    Process::assertRan(fn ($p) => str_contains(implode(' ', $p->command), 'delete')
        && str_contains(implode(' ', $p->command), 'pod')
        && str_contains(implode(' ', $p->command), 'shop-web-123'));

    File::deleteDirectory($sandbox['home']);
});

test('projects.pods.terminal launches an interactive terminal shell into the pod and container', function () {
    $sandbox = projectsSandbox();
    File::put("{$sandbox['bin']}/kubectl", "#!/bin/sh\n");
    chmod("{$sandbox['bin']}/kubectl", 0755);

    Process::fake([
        '*' => Process::result(),
    ]);
    app()->instance(TerminalLauncher::class, new TerminalLauncher(windows: false, darwin: true));

    $project = Project::create([
        'path' => $sandbox['app'],
    ]);

    $this->post(route('projects.pods.terminal', [
        'project' => $project,
        'pod' => 'shop-web-123',
        'environment' => 'local',
        'container' => 'php',
    ]))->assertRedirect();

    Process::assertRan(fn ($process): bool => str_contains(implode(' ', $process->command), 'kubectl')
        && str_contains(implode(' ', $process->command), "exec -it -n 'shop-local' 'shop-web-123'")
        && str_contains(implode(' ', $process->command), "-c 'php'"));

    File::deleteDirectory($sandbox['home']);
});

test('projects.extensions.add validates input and updates .larakube.json and Dockerfile.php', function () {
    $sandbox = projectsSandbox();
    $project = Project::create([
        'path' => $sandbox['app'],
    ]);

    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'shop',
        'framework' => 'laravel',
        'additionalExtensions' => ['bcmath'],
    ]));

    File::put("{$sandbox['app']}/Dockerfile.php", "FROM serversideup/php:8.5-fpm-nginx AS base\nUSER root\nRUN install-php-extensions bcmath\nUSER www-data\n");

    $this->post(route('projects.extensions.add', $project), ['extension' => ''])
        ->assertSessionHasErrors('extension');

    $this->post(route('projects.extensions.add', $project), ['extension' => 'invalid extension!'])
        ->assertSessionHasErrors('extension');

    $this->post(route('projects.extensions.add', $project), ['extension' => 'gd'])
        ->assertRedirect();

    $config = json_decode((string) File::get("{$sandbox['app']}/.larakube.json"), true);
    expect($config['additionalExtensions'])->toBe(['bcmath', 'gd']);

    $dockerfile = File::get("{$sandbox['app']}/Dockerfile.php");
    expect($dockerfile)->toContain('RUN install-php-extensions bcmath gd');

    File::deleteDirectory($sandbox['home']);
});

test('projects.extensions.remove updates .larakube.json and Dockerfile.php', function () {
    $sandbox = projectsSandbox();
    $project = Project::create([
        'path' => $sandbox['app'],
    ]);

    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'shop',
        'framework' => 'laravel',
        'additionalExtensions' => ['bcmath', 'gd'],
    ]));

    File::put("{$sandbox['app']}/Dockerfile.php", "FROM serversideup/php:8.5-fpm-nginx AS base\nUSER root\nRUN install-php-extensions bcmath gd\nUSER www-data\n");

    $this->post(route('projects.extensions.remove', $project), ['extension' => 'gd'])
        ->assertRedirect();

    $config = json_decode((string) File::get("{$sandbox['app']}/.larakube.json"), true);
    expect($config['additionalExtensions'])->toBe(['bcmath']);

    $dockerfile = File::get("{$sandbox['app']}/Dockerfile.php");
    expect($dockerfile)->toContain('RUN install-php-extensions bcmath');

    // Remove last extension cleans up the block
    $this->post(route('projects.extensions.remove', $project), ['extension' => 'bcmath'])
        ->assertRedirect();

    $config = json_decode((string) File::get("{$sandbox['app']}/.larakube.json"), true);
    expect($config['additionalExtensions'])->toBe([]);

    $dockerfile = File::get("{$sandbox['app']}/Dockerfile.php");
    expect($dockerfile)->not->toContain('RUN install-php-extensions');

    File::deleteDirectory($sandbox['home']);
});

test('projects.runtime updates .larakube.json and Dockerfile.php', function () {
    $sandbox = projectsSandbox();
    $fake = ChildProcess::fake();
    $project = Project::create([
        'path' => $sandbox['app'],
    ]);

    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'shop',
        'framework' => 'laravel',
        'phpVersion' => '8.5',
        'serverVariation' => 'fpm-nginx',
    ]));

    File::put("{$sandbox['app']}/Dockerfile.php", "FROM serversideup/php:8.5-fpm-nginx-alpine AS base\n");

    $this->post(route('projects.runtime', $project), [
        'phpVersion' => '8.4',
        'serverVariation' => 'frankenphp',
    ])->assertRedirect();

    $config = json_decode((string) File::get("{$sandbox['app']}/.larakube.json"), true);
    expect($config['phpVersion'])->toBe('8.4')
        ->and($config['serverVariation'])->toBe('frankenphp');

    $dockerfile = File::get("{$sandbox['app']}/Dockerfile.php");
    expect($dockerfile)->toContain('serversideup/php:8.4-frankenphp-alpine');

    File::deleteDirectory($sandbox['home']);
});

test('projects.features.add and projects.features.remove update .larakube.json', function () {
    $sandbox = projectsSandbox();
    $fake = ChildProcess::fake();
    $project = Project::create([
        'path' => $sandbox['app'],
    ]);

    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'shop',
        'framework' => 'laravel',
        'features' => ['queues'],
    ]));

    $this->post(route('projects.features.add', $project), [
        'feature' => 'horizon',
    ])->assertRedirect();

    $config = json_decode((string) File::get("{$sandbox['app']}/.larakube.json"), true);
    expect($config['features'])->toBe(['queues', 'horizon']);

    $this->post(route('projects.features.remove', $project), [
        'feature' => 'queues',
    ])->assertRedirect();

    $config = json_decode((string) File::get("{$sandbox['app']}/.larakube.json"), true);
    expect($config['features'])->toBe(['horizon']);

    $this->post(route('projects.features.add', $project), ['feature' => 'seed-on-deploy'])->assertSessionHasNoErrors();

    $config = json_decode((string) File::get("{$sandbox['app']}/.larakube.json"), true);
    expect($config['features'])->toBe(['horizon', 'seed-on-deploy']);

    File::deleteDirectory($sandbox['home']);
});

test('project dotenv update applies batch adds, edits, and removals at once and project page supports configuration tab query', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    projectsFrameworks();

    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'shop',
        'framework' => 'laravel',
        'environments' => [
            'production' => [],
        ],
    ]));
    File::put("{$sandbox['app']}/.env", "APP_NAME=OldApp\nREMOVE_ME=gone\n");

    $project = Project::create(['path' => $sandbox['app']]);

    Process::fake([
        '*cloud:stacks*' => Process::result(output: json_encode(['success' => true, 'stacks' => []])),
        '*new:frameworks*' => Process::result(output: json_encode(['success' => true, 'categories' => [], 'frameworks' => []])),
        '*dotenv:push*' => Process::result(output: json_encode(['success' => true])),
        '*dotenv*--json*' => Process::result(output: json_encode([
            'success' => true,
            'environment' => 'local',
            'namespace' => 'shop-local',
            'items' => [
                ['key' => 'APP_NAME', 'status' => 'in-sync', 'isSecret' => false, 'isExcluded' => false, 'local' => 'NewApp', 'cluster' => 'NewApp'],
                ['key' => 'BATCH_ONE', 'status' => 'in-sync', 'isSecret' => false, 'isExcluded' => false, 'local' => 'alpha', 'cluster' => 'alpha'],
                ['key' => 'BATCH_SECRET', 'status' => 'in-sync', 'isSecret' => true, 'isExcluded' => false, 'local' => 's3cr3t', 'cluster' => 's3cr3t'],
            ],
            'summary' => ['drift' => 0, 'onlyLocal' => 0, 'onlyCluster' => 0, 'hidden' => 0, 'inSync' => 3, 'rotated' => 0, 'canReadSecrets' => true],
        ])),
    ]);

    $this->postJson(route('projects.dotenv.update', $project), [
        'environment' => 'local',
        'variables' => [
            'APP_NAME' => 'NewApp',
            'REMOVE_ME' => null,
            'BATCH_ONE' => 'alpha',
            'BATCH_SECRET' => 's3cr3t',
        ],
        'redeploy' => false,
    ])->assertOk()
        ->assertJsonPath('success', true)
        ->assertJsonPath('status.summary.inSync', 3);

    $envContents = File::get("{$sandbox['app']}/.env");
    expect($envContents)
        ->toContain('APP_NAME=NewApp')
        ->toContain('BATCH_ONE=alpha')
        ->toContain('BATCH_SECRET=s3cr3t')
        ->not->toContain('REMOVE_ME=');

    $this->get(route('projects.show', ['project' => $project, 'tab' => 'configuration']))
        ->assertOk()
        ->assertInertia(fn (AssertableInertia $page) => $page->component('projects/show'));

    $this->get(route('projects.show', ['project' => $project, 'tab' => 'companions']))
        ->assertOk()
        ->assertInertia(fn (AssertableInertia $page) => $page->component('projects/show'));

    File::deleteDirectory($sandbox['home']);
});

test('static project dotenv push labels CI build sync and update reports CI secret confirmation', function () {
    $sandbox = projectsSandbox();
    ChildProcess::fake();

    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'docs',
        'framework' => 'docusaurus',
        'environments' => [
            'production' => [],
        ],
    ]));
    File::put("{$sandbox['app']}/.env.production", "ALGOLIA_APP_ID=OLD_ID\nALGOLIA_API_KEY=old-key\n");

    $project = Project::create(['path' => $sandbox['app']]);

    $this->post(route('projects.dotenv.push', $project), ['environment' => 'production'])
        ->assertRedirect();

    $run = Run::latest('id')->first();
    expect($run->kind)->toBe(RunKind::DotenvPush)
        ->and($run->label)->toBe('Push build environment to CI (production)');

    Process::fake([
        '*dotenv:push*' => Process::result(output: json_encode([
            'success' => true,
            'environment' => 'production',
            'namespace' => 'docs-production',
            'backend' => 'forgejo',
            'secretName' => 'PRODUCTION_BUILD_ENV',
            'pushed' => 2,
            'keys' => ['ALGOLIA_APP_ID', 'ALGOLIA_API_KEY'],
        ])),
        '*dotenv*--json*' => Process::result(output: json_encode([
            'success' => true,
            'environment' => 'production',
            'namespace' => 'docs-production',
            'items' => [
                ['key' => 'ALGOLIA_APP_ID', 'status' => 'only local', 'isSecret' => false, 'isExcluded' => false, 'local' => 'NEW_ID', 'cluster' => null],
                ['key' => 'ALGOLIA_API_KEY', 'status' => 'only local', 'isSecret' => true, 'isExcluded' => false, 'local' => '••••••', 'cluster' => null],
            ],
            'summary' => ['drift' => 0, 'onlyLocal' => 2, 'onlyCluster' => 0, 'hidden' => 0, 'inSync' => 0, 'rotated' => 0, 'canReadSecrets' => true],
        ])),
    ]);

    $this->postJson(route('projects.dotenv.update', $project), [
        'environment' => 'production',
        'variables' => [
            'ALGOLIA_APP_ID' => 'NEW_ID',
        ],
        'redeploy' => false,
    ])->assertOk()
        ->assertJsonPath('success', true)
        ->assertJsonPath('message', 'Environment variables saved to .env.production and pushed to Forgejo (PRODUCTION_BUILD_ENV).');

    File::deleteDirectory($sandbox['home']);
});

test('multi-remote git detection handles ssh:// Forgejo URLs and instant CI target updates per environment', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    projectsFrameworks();
    ChildProcess::fake();

    File::ensureDirectoryExists("{$sandbox['app']}/.git");
    File::put("{$sandbox['app']}/.git/config", <<<'INI'
[core]
    repositoryformatversion = 0
[remote "origin"]
    url = ssh://git@git.luchtech.dev:2222/luchaveztech/larakube-docs.git
    fetch = +refs/heads/*:refs/remotes/origin/*
[remote "github"]
    url = github:luchavez-technologies/larakube-docs.git
    fetch = +refs/heads/*:refs/remotes/github/*
INI);

    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'docs',
        'framework' => 'docusaurus',
        'environments' => [
            'production' => [
                'registry' => [
                    'provider' => 'forgejo',
                    'image' => 'luchaveztech/larakube-docs',
                    'host' => 'git.luchtech.dev',
                ],
            ],
        ],
    ]));

    $project = Project::create(['path' => $sandbox['app']]);

    Process::fake([
        '*cloud:stacks*' => Process::result(output: json_encode(['success' => true, 'stacks' => []])),
        '*new:frameworks*' => Process::result(output: json_encode(['success' => true, 'categories' => [], 'frameworks' => []])),
    ]);

    $this->get(route('projects.show', $project))
        ->assertOk()
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->component('projects/show')
            ->where('project.git.platform', 'forgejo')
            ->where('project.git.repoSlug', 'luchaveztech/larakube-docs')
            ->has('project.git.remotes', 2)
            ->where('project.environments.production.ci.platform', 'forgejo')
            ->where('project.environments.production.ci.gitRemote', 'origin'));

    $this->post(route('projects.ci', $project), [
        'environment' => 'production',
        'git_remote' => 'github',
        'ci_platform' => 'github',
        'save_target_only' => true,
    ])->assertRedirect();

    expect(Run::count())->toBe(0);

    $updatedBlueprint = json_decode((string) File::get("{$sandbox['app']}/.larakube.json"), true);
    expect($updatedBlueprint['environments']['production']['gitRemote'])->toBe('github')
        ->and($updatedBlueprint['environments']['production']['ciPlatform'])->toBe('github');

    $this->get(route('projects.show', $project))
        ->assertOk()
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->where('project.environments.production.ci.platform', 'github')
            ->where('project.environments.production.ci.gitRemote', 'github'));

    File::deleteDirectory($sandbox['home']);
});

test('project inspector exposes forgejoHost and teaLoggedIn from native tea config', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    projectsFrameworks();

    File::ensureDirectoryExists("{$sandbox['app']}/.git");
    File::put("{$sandbox['app']}/.git/config", "[remote \"origin\"]\n\turl = ssh://git@git.luchtech.dev:2222/luchaveztech/larakube-docs.git\n");
    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'docs',
        'framework' => 'docusaurus',
        'environments' => [
            'production' => [],
        ],
    ]));

    $project = Project::create(['path' => $sandbox['app']]);

    Process::fake([
        '*cloud:stacks*' => Process::result(output: json_encode(['success' => true, 'stacks' => []])),
        '*new:frameworks*' => Process::result(output: json_encode(['success' => true, 'categories' => [], 'frameworks' => []])),
    ]);

    $this->get(route('projects.show', $project))
        ->assertOk()
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->where('project.environments.production.ci.platform', 'forgejo')
            ->where('project.environments.production.ci.forgejoHost', 'git.luchtech.dev')
            ->where('project.environments.production.ci.teaLoggedIn', false));

    $teaConfigDir = "{$sandbox['home']}/.config/tea";
    File::ensureDirectoryExists($teaConfigDir);
    File::put("{$teaConfigDir}/config.yml", <<<'YAML'
logins:
- name: git.luchtech.dev
  url: https://git.luchtech.dev
  token: tok-secret-123
  default: true
preferences:
  editor: false
YAML);

    $this->get(route('projects.show', $project))
        ->assertOk()
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->where('project.environments.production.ci.forgejoHost', 'git.luchtech.dev')
            ->where('project.environments.production.ci.teaLoggedIn', true));

    File::deleteDirectory($sandbox['home']);
});

test('configuring CI can log tea in to Forgejo via larakube git:login subprocess', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    projectsFrameworks();

    File::ensureDirectoryExists("{$sandbox['app']}/.git");
    File::put("{$sandbox['app']}/.git/config", "[remote \"origin\"]\n\turl = ssh://git@git.luchtech.dev:2222/luchaveztech/larakube-docs.git\n");
    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'docs',
        'framework' => 'docusaurus',
        'environments' => [
            'production' => [],
        ],
    ]));

    $project = Project::create(['path' => $sandbox['app']]);

    Process::fake([
        '*git:login*' => Process::result(output: json_encode([
            'success' => true,
            'host' => 'git.luchtech.dev',
            'environment' => 'production',
        ])),
    ]);

    $this->post(route('projects.ci', $project), [
        'environment' => 'production',
        'ci_platform' => 'forgejo',
        'git_remote' => 'origin',
        'forgejo_host' => 'git.luchtech.dev',
        'git_login_token' => 'forgejo-pat-xyz',
        'save_target_only' => true,
    ])->assertRedirect()->assertSessionHasNoErrors();

    expect(Run::count())->toBe(0);

    Process::assertRan(function (PendingProcess $process): bool {
        $command = is_array($process->command) ? implode(' ', $process->command) : (string) $process->command;

        return str_contains($command, 'git:login')
            && str_contains($command, 'production')
            && str_contains($command, '--domain=git.luchtech.dev')
            && str_contains($command, '--json')
            && str_contains($command, '--no-interaction')
            && ($process->environment['GITEA_SERVER_TOKEN'] ?? null) === 'forgejo-pat-xyz'
            && ! str_contains($command, 'forgejo-pat-xyz');
    });

    File::deleteDirectory($sandbox['home']);
});

test('configuring CI surfaces git:login failure as a git_login_token validation error', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    projectsFrameworks();

    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'docs',
        'framework' => 'docusaurus',
        'environments' => ['production' => []],
    ]));

    $project = Project::create(['path' => $sandbox['app']]);

    Process::fake([
        '*git:login*' => Process::result(
            output: json_encode(['success' => false, 'error' => 'tea could not log in to git.luchtech.dev: 401 Unauthorized']),
            exitCode: 1,
        ),
    ]);

    $this->post(route('projects.ci', $project), [
        'environment' => 'production',
        'ci_platform' => 'forgejo',
        'forgejo_host' => 'git.luchtech.dev',
        'git_login_token' => 'bad-token',
        'save_target_only' => true,
    ])->assertSessionHasErrors('git_login_token');

    File::deleteDirectory($sandbox['home']);
});

test('dotenv status reports pushMeta including remote Forgejo secret status, lastPushedAt, and modifiedSincePush', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    projectsFrameworks();

    File::put("{$sandbox['bin']}/tea", "#!/bin/sh\n");
    chmod("{$sandbox['bin']}/tea", 0755);
    File::ensureDirectoryExists("{$sandbox['app']}/.git");
    File::put("{$sandbox['app']}/.git/config", "[remote \"origin\"]\n\turl = ssh://git@git.luchtech.dev:2222/luchaveztech/larakube-docs.git\n");
    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'docs',
        'framework' => 'docusaurus',
        'environments' => ['production' => []],
    ]));
    File::put("{$sandbox['app']}/.env.production", "ALGOLIA_APP_ID=L42693MTAB\n");

    $pushedAt = now()->subHours(2)->utc();
    touch("{$sandbox['app']}/.env.production", $pushedAt->copy()->subMinutes(5)->getTimestamp());

    $project = Project::create(['path' => $sandbox['app']]);

    Process::fake([
        '*dotenv*production*' => Process::result(output: json_encode([
            'success' => true,
            'environment' => 'production',
            'namespace' => 'docs-production',
            'items' => [
                ['key' => 'ALGOLIA_APP_ID', 'status' => 'only_local', 'isSecret' => false, 'isExcluded' => false, 'local' => 'L42693MTAB', 'cluster' => null],
            ],
            'summary' => ['drift' => 0, 'onlyLocal' => 1, 'onlyCluster' => 0, 'hidden' => 0, 'inSync' => 0, 'rotated' => 0, 'canReadSecrets' => true],
        ])),
        '*actions*secrets*list*' => Process::result(output: json_encode([
            ['name' => 'PRODUCTION_BUILD_ENV', 'created_at' => $pushedAt->toIso8601String()],
        ])),
    ]);

    $this->getJson(route('projects.dotenv.status', ['project' => $project, 'environment' => 'production']))
        ->assertOk()
        ->assertJsonPath('pushMeta.platform', 'forgejo')
        ->assertJsonPath('pushMeta.secretName', 'PRODUCTION_BUILD_ENV')
        ->assertJsonPath('pushMeta.existsOnCi', true)
        ->assertJsonPath('pushMeta.modifiedSincePush', false);

    // Editing .env.production after the last push flips modifiedSincePush to true.
    touch("{$sandbox['app']}/.env.production", $pushedAt->copy()->addMinutes(5)->getTimestamp());

    $this->getJson(route('projects.dotenv.status', ['project' => $project, 'environment' => 'production']))
        ->assertOk()
        ->assertJsonPath('pushMeta.existsOnCi', true)
        ->assertJsonPath('pushMeta.modifiedSincePush', true);

    File::deleteDirectory($sandbox['home']);
});

test('dotenv update records lastPushedAt and returns pushMeta, and succeeded DotenvPush runs provide fallback timestamp', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    projectsFrameworks();

    File::ensureDirectoryExists("{$sandbox['app']}/.git");
    File::put("{$sandbox['app']}/.git/config", "[remote \"origin\"]\n\turl = git@github.com:acme/docs.git\n");
    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'docs',
        'framework' => 'docusaurus',
        'environments' => ['production' => []],
    ]));
    File::put("{$sandbox['app']}/.env.production", "ALGOLIA_APP_ID=OLD\n");

    $project = Project::create(['path' => $sandbox['app']]);

    Process::fake([
        '*dotenv:push*' => Process::result(output: json_encode([
            'success' => true,
            'backend' => 'github',
            'secretName' => 'PRODUCTION_BUILD_ENV',
        ])),
        '*dotenv*production*' => Process::result(output: json_encode([
            'success' => true,
            'environment' => 'production',
            'namespace' => 'docs-production',
            'items' => [],
            'summary' => ['drift' => 0, 'onlyLocal' => 0, 'onlyCluster' => 0, 'hidden' => 0, 'inSync' => 0, 'rotated' => 0, 'canReadSecrets' => true],
        ])),
    ]);

    $response = $this->postJson(route('projects.dotenv.update', $project), [
        'environment' => 'production',
        'variables' => ['ALGOLIA_APP_ID' => 'NEW'],
    ])->assertOk()
        ->assertJsonPath('success', true)
        ->assertJsonPath('pushMeta.platform', 'github')
        ->assertJsonPath('pushMeta.secretName', 'PRODUCTION_BUILD_ENV');

    expect($response->json('pushMeta.lastPushedAt'))->not->toBeNull();

    // Clear cache and verify succeeded Run::DotenvPush supplies lastPushedAt.
    Cache::flush();
    $runFinishedAt = now()->subMinutes(10);
    Run::create([
        'label' => 'Push build environment to CI (production)',
        'command' => ['larakube', 'dotenv:push', 'production'],
        'kind' => RunKind::DotenvPush,
        'status' => RunStatus::Succeeded,
        'project_id' => $project->id,
        'subject' => "project:{$project->id}",
        'environment' => 'production',
        'finished_at' => $runFinishedAt,
    ]);

    $statusResponse = $this->getJson(route('projects.dotenv.status', ['project' => $project, 'environment' => 'production']))
        ->assertOk();

    expect($statusResponse->json('pushMeta.lastPushedAt'))->not->toBeNull();

    File::deleteDirectory($sandbox['home']);
});

test('project inspector auto-detects custom Forgejo domains from tea config and supports per-env teaLogin selection', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    projectsFrameworks();

    File::ensureDirectoryExists("{$sandbox['app']}/.git");
    File::put("{$sandbox['app']}/.git/config", "[remote \"origin\"]\n\turl = ssh://git@code.acme.dev:2222/acme/docs.git\n");
    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'docs',
        'framework' => 'docusaurus',
        'environments' => [
            'production' => [],
        ],
    ]));

    $teaConfigDir = "{$sandbox['home']}/.config/tea";
    File::ensureDirectoryExists($teaConfigDir);
    File::put("{$teaConfigDir}/config.yml", <<<'YAML'
logins:
- name: acme-personal
  url: https://code.acme.dev
  token: tok-personal
  user: alice
  default: true
- name: acme-work
  url: https://code.acme.dev
  token: tok-work
  user: alice-work
  default: false
YAML);

    $project = Project::create(['path' => $sandbox['app']]);

    Process::fake([
        '*cloud:stacks*' => Process::result(output: json_encode(['success' => true, 'stacks' => []])),
        '*new:frameworks*' => Process::result(output: json_encode(['success' => true, 'categories' => [], 'frameworks' => []])),
    ]);

    $this->get(route('projects.show', $project))
        ->assertOk()
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->where('project.git.platform', 'forgejo')
            ->where('project.environments.production.ci.platform', 'forgejo')
            ->where('project.environments.production.ci.forgejoHost', 'code.acme.dev')
            ->where('project.environments.production.ci.teaLoggedIn', true)
            ->where('project.environments.production.ci.teaLogin', 'acme-personal')
            ->has('project.environments.production.ci.teaLogins', 2));

    $this->post(route('projects.ci', $project), [
        'environment' => 'production',
        'tea_login' => 'acme-work',
        'save_target_only' => true,
    ])->assertRedirect();

    $updatedBlueprint = json_decode((string) File::get("{$sandbox['app']}/.larakube.json"), true);
    expect($updatedBlueprint['environments']['production']['teaLogin'])->toBe('acme-work');

    $this->get(route('projects.show', $project))
        ->assertOk()
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->where('project.environments.production.ci.teaLogin', 'acme-work'));

    File::deleteDirectory($sandbox['home']);
});

test('linking a ready server forwards selected plex services and explicit empty plex configuration', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();
    $bin = "{$sandbox['bin']}/larakube";

    $this->post(route('projects.link', $project), [
        'server' => 'workshop-demo',
        'environment' => 'staging',
        'web_host' => 'staging.example.com',
        'plex_configured' => true,
        'plex' => ['postgres', 'redis'],
    ])->assertRedirect();

    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'cloud:configure', 'staging', '--only=target', '--context=larakube-203.0.113.21', '--rebind', '--web-host=staging.example.com', '--web-hosts=', '--plex=postgres,redis', '--no-interaction',
    ] && $cwd === $sandbox['app']);

    $this->post(route('projects.link', $project), [
        'server' => 'workshop-demo',
        'environment' => 'qa',
        'web_host' => 'qa.example.com',
        'plex_configured' => true,
        'plex' => [],
    ])->assertRedirect();

    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'cloud:configure', 'qa', '--only=target', '--context=larakube-203.0.113.21', '--rebind', '--web-host=qa.example.com', '--web-hosts=', '--plex=', '--no-interaction',
    ] && $cwd === $sandbox['app']);

    File::deleteDirectory($sandbox['home']);
});

test('configuring environment backing services dispatches cloud:configure --only=plex and rejects local', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();
    $bin = "{$sandbox['bin']}/larakube";

    $this->post(route('projects.backing-services', $project), [
        'environment' => 'local',
        'plex' => ['postgres'],
    ])->assertSessionHasErrors('environment');

    $this->post(route('projects.backing-services', $project), [
        'environment' => 'staging',
        'plex' => ['postgres', 'seaweedfs'],
    ])->assertRedirect();

    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'cloud:configure', 'staging', '--only=plex', '--plex=postgres,seaweedfs', '--no-interaction',
    ] && $cwd === $sandbox['app']);
    expect(Run::sole()->kind)->toBe(RunKind::ConfigureBackingServices)
        ->and(Run::sole()->environment)->toBe('staging');

    File::deleteDirectory($sandbox['home']);
});

test('project show exposes scoutDriver and cached server plex summary without live subprocesses', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    projectsFrameworks();

    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'shop',
        'framework' => 'laravel',
        'database' => 'postgres',
        'cacheDriver' => 'redis',
        'objectStorage' => 'seaweedfs',
        'scoutDriver' => 'meilisearch',
        'environments' => ['local' => [], 'staging' => []],
    ]));

    Server::create([
        'name' => 'workshop-demo',
        'kind' => 'vps',
        'ip' => '203.0.113.21',
        'context' => 'larakube-203.0.113.21',
        'provider' => 'gcp',
        'status' => 'ready',
        'plex_sync_status' => 'fresh',
        'plex_last_synced_at' => now(),
        'plex_data' => [
            'initialized' => true,
            'context' => 'larakube-203.0.113.21',
            'services' => [
                'postgres' => ['enabled' => true],
                'redis' => ['enabled' => true],
                'seaweedfs' => ['enabled' => false],
            ],
            'serviceCatalog' => [],
            'tenants' => ['tool' => [], 'project' => [], 'custom' => []],
        ],
    ]);

    $project = Project::create(['path' => $sandbox['app']]);

    $this->get(route('projects.show', $project))
        ->assertOk()
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->where('project.scoutDriver', 'meilisearch')
            ->where('readyServers.0.plex.initialized', true)
            ->where('readyServers.0.plex.services', ['postgres', 'redis']));

    File::deleteDirectory($sandbox['home']);
});

test('linking passes external services and per-service hosts to cloud:configure', function () {
    $sandbox = projectsSandbox();
    projectsStacks();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();

    $this->post(route('projects.link', $project), [
        'server' => 'workshop-demo', 'environment' => 'staging', 'web_host' => 'stg.example.com',
        'managed' => ['postgres'], 'hosts' => ['reverb' => 'ws-stg.example.com'],
    ])->assertRedirect();
    $this->post(route('projects.link', $project), [
        'server' => 'workshop-demo', 'web_host' => 'stg.example.com', 'hosts' => ['reverb' => 'https://bad'],
    ])->assertSessionHasErrors('hosts.reverb');

    $bin = "{$sandbox['bin']}/larakube";
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'cloud:configure', 'staging', '--only=target', '--context=larakube-203.0.113.21', '--rebind', '--web-host=stg.example.com', '--web-hosts=',
        '--managed=postgres', '--host=reverb=ws-stg.example.com', '--no-interaction',
    ]);

    File::deleteDirectory($sandbox['home']);
});

test('saving backing services passes external services, and clears them when none are chosen', function () {
    $sandbox = projectsSandbox();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();
    $bin = "{$sandbox['bin']}/larakube";

    $this->post(route('projects.backing-services', $project), [
        'environment' => 'staging', 'plex' => ['redis'], 'managed' => ['postgres'], 'managed_configured' => '1',
    ])->assertRedirect();
    $this->post(route('projects.backing-services', $project), [
        'environment' => 'staging', 'plex' => ['redis'], 'managed_configured' => '1',
    ])->assertRedirect();

    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'cloud:configure', 'staging', '--only=plex', '--plex=redis', '--managed=postgres', '--no-interaction',
    ]);
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'cloud:configure', 'staging', '--only=plex', '--plex=redis', '--managed=', '--no-interaction',
    ]);

    File::deleteDirectory($sandbox['home']);
});

test('files move to an outside bucket, and its secret never lands on the command line or the run', function () {
    $sandbox = projectsSandbox();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();
    $form = ['environment' => 'staging', 'endpoint' => 'https://abc.r2.cloudflarestorage.com', 'bucket' => 'shop-files', 'access_key' => 'key-id', 'secret_key' => 'not-for-show', 'public_url' => 'https://files.example.com'];

    $this->post(route('projects.storage', $project), ['environment' => 'local'] + $form)->assertSessionHasErrors('environment');
    $this->post(route('projects.storage', $project), ['endpoint' => 'http://plain.example.com'] + $form)->assertSessionHasErrors('endpoint');
    expect(Run::count())->toBe(0);

    $this->post(route('projects.storage', $project), $form)->assertRedirect();

    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        "{$sandbox['bin']}/larakube", 'storage:connect', 'staging', '--endpoint=https://abc.r2.cloudflarestorage.com', '--bucket=shop-files', '--access-key=key-id', '--public-url=https://files.example.com', '--no-interaction',
    ] && $cwd === $sandbox['app'] && str_contains((string) json_encode($rest), 'not-for-show'));
    expect(Run::sole()->kind)->toBe(RunKind::ConnectStorage)
        ->and((string) json_encode(Run::sole()->getAttributes()))->not->toContain('not-for-show');

    File::deleteDirectory($sandbox['home']);
});

test('up refuses a cloud environment, which it would otherwise build on this computer', function () {
    $sandbox = projectsSandbox();
    $project = Project::create(['path' => $sandbox['app']]);
    ChildProcess::fake();

    $this->post(route('projects.up', $project), ['environment' => 'staging'])->assertSessionHasErrors('environment');
    $this->post(route('projects.groups.up', 'shop'), ['environment' => 'production'])->assertSessionHasErrors('environment');

    expect(Run::count())->toBe(0);

    File::deleteDirectory($sandbox['home']);
});

test('Redeploy Pods starts a restart run for the environment, with progress, instead of a blocking request', function () {
    $sandbox = projectsSandbox();
    ChildProcess::fake();

    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'shop',
        'framework' => 'laravel',
        'environments' => ['production' => []],
    ]));
    $project = Project::create(['path' => $sandbox['app']]);

    $this->post(route('projects.dotenv.redeploy', $project), ['environment' => 'production'])->assertRedirect();

    $run = Run::latest('id')->first();
    expect($run->kind)->toBe(RunKind::RestartProject)
        ->and($run->environment)->toBe('production')
        ->and($run->command)->toContain('restart', 'production');

    File::deleteDirectory($sandbox['home']);
});

test('Save & Redeploy writes the file, pushes as a run, and restarts once the push succeeds', function () {
    $sandbox = projectsSandbox();
    $fake = ChildProcess::fake();

    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'shop',
        'framework' => 'laravel',
        'environments' => ['production' => []],
    ]));
    File::put("{$sandbox['app']}/.env.production", "APP_NAME=Shop\nOLD_KEY=gone\n");
    $project = Project::create(['path' => $sandbox['app']]);

    $this->postJson(route('projects.dotenv.update', $project), [
        'environment' => 'production',
        'variables' => ['APP_NAME' => 'Shop 2', 'OLD_KEY' => null],
        'redeploy' => true,
    ])->assertOk()
        ->assertJsonPath('success', true)
        ->assertJsonPath('started', true);

    expect(File::get("{$sandbox['app']}/.env.production"))->toContain('APP_NAME=')->not->toContain('OLD_KEY=');

    $push = Run::latest('id')->first();
    expect($push->kind)->toBe(RunKind::DotenvPush)
        ->and($push->meta['restart_after'])->toBe('1');

    event(new ProcessExited($push->alias(), 0));

    $restart = Run::latest('id')->first();
    expect($restart->kind)->toBe(RunKind::RestartProject)
        ->and($restart->project_id)->toBe($project->id)
        ->and($restart->command)->toContain('restart', 'production');

    File::deleteDirectory($sandbox['home']);
});

test('a failed push never restarts the pods', function () {
    $sandbox = projectsSandbox();
    ChildProcess::fake();

    File::put("{$sandbox['app']}/.larakube.json", json_encode(['name' => 'shop', 'framework' => 'laravel', 'environments' => ['production' => []]]));
    $project = Project::create(['path' => $sandbox['app']]);

    $this->postJson(route('projects.dotenv.update', $project), ['environment' => 'production', 'variables' => ['A' => 'b'], 'redeploy' => true])->assertOk();
    $push = Run::latest('id')->first();

    event(new ProcessExited($push->alias(), 1));

    expect(Run::latest('id')->first()->is($push))->toBeTrue();

    File::deleteDirectory($sandbox['home']);
});

test('saving env variables says what happens next, as dotenv:push reports it', function (?array $next, string $message) {
    $sandbox = projectsSandbox();
    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'shop',
        'framework' => 'laravel',
        'environments' => ['production' => []],
    ]));
    File::put("{$sandbox['app']}/.env.production", "APP_NAME=Shop\n");
    $project = Project::create(['path' => $sandbox['app']]);

    Process::fake([
        '*dotenv:push*' => Process::result(output: json_encode(array_filter([
            'success' => true,
            'backend' => 'openbao',
            'next' => $next,
        ]))),
        '*dotenv*--json*' => Process::result(output: json_encode(['success' => true, 'environment' => 'production', 'namespace' => 'shop-production', 'items' => [], 'summary' => []])),
    ]);

    $this->postJson(route('projects.dotenv.update', $project), [
        'environment' => 'production',
        'variables' => ['APP_NAME' => 'Shop 2'],
        'redeploy' => false,
    ])->assertOk()->assertJsonPath('message', $message);

    File::deleteDirectory($sandbox['home']);
})->with([
    'restarts by itself' => [['action' => 'wait', 'message' => 'The app is restarting by itself.'], 'Environment variables saved and pushed to cluster. The app is restarting by itself.'],
    'needs a restart' => [['action' => 'restart', 'message' => 'The app still runs with the old values.'], 'Environment variables saved and pushed to cluster. The app still runs with the old values. Use Redeploy Pods to restart it.'],
    'an older CLI' => [null, 'Environment variables saved and pushed to cluster.'],
]);
