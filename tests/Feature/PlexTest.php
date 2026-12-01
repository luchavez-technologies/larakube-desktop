<?php

use App\Enums\RunKind;
use App\Jobs\Sync\SyncPlexJob;
use App\Models\Project;
use App\Models\Run;
use App\Models\Server;
use App\Services\LaraKube\ClusterStatus;
use App\Services\LaraKube\StackCatalog;
use App\Services\LaraKube\ToolLocator;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Queue;
use Inertia\Testing\AssertableInertia;
use Native\Desktop\Events\ChildProcess\ProcessExited;
use Native\Desktop\Facades\ChildProcess;

function plexSandbox(): array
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

test('server plex lifecycle commands run plex:init, plex:start, and plex:stop', function () {
    $sandbox = plexSandbox();
    $stacks = mock(StackCatalog::class);
    $stacks->shouldReceive('find')->with('demo-vps')->andReturn([
        'name' => 'demo-vps',
        'provider' => 'gcp',
        'context' => 'larakube-34.27.253.31',
        'status' => 'ready',
    ]);
    app()->instance(StackCatalog::class, $stacks);

    $fake = ChildProcess::fake();
    $bin = "{$sandbox['bin']}/larakube";

    $this->post(route('servers.plex.init', ['server' => 'demo-vps']))
        ->assertRedirect(route('servers.plex.index', 'demo-vps'));
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:init', '--context=larakube-34.27.253.31', '--no-interaction',
    ]);
    expect(Run::sole()->kind)->toBe(RunKind::PlexInit);

    $this->post(route('servers.plex.start', ['server' => 'demo-vps']))->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:start', '--context=larakube-34.27.253.31', '--no-interaction',
    ]);

    $this->post(route('servers.plex.stop', ['server' => 'demo-vps']))->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:stop', '--context=larakube-34.27.253.31', '--no-interaction',
    ]);

    File::deleteDirectory($sandbox['home']);
});

test('server plex init accepts custom services', function () {
    $sandbox = plexSandbox();
    $stacks = mock(StackCatalog::class);
    $stacks->shouldReceive('find')->with('demo-vps')->andReturn([
        'name' => 'demo-vps',
        'provider' => 'gcp',
        'context' => 'larakube-34.27.253.31',
        'status' => 'ready',
    ]);
    app()->instance(StackCatalog::class, $stacks);

    $fake = ChildProcess::fake();
    $bin = "{$sandbox['bin']}/larakube";

    $this->post(route('servers.plex.init', ['server' => 'demo-vps']), [
        'services' => ['mysql', 'redis', 'seaweedfs'],
    ])->assertRedirect();

    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:init', '--context=larakube-34.27.253.31', '--services=mysql,redis,seaweedfs', '--no-interaction',
    ]);
    expect(Run::sole()->kind)->toBe(RunKind::PlexInit);

    File::deleteDirectory($sandbox['home']);
});

test('project plex commands run plex:join and plex:leave', function () {
    $sandbox = plexSandbox();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();
    $bin = "{$sandbox['bin']}/larakube";

    $this->post(route('projects.plex.join', $project))->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:join', '--fast', '--no-interaction',
    ] && $cwd === $sandbox['app']);
    expect(Run::sole()->kind)->toBe(RunKind::PlexJoin);

    $this->post(route('projects.plex.leave', $project))->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:leave', '--force', '--no-interaction',
    ] && $cwd === $sandbox['app']);

    File::deleteDirectory($sandbox['home']);
});

test('project plex commands accept optional environment', function () {
    $sandbox = plexSandbox();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();
    $bin = "{$sandbox['bin']}/larakube";

    $this->post(route('projects.plex.join', $project), ['environment' => 'staging'])->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:join', 'staging', '--no-interaction',
    ] && $cwd === $sandbox['app']);

    $this->post(route('projects.plex.leave', $project), ['environment' => 'staging'])->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:leave', 'staging', '--force', '--no-interaction',
    ] && $cwd === $sandbox['app']);

    File::deleteDirectory($sandbox['home']);
});

test('project plex leave accepts specific services', function () {
    $sandbox = plexSandbox();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();
    $bin = "{$sandbox['bin']}/larakube";

    $this->post(route('projects.plex.leave', $project), [
        'environment' => 'staging',
        'services' => ['postgres', 'redis'],
    ])->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:leave', 'staging', '--force', '--service=postgres', '--service=redis', '--no-interaction',
    ] && $cwd === $sandbox['app']);

    File::deleteDirectory($sandbox['home']);
});

test('project plex join accepts specific services', function () {
    $sandbox = plexSandbox();
    $project = Project::create(['path' => $sandbox['app']]);
    $fake = ChildProcess::fake();
    $bin = "{$sandbox['bin']}/larakube";

    $this->post(route('projects.plex.join', $project), [
        'environment' => 'staging',
        'services' => ['postgres', 'redis'],
    ])->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:join', 'staging', '--service=postgres', '--service=redis', '--no-interaction',
    ] && $cwd === $sandbox['app']);

    File::deleteDirectory($sandbox['home']);
});

// --- the dedicated /plex page ------------------------------------------

function plexPageFakes(): array
{
    return [
        '*cloud:stacks*' => Process::result(output: json_encode(['success' => true, 'stacks' => [
            ['name' => 'workshop-demo', 'provider' => 'gcp', 'kind' => 'vps', 'region' => 'us-central1', 'ip' => '34.27.253.31', 'context' => 'larakube-34.27.253.31', 'account' => null, 'projectId' => null, 'status' => 'ready'],
        ]])),
        '*plex:show*' => Process::result(output: json_encode([
            'initialized' => true,
            'context' => 'larakube-34.27.253.31',
            'services' => ['postgres' => ['enabled' => true, 'host' => 'postgres.larakube-plex', 'port' => 5432]],
            'serviceCatalog' => [
                'database' => ['active' => 'postgres', 'options' => [
                    'postgres' => ['label' => 'PostgreSQL', 'enabled' => true, 'ready' => true],
                    'mysql' => ['label' => 'MySQL', 'enabled' => false, 'ready' => true],
                ]],
                'cache' => ['active' => null, 'options' => [
                    'redis' => ['label' => 'Redis', 'enabled' => false, 'ready' => true],
                ]],
            ],
            'tenants' => [
                'tool' => [['name' => 'outline_wiki', 'database' => 'outline_wiki', 'databaseService' => 'postgres', 'redisIndex' => null, 's3Bucket' => null, 'rotation' => null, 'clusterTool' => ['tool' => 'notes', 'name' => 'Outline', 'tagline' => 'Team Wiki & Knowledge Base', 'logo' => 'outline', 'icon' => '📝']]],
                'project' => [['name' => 'shop_production', 'database' => 'shop_production', 'databaseService' => 'postgres', 'redisIndex' => 3, 's3Bucket' => null, 'rotation' => ['state' => 'managed', 'nextRotation' => '2026-10-20T00:00:00Z'], 'clusterTool' => null]],
                'custom' => [],
            ],
        ])),
        '*top*pods*' => Process::result(output: "postgres-7d9f8b6c45-x8k2p 15m 64Mi\n"),
    ];
}

test('Plex Commons in the sidebar opens the first ready server', function () {
    $sandbox = plexSandbox();
    Process::fake(plexPageFakes());

    $this->get(route('plex'))->assertRedirect(route('servers.plex.index', 'workshop-demo'));

    File::deleteDirectory($sandbox['home']);
});

test('the Plex Commons page loads plex, services, and pod-metrics deferred props', function () {
    $sandbox = plexSandbox();
    File::put("{$sandbox['bin']}/kubectl", "#!/bin/sh\n");
    chmod("{$sandbox['bin']}/kubectl", 0755);
    Process::fake(plexPageFakes());

    $this->get(route('servers.plex.index', 'workshop-demo'))
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->component('plex/index')
            ->loadDeferredProps(fn (AssertableInertia $page) => $page
                ->where('plex.initialized', true)
                ->where('services.categories.0.active', 'postgres')
                ->where('services.categories.0.options.0.driver', 'postgres')
                ->where('plex.tenants.tool.0.name', 'outline_wiki')
                ->where('plex.tenants.tool.0.clusterTool.tool', 'notes')
                ->where('plex.tenants.tool.0.clusterTool.name', 'Outline')
                ->where('plex.tenants.project.0.name', 'shop_production')
                ->where('podMetrics.available', true)
                ->where('podMetrics.components.postgres.podCount', 1)));

    File::deleteDirectory($sandbox['home']);
});

test('a remote Plex Commons server gets an empty companions list — never a kubectl round-trip for a namespace that is never there', function () {
    $sandbox = plexSandbox();
    File::put("{$sandbox['bin']}/kubectl", "#!/bin/sh\n");
    chmod("{$sandbox['bin']}/kubectl", 0755);
    Process::fake(plexPageFakes());

    $this->get(route('servers.plex.index', 'workshop-demo'))
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->component('plex/index')
            ->where('companions', []));

    Process::assertNotRan(fn ($process) => str_contains((string) (is_array($process->command) ? implode(' ', $process->command) : $process->command), 'larakube-companions'));

    File::deleteDirectory($sandbox['home']);
});

test('a local Plex Commons server loads the installed companions deferred prop', function () {
    $sandbox = plexSandbox();
    File::put("{$sandbox['bin']}/kubectl", "#!/bin/sh\n");
    chmod("{$sandbox['bin']}/kubectl", 0755);
    Process::fake([
        ...plexPageFakes(),
        '*cloud:stacks*' => Process::result(output: json_encode(['success' => true, 'stacks' => [
            ['name' => 'orbstack', 'provider' => 'orbstack', 'kind' => 'local', 'region' => 'local', 'ip' => null, 'context' => 'orbstack', 'account' => null, 'projectId' => null, 'status' => 'ready'],
        ]])),
        '*deployment*' => Process::result(output: json_encode(['items' => [
            ['metadata' => ['name' => 'pgadmin'], 'spec' => ['replicas' => 1], 'status' => ['readyReplicas' => 1]],
        ]])),
    ]);

    $this->get(route('servers.plex.index', 'orbstack'))
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->component('plex/index')
            ->loadDeferredProps(fn (AssertableInertia $page) => $page
                ->where('companions.2.slug', 'pgadmin')
                ->where('companions.2.installed', true)));

    File::deleteDirectory($sandbox['home']);
});

test('adding a ready, inactive driver unions it with whatever is already active and runs plex:init', function () {
    $sandbox = plexSandbox();
    Process::fake(plexPageFakes());
    $fake = ChildProcess::fake();
    $bin = "{$sandbox['bin']}/larakube";

    $this->post(route('servers.plex.services.add', 'workshop-demo'), ['driver' => 'mysql'])
        ->assertRedirect();

    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:init', '--context=larakube-34.27.253.31', '--services=postgres,mysql', '--no-interaction',
    ]);
    expect(Run::sole()->kind)->toBe(RunKind::PlexInit);

    File::deleteDirectory($sandbox['home']);
});

test('adding a driver that is already active, or not yet provisionable, is rejected', function () {
    $sandbox = plexSandbox();
    Process::fake(plexPageFakes());
    ChildProcess::fake();

    // Already active.
    $this->post(route('servers.plex.services.add', 'workshop-demo'), ['driver' => 'postgres'])
        ->assertStatus(422);

    // Not ready (no memcached option in this fixture at all).
    $this->post(route('servers.plex.services.add', 'workshop-demo'), ['driver' => 'memcached'])
        ->assertStatus(422);

    expect(Run::count())->toBe(0);

    File::deleteDirectory($sandbox['home']);
});

test('refreshing Plex Commons forgets the cached report and re-syncs the persisted one', function () {
    $sandbox = plexSandbox();
    Process::fake(plexPageFakes());

    // A visit first (deferred props and all — they only resolve against
    // loadDeferredProps(), not a plain GET), so the persisted report exists
    // and is marked fresh. Otherwise "stale" before and after refresh would
    // look identical.
    $this->get(route('servers.plex.index', 'workshop-demo'))
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->loadDeferredProps(fn (AssertableInertia $page) => $page->where('plex.initialized', true)));
    $server = Server::firstWhere('context', 'larakube-34.27.253.31');
    expect($server->plex_sync_status)->toBe('fresh');

    $this->post(route('servers.plex.refresh', 'workshop-demo'))->assertRedirect();

    // QUEUE_CONNECTION=sync in tests, so the re-sync this dispatches has
    // already run by the time the request returns — ending fresh again
    // (not stuck on "stale"), proving the persisted row actually updates,
    // not just the old Cache key.
    $server->refresh();
    expect($server->plex_sync_status)->toBe('fresh')
        ->and($server->plex_last_synced_at)->not->toBeNull();

    File::deleteDirectory($sandbox['home']);
});

test('provisioning custom Commons credentials runs plex:provision', function () {
    $sandbox = plexSandbox();
    $stacks = mock(StackCatalog::class);
    $stacks->shouldReceive('find')->with('workshop-demo')->andReturn([
        'name' => 'workshop-demo',
        'provider' => 'gcp',
        'kind' => 'vps',
        'context' => 'larakube-34.27.253.31',
        'status' => 'ready',
        'account' => null,
        'projectId' => null,
    ]);
    app()->instance(StackCatalog::class, $stacks);

    $fake = ChildProcess::fake();
    $bin = "{$sandbox['bin']}/larakube";

    $this->post(route('servers.plex.provision', 'workshop-demo'), [
        'tenant' => 'my-side-project',
        'services' => ['db', 'redis'],
    ])->assertRedirect();

    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:provision', 'local', '--context=larakube-34.27.253.31', '--tenant=my-side-project', '--force', '--service=db', '--service=redis', '--no-interaction',
    ]);
    expect(Run::sole()->kind)->toBe(RunKind::PlexProvision);

    File::deleteDirectory($sandbox['home']);
});

test('evicting a tenant runs plex:evict', function () {
    $sandbox = plexSandbox();
    $stacks = mock(StackCatalog::class);
    $stacks->shouldReceive('find')->with('workshop-demo')->andReturn([
        'name' => 'workshop-demo',
        'provider' => 'gcp',
        'kind' => 'vps',
        'context' => 'larakube-34.27.253.31',
        'status' => 'ready',
        'account' => null,
        'projectId' => null,
    ]);
    app()->instance(StackCatalog::class, $stacks);

    $fake = ChildProcess::fake();
    $bin = "{$sandbox['bin']}/larakube";

    $this->post(route('servers.plex.tenants.evict', ['server' => 'workshop-demo', 'tenant' => 'outline_wiki']))->assertRedirect();

    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:evict', 'local', '--context=larakube-34.27.253.31', '--tenant=outline_wiki', '--force', '--no-interaction',
    ]);
    expect(Run::sole()->kind)->toBe(RunKind::PlexEvict);

    File::deleteDirectory($sandbox['home']);
});

test('rotating a tenant\'s credential runs plex:rotate scoped to its database', function () {
    $sandbox = plexSandbox();
    $stacks = mock(StackCatalog::class);
    $stacks->shouldReceive('find')->with('workshop-demo')->andReturn([
        'name' => 'workshop-demo',
        'provider' => 'gcp',
        'kind' => 'vps',
        'context' => 'larakube-34.27.253.31',
        'status' => 'ready',
        'account' => null,
        'projectId' => null,
    ]);
    app()->instance(StackCatalog::class, $stacks);

    $fake = ChildProcess::fake();
    $bin = "{$sandbox['bin']}/larakube";

    $this->post(route('servers.plex.tenants.rotate', ['server' => 'workshop-demo', 'tenant' => 'outline_wiki']))->assertRedirect();

    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:rotate', 'local', '--context=larakube-34.27.253.31', '--tenant=outline_wiki', '--only=db', '--force', '--no-interaction',
    ]);
    expect(Run::sole()->kind)->toBe(RunKind::PlexRotate);

    File::deleteDirectory($sandbox['home']);
});

test('a Plex run busts the cached report on completion, not when it starts', function () {
    // Busted on completion because the run is async — the state the click
    // triggers doesn't exist yet at click time, only once the run finishes.
    Cache::put('cluster-status:plex:larakube-34.27.253.31', ['initialized' => true], 600);

    $run = Run::create([
        'label' => 'Add mysql to the Commons on workshop-demo',
        'command' => ['larakube', 'plex:init'],
        'kind' => RunKind::PlexInit,
        'meta' => ['server' => 'workshop-demo', 'context' => 'larakube-34.27.253.31'],
    ]);
    event(new ProcessExited($run->alias(), 0));

    expect(Cache::has('cluster-status:plex:larakube-34.27.253.31'))->toBeFalse();
});

test('a stale, unreachable cluster still shows the last known report instead of going blank', function () {
    $sandbox = plexSandbox();
    $server = Server::create([
        'name' => 'workshop-demo', 'provider' => 'gcp', 'kind' => 'vps', 'context' => 'larakube-34.27.253.31', 'status' => 'ready',
        'plex_data' => ['initialized' => true, 'context' => 'larakube-34.27.253.31', 'services' => [], 'serviceCatalog' => [], 'tenants' => ['tool' => [], 'project' => [], 'custom' => []]],
        'plex_sync_status' => 'stale', 'plex_last_synced_at' => now()->subHours(2),
    ]);
    Process::fake(['*cloud:stacks*' => Process::result(output: json_encode(['success' => true, 'stacks' => [
        ['name' => 'workshop-demo', 'provider' => 'gcp', 'kind' => 'vps', 'region' => null, 'ip' => null, 'context' => 'larakube-34.27.253.31', 'account' => null, 'projectId' => null, 'status' => 'ready'],
    ]])), '*plex:show*' => Process::result(output: '', exitCode: 1), '*top*pods*' => Process::result(output: '')]);

    $this->get(route('servers.plex.index', 'workshop-demo'))
        ->assertInertia(fn (AssertableInertia $page) => $page
            ->component('plex/index')
            ->loadDeferredProps(fn (AssertableInertia $page) => $page
                ->where('plex.initialized', true)));

    $server->refresh();
    expect($server->plex_sync_status)->toBe('error');

    File::deleteDirectory($sandbox['home']);
});

test('a Plex run also dispatches a background re-sync of the persisted report', function () {
    Queue::fake();
    $server = Server::create(['name' => 'workshop-demo', 'provider' => 'gcp', 'kind' => 'vps', 'context' => 'larakube-34.27.253.31', 'status' => 'ready']);

    $run = Run::create([
        'label' => 'Add mysql to the Commons on workshop-demo',
        'command' => ['larakube', 'plex:init'],
        'kind' => RunKind::PlexInit,
        'meta' => ['server' => 'workshop-demo', 'context' => 'larakube-34.27.253.31'],
    ]);
    event(new ProcessExited($run->alias(), 0));

    Queue::assertPushed(SyncPlexJob::class, fn (SyncPlexJob $job): bool => $job->serverId === $server->id);
});

test('a PlexJoin/PlexLeave run has no context to bust, so it is a no-op here', function () {
    Cache::put('cluster-status:plex:larakube-34.27.253.31', ['initialized' => true], 600);

    $run = Run::create([
        'label' => 'Join Plex Commons',
        'command' => ['larakube', 'plex:join'],
        'kind' => RunKind::PlexJoin,
        'meta' => ['project' => '1'],
    ]);
    event(new ProcessExited($run->alias(), 0));

    expect(Cache::has('cluster-status:plex:larakube-34.27.253.31'))->toBeTrue();
});

function plexUpdateStacks(): void
{
    $stacks = mock(StackCatalog::class);
    $stacks->shouldReceive('find')->with('demo-vps')->andReturn([
        'name' => 'demo-vps',
        'provider' => 'gcp',
        'context' => 'larakube-34.27.253.31',
        'status' => 'ready',
        'ip' => null,
    ]);
    app()->instance(StackCatalog::class, $stacks);
}

test('Update runs plex:update, confirming the restarts the dialog already listed', function () {
    $sandbox = plexSandbox();
    plexUpdateStacks();
    $fake = ChildProcess::fake();

    $this->post(route('servers.plex.update', ['server' => 'demo-vps']))->assertRedirect();

    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        "{$sandbox['bin']}/larakube", 'plex:update', '--context=larakube-34.27.253.31', '--confirm-commons-restart', '--json', '--no-interaction',
    ]);
    expect(Run::sole()->kind)->toBe(RunKind::PlexUpdate)
        ->and(RunKind::PlexUpdate->changesPlex())->toBeTrue();
});

test('the outdated list comes from plex:outdated and is cached until a Plex run finishes', function () {
    plexSandbox();
    plexUpdateStacks();
    Process::fake([
        '*plex:outdated*' => Process::result(output: "progress\n".json_encode([
            'success' => true,
            'outdated' => [['service' => 'postgres', 'stateful' => true, 'from' => 'postgres:17.9', 'to' => 'pgvector/pgvector:0.8.7-pg17-trixie']],
        ])),
    ]);

    $this->getJson(route('servers.plex.outdated', ['server' => 'demo-vps']))
        ->assertOk()
        ->assertExactJson(['outdated' => [['service' => 'postgres', 'stateful' => true, 'from' => 'postgres:17.9', 'to' => 'pgvector/pgvector:0.8.7-pg17-trixie']]]);
    $this->getJson(route('servers.plex.outdated', ['server' => 'demo-vps']))->assertOk();

    Process::assertRanTimes(fn ($process) => str_contains(implode(' ', (array) $process->command), 'plex:outdated'), 1);

    app(ClusterStatus::class)->forgetPlex('larakube-34.27.253.31');
    $this->getJson(route('servers.plex.outdated', ['server' => 'demo-vps']))->assertOk();

    Process::assertRanTimes(fn ($process) => str_contains(implode(' ', (array) $process->command), 'plex:outdated'), 2);
});

test('an unreadable outdated report shows no Update rather than an error', function () {
    plexSandbox();
    plexUpdateStacks();
    Process::fake(['*plex:outdated*' => Process::result(output: '', exitCode: 1)]);

    $this->getJson(route('servers.plex.outdated', ['server' => 'demo-vps']))
        ->assertOk()
        ->assertExactJson(['outdated' => null]);
});

test('a card\'s Pause, Resume and Update act on that one service', function () {
    $sandbox = plexSandbox();
    plexUpdateStacks();
    $fake = ChildProcess::fake();
    $bin = "{$sandbox['bin']}/larakube";

    $this->post(route('servers.plex.stop', ['server' => 'demo-vps']), ['service' => 'postgres'])->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:stop', '--context=larakube-34.27.253.31', '--service=postgres', '--no-interaction',
    ]);

    $this->post(route('servers.plex.start', ['server' => 'demo-vps']), ['service' => 'postgres'])->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:start', '--context=larakube-34.27.253.31', '--service=postgres', '--no-interaction',
    ]);

    $this->post(route('servers.plex.update', ['server' => 'demo-vps']), ['service' => 'redis'])->assertRedirect();
    $fake->assertStarted(fn (array|string $cmd, string $alias, ?string $cwd, mixed ...$rest): bool => array_slice($cmd, 4) === [
        $bin, 'plex:update', '--context=larakube-34.27.253.31', '--service=redis', '--confirm-commons-restart', '--json', '--no-interaction',
    ]);

    expect(Run::query()->pluck('label')->all())->toBe([
        'Pause postgres on demo-vps',
        'Resume postgres on demo-vps',
        'Update redis on demo-vps',
    ]);
});

test('a service name that is not a plain slug is rejected', function () {
    plexSandbox();
    plexUpdateStacks();
    ChildProcess::fake();

    $this->post(route('servers.plex.stop', ['server' => 'demo-vps']), ['service' => 'postgres --all'])->assertSessionHasErrors('service');

    expect(Run::count())->toBe(0);
});

test('paused Commons services pass through from plex:show', function () {
    $parsed = app(ClusterStatus::class)->parsePlexReport([
        'initialized' => true,
        'services' => ['postgres' => ['enabled' => true, 'image' => 'pgvector/pgvector:0.8.7-pg17-trixie']],
        'paused' => ['postgres', 42],
        'tenants' => [],
    ]);

    expect($parsed['paused'])->toBe(['postgres'])
        ->and($parsed['services']['postgres']['image'])->toBe('pgvector/pgvector:0.8.7-pg17-trixie');
});
