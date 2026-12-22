<?php

use App\Enums\RunKind;
use App\Models\Run;
use App\Services\LaraKube\ClusterStatus;
use App\Services\LaraKube\ToolLocator;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Process;
use Native\Desktop\Facades\ChildProcess;

function leftoversCli(): string
{
    $directory = storage_path('framework/testing/bin-'.bin2hex(random_bytes(6)));
    File::ensureDirectoryExists($directory);
    File::put("{$directory}/larakube", "#!/bin/sh\n");
    chmod("{$directory}/larakube", 0755);

    app()->instance(ToolLocator::class, new ToolLocator([$directory]));

    return $directory;
}

test('cleaning up leftovers starts cluster:tidy:apply on the server', function () {
    $bin = leftoversCli();
    Process::fake(['*cloud:stacks*' => Process::result(output: json_encode(['success' => true, 'stacks' => [
        ['name' => 'workshop-demo', 'provider' => 'do', 'kind' => 'vps', 'region' => 'sgp1', 'ip' => '203.0.113.21', 'context' => 'larakube-203.0.113.21', 'account' => null, 'projectId' => null, 'status' => 'ready'],
    ]]))]);
    $fake = ChildProcess::fake();

    $this->post(route('servers.leftovers.clean', 'workshop-demo'))->assertRedirect(route('runs.show', Run::sole()));

    expect(Run::sole()->kind)->toBe(RunKind::CleanLeftovers);
    $fake->assertStarted(fn (array|string $cmd, mixed ...$rest): bool => array_slice($cmd, 4) === ["{$bin}/larakube", 'cluster:tidy:apply', '--context=larakube-203.0.113.21', '--force', '--no-interaction']);

    File::deleteDirectory($bin);
});

test('the leftovers report comes from cluster:tidy', function () {
    $bin = leftoversCli();
    Process::fake(['*cluster:tidy*' => Process::result(output: json_encode([
        'success' => true,
        'context' => 'ctx',
        'namespaces' => [['name' => 'gone-production', 'state' => 'empty', 'removable' => true, 'contents' => []]],
        'pods' => [],
    ]))]);

    expect(app(ClusterStatus::class)->leftovers('ctx'))->toBe([
        'namespaces' => [['name' => 'gone-production', 'state' => 'empty', 'removable' => true, 'contents' => []]],
        'pods' => [],
    ]);

    Process::fake(['*cluster:tidy*' => Process::result(output: '', exitCode: 1)]);
    expect(app(ClusterStatus::class)->leftovers('ctx'))->toBeNull();

    File::deleteDirectory($bin);
});
