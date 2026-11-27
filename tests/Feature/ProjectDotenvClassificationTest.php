<?php

use App\Models\Project;
use App\Services\LaraKube\ToolLocator;
use Illuminate\Process\PendingProcess;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Process;

/**
 * Isolated HOME + project dir for ProjectDotenv classification and env:mark tests.
 *
 * @return array{home: string, bin: string, app: string}
 */
function dotenvClassificationSandbox(): array
{
    $home = storage_path('framework/testing/home-'.bin2hex(random_bytes(6)));
    $bin = "{$home}/bin";
    $app = "{$home}/code/classifier-app";
    File::ensureDirectoryExists($bin);
    File::ensureDirectoryExists($app);
    File::put("{$bin}/larakube", "#!/bin/sh\n");
    chmod("{$bin}/larakube", 0755);
    $_SERVER['HOME'] = realpath($home);
    app()->instance(ToolLocator::class, new ToolLocator([$bin]));

    return ['home' => realpath($home), 'bin' => $bin, 'app' => realpath($app)];
}

test('dotenv status surfaces CLI owner, secret, build, and reason metadata', function (): void {
    $sandbox = dotenvClassificationSandbox();
    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'classifier-app',
        'environments' => ['production' => []],
    ]));

    $project = Project::create(['path' => $sandbox['app']]);

    Process::fake([
        '*dotenv*production*--json*' => Process::result(output: json_encode([
            'success' => true,
            'environment' => 'production',
            'namespace' => 'classifier-app-production',
            'items' => [
                [
                    'key' => 'DB_PASSWORD',
                    'status' => 'in-sync',
                    'owner' => 'managed',
                    'secret' => true,
                    'build' => false,
                    'reason' => 'plex-managed',
                    'isSecret' => true,
                    'isExcluded' => true,
                    'local' => '••••••',
                    'cluster' => '••••••',
                ],
                [
                    'key' => 'VITE_APP_NAME',
                    'status' => 'only local',
                    'owner' => 'app',
                    'secret' => false,
                    'build' => true,
                    'reason' => 'framework-prefix:VITE_',
                    'isSecret' => false,
                    'isExcluded' => false,
                    'local' => 'Shop',
                    'cluster' => null,
                ],
            ],
            'summary' => ['drift' => 0, 'onlyLocal' => 1, 'onlyCluster' => 0, 'hidden' => 0, 'inSync' => 1, 'rotated' => 0, 'canReadSecrets' => true],
        ])),
    ]);

    $this->getJson(route('projects.dotenv.status', ['project' => $project, 'environment' => 'production']))
        ->assertOk()
        ->assertJsonPath('status.items.0.owner', 'managed')
        ->assertJsonPath('status.items.0.reason', 'plex-managed')
        ->assertJsonPath('status.items.1.owner', 'app')
        ->assertJsonPath('status.items.1.build', true)
        ->assertJsonPath('status.items.1.reason', 'framework-prefix:VITE_');

    File::deleteDirectory($sandbox['home']);
});

test('dotenv classify forwards key and optional value to larakube dotenv --classify', function (): void {
    $sandbox = dotenvClassificationSandbox();
    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'classifier-app',
        'environments' => ['production' => []],
    ]));

    $project = Project::create(['path' => $sandbox['app']]);

    Process::fake([
        '*dotenv*--classify=STRIPE_TOKEN*' => Process::result(output: json_encode([
            'success' => true,
            'environment' => 'production',
            'key' => 'STRIPE_TOKEN',
            'owner' => 'app',
            'managed' => false,
            'secret' => true,
            'build' => false,
            'reason' => 'name:TOKEN',
        ])),
        '*dotenv*--classify=DATABASE_URL*' => Process::result(output: json_encode([
            'success' => true,
            'environment' => 'production',
            'key' => 'DATABASE_URL',
            'owner' => 'app',
            'managed' => false,
            'secret' => true,
            'build' => false,
            'reason' => 'value:url-credentials',
        ])),
    ]);

    $this->getJson(route('projects.dotenv.classify', ['project' => $project, 'environment' => 'production', 'key' => 'STRIPE_TOKEN']))
        ->assertOk()
        ->assertJsonPath('classification.secret', true)
        ->assertJsonPath('classification.reason', 'name:TOKEN');

    $this->getJson(route('projects.dotenv.classify', [
        'project' => $project,
        'environment' => 'production',
        'key' => 'DATABASE_URL',
        'value' => 'postgres://u:p@h/db',
    ]))
        ->assertOk()
        ->assertJsonPath('classification.reason', 'value:url-credentials');

    $this->getJson(route('projects.dotenv.classify', ['project' => $project, 'environment' => 'production', 'key' => '1BAD']))
        ->assertUnprocessable();

    Process::assertRan(fn (PendingProcess $process) => is_array($process->command)
        && in_array('--classify=DATABASE_URL', $process->command, true)
        && in_array('--value=postgres://u:p@h/db', $process->command, true));

    File::deleteDirectory($sandbox['home']);
});

test('dotenv mark invokes larakube env:mark and refreshes dotenv status', function (): void {
    $sandbox = dotenvClassificationSandbox();
    File::put("{$sandbox['app']}/.larakube.json", json_encode([
        'name' => 'classifier-app',
        'environments' => ['production' => []],
    ]));

    $project = Project::create(['path' => $sandbox['app']]);

    Process::fake([
        '*env:mark*' => Process::result(output: json_encode([
            'success' => true,
            'key' => 'ALGOLIA_API_KEY',
            'override' => ['secret' => false, 'build' => true],
            'classification' => [
                'managed' => false,
                'secret' => false,
                'build' => true,
                'reason' => 'override',
            ],
        ])),
        '*dotenv*production*--json*' => Process::result(output: json_encode([
            'success' => true,
            'environment' => 'production',
            'namespace' => 'classifier-app-production',
            'items' => [
                [
                    'key' => 'ALGOLIA_API_KEY',
                    'status' => 'only local',
                    'owner' => 'app',
                    'secret' => false,
                    'build' => true,
                    'reason' => 'override',
                    'isSecret' => false,
                    'isExcluded' => false,
                    'local' => 'search-key',
                    'cluster' => null,
                ],
            ],
            'summary' => ['drift' => 0, 'onlyLocal' => 1, 'onlyCluster' => 0, 'hidden' => 0, 'inSync' => 0, 'rotated' => 0, 'canReadSecrets' => true],
        ])),
    ]);

    $this->postJson(route('projects.dotenv.mark', $project), [
        'environment' => 'production',
        'key' => 'ALGOLIA_API_KEY',
        'action' => 'setting-build',
    ])
        ->assertOk()
        ->assertJsonPath('success', true)
        ->assertJsonPath('result.classification.reason', 'override')
        ->assertJsonPath('status.items.0.build', true);

    $this->postJson(route('projects.dotenv.mark', $project), [
        'environment' => 'production',
        'key' => 'ALGOLIA_API_KEY',
        'action' => 'bogus',
    ])->assertUnprocessable();

    Process::assertRan(fn (PendingProcess $process) => is_array($process->command)
        && in_array('env:mark', $process->command, true)
        && in_array('ALGOLIA_API_KEY', $process->command, true)
        && in_array('--setting', $process->command, true)
        && in_array('--build', $process->command, true));

    File::deleteDirectory($sandbox['home']);
});
