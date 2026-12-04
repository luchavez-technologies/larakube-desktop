<?php

use App\Enums\RunKind;
use App\Enums\RunStatus;
use App\Events\RunFinished;
use App\Listeners\AttachServerToCloud;
use App\Models\Run;
use App\Services\LaraKube\CliRunner;
use App\Support\CloudAttachLink;

function attachLink(string $cloud = 'https://cloud.larakube.app', string $name = 'plain-vps'): string
{
    return 'larakube://servers/attach?'.http_build_query(['token' => 'lkc_attach_'.str_repeat('a', 40), 'cloud' => $cloud, 'name' => $name]);
}

beforeEach(fn () => config(['services.cloud.url' => 'https://cloud.larakube.app']));

test('only links for the Cloud this Desktop uses are accepted', function (): void {
    expect(CloudAttachLink::parse(attachLink()))->toMatchArray(['name' => 'plain-vps', 'cloud' => 'https://cloud.larakube.app'])
        ->and(CloudAttachLink::parse(attachLink('https://evil.example.com')))->toBeNull()
        ->and(CloudAttachLink::parse(attachLink(name: 'Bad Name')))->toBeNull()
        ->and(CloudAttachLink::parse('larakube://servers/attach?token=nope&cloud=https://cloud.larakube.app&name=x'))->toBeNull()
        ->and(CloudAttachLink::parse('https://cloud.larakube.app/servers/attach'))->toBeNull();
});

test('the create form is pre-filled from a held link, and never shows the code', function (): void {
    CloudAttachLink::hold(CloudAttachLink::parse(attachLink()));

    $this->get(route('servers.create', ['cloud_attach' => 'plain-vps']))
        ->assertOk()
        ->assertInertia(fn ($page) => $page->where('cloudAttach', ['name' => 'plain-vps', 'cloud' => 'cloud.larakube.app']))
        ->assertDontSee('lkc_attach_');
});

test('a finished setup sent from Cloud attaches the server with the code in the environment only', function (): void {
    CloudAttachLink::hold(CloudAttachLink::parse(attachLink()));
    CloudAttachLink::holdPassphrase('plain-vps', 'secret-passphrase');

    $run = Run::create([
        'label' => 'Provision existing server plain-vps',
        'kind' => RunKind::CreateServer,
        'subject' => 'plain-vps',
        'server_name' => 'plain-vps',
        'status' => RunStatus::Succeeded,
        'command' => ['cloud:init'],
        'meta' => ['cloudAttach' => 'plain-vps', 'sshHost' => '203.0.113.9', 'sshUser' => 'root', 'sshKey' => '/Users/me/.ssh/id_ed25519', 'sshPort' => '22'],
    ]);

    $runner = mock(CliRunner::class);
    $runner->shouldReceive('start')->once()->withArgs(function (...$args): bool {
        $named = (new ReflectionMethod(CliRunner::class, 'start'))->getParameters();
        $values = array_combine(array_map(fn ($p) => $p->getName(), array_slice($named, 0, count($args))), $args);

        return $values['kind'] === RunKind::AttachServerToCloud
            && in_array('--context=plain-vps', $values['arguments'], true)
            && in_array('--ssh-host=203.0.113.9', $values['arguments'], true)
            && ! str_contains(implode(' ', $values['arguments']), 'lkc_attach_')
            && $values['secretEnvironment']['LARAKUBE_ATTACH_TOKEN'] === 'lkc_attach_'.str_repeat('a', 40)
            && $values['secretEnvironment']['LARAKUBE_SSH_PASSPHRASE'] === 'secret-passphrase';
    })->andReturn(new Run);

    (new AttachServerToCloud($runner))->handle(new RunFinished($run));

    expect(CloudAttachLink::pending('plain-vps'))->toBeNull();
});

test('ordinary server setups are left alone', function (): void {
    $run = Run::create([
        'label' => 'Provision existing server other',
        'kind' => RunKind::CreateServer,
        'subject' => 'other',
        'status' => RunStatus::Succeeded,
        'command' => ['cloud:init'],
    ]);

    $runner = mock(CliRunner::class);
    $runner->shouldNotReceive('start');

    (new AttachServerToCloud($runner))->handle(new RunFinished($run));
});
