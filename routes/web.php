<?php

use App\Http\Controllers\BackupController;
use App\Http\Controllers\CloudAccountController;
use App\Http\Controllers\CloudAuthController;
use App\Http\Controllers\CloudflareController;
use App\Http\Controllers\ClusterAccessController;
use App\Http\Controllers\ClusterToolController;
use App\Http\Controllers\ClusterToolEnvController;
use App\Http\Controllers\ClusterToolInspectController;
use App\Http\Controllers\CompanionController;
use App\Http\Controllers\ContextController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\DevBoxController;
use App\Http\Controllers\DiagnosticsController;
use App\Http\Controllers\DomainStatusController;
use App\Http\Controllers\DriveController;
use App\Http\Controllers\HelpController;
use App\Http\Controllers\LocalClusterController;
use App\Http\Controllers\LocalController;
use App\Http\Controllers\LocalSetupController;
use App\Http\Controllers\MailController;
use App\Http\Controllers\NotificationController;
use App\Http\Controllers\OnboardingController;
use App\Http\Controllers\OpenBaoController;
use App\Http\Controllers\OpenExternalController;
use App\Http\Controllers\PlexController;
use App\Http\Controllers\ProjectController;
use App\Http\Controllers\ProjectDotenvController;
use App\Http\Controllers\ProjectLiveReloadController;
use App\Http\Controllers\ProjectScalingController;
use App\Http\Controllers\QrCodeController;
use App\Http\Controllers\QuickActionController;
use App\Http\Controllers\ReadinessController;
use App\Http\Controllers\RunController;
use App\Http\Controllers\ServerController;
use App\Http\Controllers\SettingsController;
use App\Http\Controllers\SimulatorController;
use App\Http\Controllers\SsoController;
use App\Http\Controllers\SupabaseFunctionsController;
use App\Http\Controllers\SupabaseMcpController;
use App\Http\Controllers\ToolInstallController;
use App\Http\Controllers\TrayController;
use App\Http\Controllers\TunnelController;
use App\Http\Controllers\UninstallController;
use App\Http\Controllers\UpdatesController;
use App\Http\Controllers\WorkspaceController;
use App\Http\Controllers\WslSetupController;
use Illuminate\Foundation\Http\Middleware\HandlePrecognitiveRequests;
use Illuminate\Support\Facades\Route;

Route::get('/', [DashboardController::class, 'index'])->name('home');
Route::get('/dashboard', [DashboardController::class, 'index'])->name('dashboard');
Route::post('/local-cluster/wake', [LocalClusterController::class, 'wake'])->name('local-cluster.wake');

Route::get('/onboarding', [OnboardingController::class, 'show'])->name('onboarding');
Route::post('/onboarding/providers', [OnboardingController::class, 'setProviders'])->name('onboarding.providers');
Route::post('/onboarding/complete', [OnboardingController::class, 'complete'])->name('onboarding.complete');
Route::post('/onboarding/reset', [OnboardingController::class, 'reset'])->name('onboarding.reset');

Route::get('/readiness', [ReadinessController::class, 'show'])->name('readiness');
Route::post('/setup/cli/update', [ToolInstallController::class, 'updateCli'])->name('setup.cli.update');
Route::post('/setup/tools/{tool}/install', [ToolInstallController::class, 'store'])->name('setup.tools.install');
Route::post('/setup/tools/{tool}/update', [ToolInstallController::class, 'updateTool'])->name('setup.tools.update');
Route::get('/setup/tools/{tool}/status', [ReadinessController::class, 'toolStatus'])->name('setup.tools.status');
Route::get('/setup/wsl/progress', [WslSetupController::class, 'progress'])->name('setup.wsl.progress');
Route::post('/setup/wsl/{step}', [WslSetupController::class, 'store'])->whereIn('step', ['enable', 'download', 'import', 'update', 'backup', 'reset', 'restore'])->name('setup.wsl');
Route::post('/setup/local', [LocalSetupController::class, 'store'])->name('setup.local');
Route::post('/setup/terminal/install', [ReadinessController::class, 'installTerminal'])->name('setup.terminal.install');
Route::post('/setup/usage', [ReadinessController::class, 'setUsage'])->name('setup.usage');
Route::post('/setup/cli/channel', [ReadinessController::class, 'setChannel'])->name('setup.cli.channel');
Route::post('/setup/cloud/aws', [CloudAuthController::class, 'saveAws'])->name('setup.cloud.aws');
Route::post('/setup/cloud/gcp/login', [CloudAuthController::class, 'loginGcp'])->name('setup.cloud.gcp.login');
Route::get('/setup/cloud/gcp/login/{run}', [CloudAuthController::class, 'gcpLoginStatus'])->name('setup.cloud.gcp.login.status');
Route::post('/setup/cloud/gcp/login/{run}/code', [CloudAuthController::class, 'gcpLoginCode'])->name('setup.cloud.gcp.login.code');
Route::get('/setup/cloud/gcp/projects', [CloudAuthController::class, 'gcpProjects'])->name('setup.cloud.gcp.projects');
Route::post('/setup/cloud/gcp/project', [CloudAuthController::class, 'setGcpProject'])->name('setup.cloud.gcp.project');
Route::post('/setup/cloud/gcp/service-account', [CloudAuthController::class, 'saveGcpServiceAccount'])->name('setup.cloud.gcp.service_account');
Route::post('/setup/cloud/accounts/default', [CloudAccountController::class, 'setDefault'])->name('setup.cloud.accounts.default');
Route::post('/setup/cloud/accounts', [CloudAccountController::class, 'add'])->name('setup.cloud.accounts.add');
Route::delete('/setup/cloud/accounts', [CloudAccountController::class, 'remove'])->name('setup.cloud.accounts.remove');

Route::get('/servers', [ServerController::class, 'index'])->name('servers.index');
Route::get('/servers/create', [ServerController::class, 'create'])->name('servers.create');
Route::post('/servers', [ServerController::class, 'store'])
    ->middleware(HandlePrecognitiveRequests::class)
    ->name('servers.store');
Route::get('/servers/pick-key', [ServerController::class, 'pickKey'])->name('servers.pick_key');
Route::post('/servers/inspect-key', [ServerController::class, 'inspectKey'])->name('servers.inspect_key');
Route::get('/servers/provider-catalog/{provider}', [ServerController::class, 'providerCatalog'])->name('servers.provider_catalog');
Route::post('/cloudflare/verify-token', [CloudflareController::class, 'verifyToken'])->name('cloudflare.verify_token');
Route::post('/cloudflare/configure-r2', [CloudflareController::class, 'configureR2'])->name('cloudflare.configure_r2');
Route::post('/servers/{server}/migrate-state', [ServerController::class, 'migrateState'])->name('servers.migrate_state');

Route::pattern('server', '[a-z0-9][a-z0-9-]*');
Route::pattern('tool', '[a-z][a-z0-9-]*');

Route::get('/servers/health', [ServerController::class, 'health'])->name('servers.health');
Route::post('/servers/refresh', [ServerController::class, 'refresh'])->name('servers.refresh');
Route::get('/servers/{server}', [ServerController::class, 'show'])->name('servers.show');
Route::delete('/servers/{server}', [ServerController::class, 'destroy'])->name('servers.destroy');
Route::post('/servers/{server}/forget', [ServerController::class, 'forget'])->name('servers.forget');
Route::post('/servers/{server}/restart', [ServerController::class, 'restart'])->name('servers.restart');
Route::post('/servers/{server}/repair', [ServerController::class, 'repair'])->name('servers.repair');
Route::post('/servers/{server}/resize', [ServerController::class, 'resize'])->name('servers.resize');
Route::post('/servers/{server}/dns', [ServerController::class, 'connectDomain'])->name('servers.dns');
Route::delete('/servers/{server}/dns', [ServerController::class, 'disconnectDomain'])->name('servers.dns.disconnect');
Route::post('/servers/{server}/tls', [ServerController::class, 'enableSsl'])->name('servers.tls');
Route::post('/servers/{server}/tls/prune', [ServerController::class, 'pruneTls'])->name('servers.tls.prune');
Route::post('/servers/{server}/terminal', [ServerController::class, 'terminal'])->name('servers.terminal');
Route::post('/servers/{server}/plex/init', [PlexController::class, 'initServer'])->name('servers.plex.init');
Route::get('/servers/{server}/plex/outdated', [PlexController::class, 'outdated'])->name('servers.plex.outdated');
Route::post('/servers/{server}/plex/update', [PlexController::class, 'updateServer'])->name('servers.plex.update');
Route::post('/servers/{server}/plex/start', [PlexController::class, 'startServer'])->name('servers.plex.start');
Route::post('/servers/{server}/plex/stop', [PlexController::class, 'stopServer'])->name('servers.plex.stop');
Route::post('/servers/{server}/plex/refresh', [PlexController::class, 'refresh'])->name('servers.plex.refresh');
Route::post('/servers/{server}/plex/provision', [PlexController::class, 'provision'])->name('servers.plex.provision');
Route::post('/servers/{server}/plex/services', [PlexController::class, 'addService'])->name('servers.plex.services.add');
Route::post('/servers/{server}/plex/services/{service}/public-host', [PlexController::class, 'setPublicHost'])->where('service', '[a-z0-9-]+')->name('servers.plex.services.public-host');
Route::post('/servers/{server}/plex/tenants/{tenant}/evict', [PlexController::class, 'evictTenant'])->name('servers.plex.tenants.evict');
Route::post('/servers/{server}/plex/tenants/{tenant}/rotate', [PlexController::class, 'rotateTenant'])->name('servers.plex.tenants.rotate');
Route::get('/backups', [BackupController::class, 'entry'])->name('backups');
Route::get('/servers/{server}/backups', [BackupController::class, 'index'])->name('servers.backups.index');
Route::post('/servers/{server}/backups/refresh', [BackupController::class, 'refresh'])->name('servers.backups.refresh');
Route::post('/servers/{server}/backups/setup', [BackupController::class, 'setup'])->name('servers.backups.setup');
Route::post('/servers/{server}/backups/schedule', [BackupController::class, 'schedule'])->name('servers.backups.schedule');
Route::post('/servers/{server}/backups/unschedule', [BackupController::class, 'unschedule'])->name('servers.backups.unschedule');
Route::post('/servers/{server}/backups/run', [BackupController::class, 'run'])->name('servers.backups.run');
Route::post('/servers/{server}/backups/check', [BackupController::class, 'check'])->name('servers.backups.check');
Route::post('/servers/{server}/backups/restore', [BackupController::class, 'restore'])->name('servers.backups.restore');
Route::post('/servers/{server}/backups/prune', [BackupController::class, 'prune'])->name('servers.backups.prune');
Route::post('/servers/{server}/backups/prune-preview', [BackupController::class, 'prunePreview'])->name('servers.backups.prune_preview');
Route::post('/servers/{server}/backups/recovery-card', [BackupController::class, 'recoveryCard'])->name('servers.backups.recovery-card');
Route::post('/servers/{server}/access/grant', [ClusterAccessController::class, 'grant'])->name('servers.access.grant');
Route::post('/servers/{server}/access/revoke', [ClusterAccessController::class, 'revoke'])->name('servers.access.revoke');

Route::get('/dev-boxes', [DevBoxController::class, 'index'])->name('devboxes.index');
Route::get('/dev-boxes/pick-bundle', [DevBoxController::class, 'pickBundle'])->name('devboxes.pick-bundle');
Route::post('/dev-boxes/import', [DevBoxController::class, 'import'])->name('devboxes.import');
Route::get('/dev-boxes/create', [DevBoxController::class, 'create'])->name('devboxes.create');
Route::post('/dev-boxes', [DevBoxController::class, 'store'])
    ->middleware(HandlePrecognitiveRequests::class)
    ->name('devboxes.store');
Route::get('/dev-boxes/{box}', [DevBoxController::class, 'show'])->name('devboxes.show');
Route::post('/dev-boxes/{box}/export', [DevBoxController::class, 'export'])->name('devboxes.export');
Route::post('/dev-boxes/{box}/access/grant', [DevBoxController::class, 'grant'])->name('devboxes.access.grant');
Route::post('/dev-boxes/{box}/access/revoke', [DevBoxController::class, 'revoke'])->name('devboxes.access.revoke');
Route::post('/dev-boxes/{box}/update-cli', [DevBoxController::class, 'updateCli'])->name('devboxes.update-cli');
Route::get('/dev-boxes/{box}/projects/{project}', [DevBoxController::class, 'showProject'])->where('project', '[a-z0-9][a-z0-9-]*')->name('devboxes.projects.show');
Route::post('/dev-boxes/{box}/projects/{project}/{action}', [DevBoxController::class, 'operate'])->where('project', '[a-z0-9][a-z0-9-]*')->where('action', 'up|down|start|stop|deploy')->name('devboxes.operate');
Route::post('/dev-boxes/{box}/projects/{project}/environments', [DevBoxController::class, 'addEnvironment'])->where('project', '[a-z0-9][a-z0-9-]*')->name('devboxes.projects.environments.store');
Route::post('/dev-boxes/{box}/projects/{project}/scaling/replicas', [DevBoxController::class, 'scaleReplicas'])->where('project', '[a-z0-9][a-z0-9-]*')->name('devboxes.projects.scaling.replicas');
Route::post('/dev-boxes/{box}/projects/{project}/scaling/autoscale', [DevBoxController::class, 'scaleAutoscale'])->where('project', '[a-z0-9][a-z0-9-]*')->name('devboxes.projects.scaling.autoscale');
Route::post('/dev-boxes/{box}/projects/{project}/scaling/resources', [DevBoxController::class, 'scaleResources'])->where('project', '[a-z0-9][a-z0-9-]*')->name('devboxes.projects.scaling.resources');
Route::get('/dev-boxes/{box}/projects/{project}/dotenv/status', [DevBoxController::class, 'dotenvStatus'])->where('project', '[a-z0-9][a-z0-9-]*')->name('devboxes.projects.dotenv.status');
Route::post('/dev-boxes/{box}/projects/{project}/dotenv/push', [DevBoxController::class, 'dotenvPush'])->where('project', '[a-z0-9][a-z0-9-]*')->name('devboxes.projects.dotenv.push');
Route::post('/dev-boxes/{box}/projects/{project}/dotenv/pull', [DevBoxController::class, 'dotenvPull'])->where('project', '[a-z0-9][a-z0-9-]*')->name('devboxes.projects.dotenv.pull');
Route::get('/dev-boxes/{box}/projects/{project}/share-domain', [DevBoxController::class, 'shareDomainPage'])->where('project', '[a-z0-9][a-z0-9-]*')->name('devboxes.share-domain-page');
Route::post('/dev-boxes/{box}/domains', [DevBoxController::class, 'domains'])->name('devboxes.domains');
Route::post('/dev-boxes/{box}/projects/{project}/share-domain', [DevBoxController::class, 'shareDomain'])->where('project', '[a-z0-9][a-z0-9-]*')->name('devboxes.share-domain');
Route::delete('/dev-boxes/{box}/projects/{project}/share-domain', [DevBoxController::class, 'removeDomain'])->where('project', '[a-z0-9][a-z0-9-]*')->name('devboxes.remove-domain');

Route::pattern('box', '[a-z0-9][a-z0-9-]*');
Route::pattern('workspace', '[a-z0-9][a-z0-9-]*');
Route::get('/workspaces', [WorkspaceController::class, 'index'])->name('workspaces.index');
Route::post('/workspaces', [WorkspaceController::class, 'store'])->name('workspaces.store');
Route::post('/workspaces/{workspace}/suspend', [WorkspaceController::class, 'suspend'])->name('workspaces.suspend');
Route::post('/workspaces/{workspace}/resume', [WorkspaceController::class, 'resume'])->name('workspaces.resume');
Route::post('/workspaces/{workspace}/open', [WorkspaceController::class, 'open'])->name('workspaces.open');
Route::delete('/workspaces/{workspace}', [WorkspaceController::class, 'destroy'])->name('workspaces.destroy');

Route::get('/local', [LocalController::class, 'index'])->name('local.index');
Route::post('/local/health/refresh', [LocalController::class, 'refreshHealth'])->name('local.health.refresh');
Route::post('/local/certificates/prune', [LocalController::class, 'pruneCertificates'])->name('local.certificates.prune');
Route::get('/projects', [ProjectController::class, 'index'])->name('projects.index');
Route::post('/projects', [ProjectController::class, 'store'])->name('projects.store');
Route::post('/projects/clone', [ProjectController::class, 'clone'])->name('projects.clone');
Route::post('/projects/clone/dev-box', [ProjectController::class, 'cloneOnDevBox'])->name('projects.clone-dev-box');
Route::post('/projects/pick-folder', [ProjectController::class, 'pickParentFolder'])->name('projects.pick-folder');
Route::get('/projects/create', [ProjectController::class, 'create'])->name('projects.create');
Route::post('/projects/create/folder', [ProjectController::class, 'chooseFolder'])->name('projects.choose-folder');
Route::post('/projects/create', [ProjectController::class, 'scaffold'])->name('projects.scaffold');
Route::post('/projects/create/dev-box', [ProjectController::class, 'scaffoldOnDevBox'])->name('projects.scaffold-dev-box');
Route::post('/projects/local/stop-all', [ProjectController::class, 'stopAll'])->name('projects.stop-all');
Route::post('/projects/local/down-all', [ProjectController::class, 'downAll'])->name('projects.down-all');
Route::post('/projects/groups/{group}/up', [ProjectController::class, 'upGroup'])->name('projects.groups.up');
Route::post('/projects/groups/{group}/start', [ProjectController::class, 'startGroup'])->name('projects.groups.start');
Route::post('/projects/groups/{group}/stop', [ProjectController::class, 'stopGroup'])->name('projects.groups.stop');
Route::post('/projects/groups/{group}/down', [ProjectController::class, 'downGroup'])->name('projects.groups.down');
Route::post('/projects/groups/{group}/rename', [ProjectController::class, 'renameGroup'])->name('projects.groups.rename');
Route::post('/projects/groups/{group}/color', [ProjectController::class, 'updateGroupColor'])->name('projects.groups.color');
Route::get('/projects/{project}', [ProjectController::class, 'show'])->name('projects.show');
Route::get('/projects/{project}/live-reload', [ProjectLiveReloadController::class, 'show'])->name('projects.live-reload.show');
Route::post('/projects/{project}/live-reload', [ProjectLiveReloadController::class, 'update'])->name('projects.live-reload.update');
Route::delete('/projects/{project}', [ProjectController::class, 'destroy'])->name('projects.destroy');
Route::post('/projects/{project}/group', [ProjectController::class, 'updateGroup'])->name('projects.group');
Route::post('/projects/{project}/init', [ProjectController::class, 'init'])->name('projects.init');
Route::post('/projects/{project}/link', [ProjectController::class, 'link'])->name('projects.link');
Route::post('/projects/{project}/host', [ProjectController::class, 'host'])->name('projects.host');
Route::post('/projects/{project}/backing-services', [ProjectController::class, 'configureBackingServices'])->name('projects.backing-services');
Route::post('/projects/{project}/environment/remove', [ProjectController::class, 'removeEnvironment'])->name('projects.removeEnvironment');
Route::post('/projects/{project}/environment/destroy', [ProjectController::class, 'destroyEnvironment'])->name('projects.destroyEnvironment');
Route::post('/projects/{project}/ci', [ProjectController::class, 'configureCi'])->name('projects.ci');
Route::post('/projects/{project}/retry', [ProjectController::class, 'retry'])->name('projects.retry');
Route::post('/projects/{project}/folder', [ProjectController::class, 'showFolder'])->name('projects.folder');
Route::post('/projects/{project}/editor', [ProjectController::class, 'openInEditor'])->name('projects.editor');
Route::post('/projects/{project}/deploy', [ProjectController::class, 'deploy'])->name('projects.deploy');
Route::post('/projects/{project}/up', [ProjectController::class, 'up'])->name('projects.up');
Route::post('/projects/{project}/heal', [ProjectController::class, 'heal'])->name('projects.heal');
Route::post('/projects/{project}/down', [ProjectController::class, 'down'])->name('projects.down');
Route::post('/projects/{project}/start', [ProjectController::class, 'start'])->name('projects.start');
Route::post('/projects/{project}/stop', [ProjectController::class, 'stop'])->name('projects.stop');
Route::post('/projects/{project}/reload', [ProjectController::class, 'reload'])->name('projects.reload');
Route::post('/projects/{project}/preview/up', [ProjectController::class, 'previewUp'])->name('projects.preview.up');
Route::post('/projects/{project}/preview/down', [ProjectController::class, 'previewDown'])->name('projects.preview.down');
Route::post('/projects/{project}/tld', [ProjectController::class, 'tld'])->name('projects.tld');
Route::post('/projects/{project}/runtime', [ProjectController::class, 'updateRuntime'])->name('projects.runtime');
Route::post('/projects/{project}/features/add', [ProjectController::class, 'addFeature'])->name('projects.features.add');
Route::post('/projects/{project}/features/remove', [ProjectController::class, 'removeFeature'])->name('projects.features.remove');
Route::post('/projects/{project}/extensions/add', [ProjectController::class, 'addExtension'])->name('projects.extensions.add');
Route::post('/projects/{project}/extensions/remove', [ProjectController::class, 'removeExtension'])->name('projects.extensions.remove');
Route::post('/projects/{project}/k9s', [ProjectController::class, 'k9s'])->name('projects.k9s');
Route::get('/projects/{project}/logs', [ProjectController::class, 'logs'])->name('projects.logs');
Route::get('/projects/{project}/pods/{pod}/logs', [ProjectController::class, 'podLogs'])->name('projects.pods.logs');
Route::post('/projects/{project}/pods/{pod}/terminal', [ProjectController::class, 'podTerminal'])->name('projects.pods.terminal');
Route::post('/projects/{project}/pods/{pod}/restart', [ProjectController::class, 'restartPod'])->name('projects.pods.restart');
Route::post('/projects/{project}/plex/join', [PlexController::class, 'joinProject'])->name('projects.plex.join');
Route::get('/projects/{project}/services', [ProjectController::class, 'services'])->name('projects.services');
Route::post('/projects/{project}/plex/leave', [PlexController::class, 'leaveProject'])->name('projects.plex.leave');
Route::post('/projects/{project}/scaling/replicas', [ProjectScalingController::class, 'updateReplicas'])->name('projects.scaling.replicas');
Route::post('/projects/{project}/scaling/autoscale', [ProjectScalingController::class, 'updateAutoscale'])->name('projects.scaling.autoscale');
Route::post('/projects/{project}/scaling/resources', [ProjectScalingController::class, 'updateResources'])->name('projects.scaling.resources');
Route::get('/projects/{project}/dotenv/status', [ProjectDotenvController::class, 'status'])->name('projects.dotenv.status');
Route::post('/projects/{project}/dotenv/update', [ProjectDotenvController::class, 'update'])->name('projects.dotenv.update');
Route::post('/projects/{project}/dotenv/push', [ProjectDotenvController::class, 'push'])->name('projects.dotenv.push');
Route::post('/projects/{project}/dotenv/pull', [ProjectDotenvController::class, 'pull'])->name('projects.dotenv.pull');
Route::get('/projects/{project}/dotenv/classify', [ProjectDotenvController::class, 'classify'])->name('projects.dotenv.classify');
Route::post('/projects/{project}/dotenv/mark', [ProjectDotenvController::class, 'mark'])->name('projects.dotenv.mark');

Route::get('/plex', [PlexController::class, 'entry'])->name('plex');
Route::get('/servers/{server}/plex', [PlexController::class, 'index'])->name('servers.plex.index');

Route::get('/mail', [MailController::class, 'entry'])->name('mail');
Route::get('/servers/{server}/mail', [MailController::class, 'index'])->name('servers.mail.index');
Route::post('/servers/{server}/mail/refresh', [MailController::class, 'refresh'])->name('servers.mail.refresh');
Route::middleware(HandlePrecognitiveRequests::class)->group(function (): void {
    Route::post('/servers/{server}/mail/deploy', [MailController::class, 'deploy'])->name('servers.mail.deploy');
    Route::post('/servers/{server}/mail/accounts', [MailController::class, 'createAccount'])->name('servers.mail.accounts.store');
    Route::post('/servers/{server}/mail/accounts/password', [MailController::class, 'resetPassword'])->name('servers.mail.accounts.password');
    Route::delete('/servers/{server}/mail/accounts', [MailController::class, 'deleteAccount'])->name('servers.mail.accounts.destroy');
    Route::post('/servers/{server}/mail/domains', [MailController::class, 'addDomain'])->name('servers.mail.domains.store');
    Route::delete('/servers/{server}/mail/domains', [MailController::class, 'removeDomain'])->name('servers.mail.domains.destroy');
    Route::post('/servers/{server}/mail/relay', [MailController::class, 'configureRelay'])->name('servers.mail.relay.store');
    Route::post('/servers/{server}/mail/test', [MailController::class, 'sendTest'])->name('servers.mail.test');
});
Route::post('/servers/{server}/mail/sync-sso', [MailController::class, 'syncSso'])->name('servers.mail.sync-sso');
Route::get('/servers/{server}/mail/check-dns', [MailController::class, 'checkDns'])->name('servers.mail.check-dns');

Route::get('/drive', [DriveController::class, 'entry'])->name('drive');
Route::get('/servers/{server}/drive', [DriveController::class, 'index'])->name('servers.drive.index');
Route::post('/servers/{server}/drive/refresh', [DriveController::class, 'refresh'])->name('servers.drive.refresh');
Route::post('/servers/{server}/drive/deploy', [DriveController::class, 'deploy'])->name('servers.drive.deploy');
Route::post('/servers/{server}/drive/office/deploy', [DriveController::class, 'deployOffice'])->name('servers.drive.office.deploy');
Route::post('/servers/{server}/drive/extensions/install', [DriveController::class, 'installExtension'])->name('servers.drive.extensions.install');
Route::post('/servers/{server}/drive/extensions/uninstall', [DriveController::class, 'uninstallExtension'])->name('servers.drive.extensions.uninstall');
Route::post('/servers/{server}/drive/restart', [DriveController::class, 'restart'])->name('servers.drive.restart');
Route::delete('/servers/{server}/drive', [DriveController::class, 'destroy'])->name('servers.drive.destroy');

Route::get('/openbao', [OpenBaoController::class, 'entry'])->name('openbao');
Route::get('/servers/{server}/openbao', [OpenBaoController::class, 'index'])->name('servers.openbao.index');
Route::post('/servers/{server}/openbao/refresh', [OpenBaoController::class, 'refresh'])->name('servers.openbao.refresh');
Route::post('/servers/{server}/openbao/seal', [OpenBaoController::class, 'seal'])->name('servers.openbao.seal');
Route::post('/servers/{server}/openbao/unseal', [OpenBaoController::class, 'unseal'])->name('servers.openbao.unseal');
Route::post('/servers/{server}/openbao/rotate', [OpenBaoController::class, 'rotate'])->name('servers.openbao.rotate');
Route::post('/servers/{server}/openbao/grant', [OpenBaoController::class, 'grant'])->name('servers.openbao.grant');
Route::post('/servers/{server}/openbao/revoke', [OpenBaoController::class, 'revoke'])->name('servers.openbao.revoke');
Route::post('/servers/{server}/openbao/export', [OpenBaoController::class, 'export'])->name('servers.openbao.export');
Route::post('/servers/{server}/openbao/import', [OpenBaoController::class, 'import'])->name('servers.openbao.import');

Route::get('/sso', [SsoController::class, 'entry'])->name('sso');
Route::get('/servers/{server}/sso', [SsoController::class, 'index'])->name('servers.sso.index');
Route::post('/servers/{server}/sso/refresh', [SsoController::class, 'refresh'])->name('servers.sso.refresh');
Route::post('/servers/{server}/sso/wire', [SsoController::class, 'wire'])->name('servers.sso.wire');
Route::post('/servers/{server}/sso/unwire', [SsoController::class, 'unwire'])->name('servers.sso.unwire');
Route::post('/servers/{server}/sso/grant', [SsoController::class, 'grant'])->name('servers.sso.grant');
Route::post('/servers/{server}/sso/revoke', [SsoController::class, 'revoke'])->name('servers.sso.revoke');
Route::post('/servers/{server}/sso/create', [SsoController::class, 'create'])->name('servers.sso.create');
Route::post('/servers/{server}/sso/org', [SsoController::class, 'org'])->name('servers.sso.org');
Route::post('/servers/{server}/sso/org-grant', [SsoController::class, 'orgGrant'])->name('servers.sso.org-grant');
Route::post('/servers/{server}/sso/org-delete', [SsoController::class, 'deleteOrg'])->name('servers.sso.org-delete');
Route::post('/servers/{server}/sso/prune', [SsoController::class, 'prune'])->name('servers.sso.prune');

// Apps (App Store & Cluster Apps)
Route::get('/apps', [ClusterToolController::class, 'entry'])->name('apps');
Route::get('/servers/{server}/apps', [ClusterToolController::class, 'index'])->name('servers.apps.index');
Route::post('/servers/{server}/apps/refresh', [ClusterToolController::class, 'refresh'])->name('servers.apps.refresh');
Route::get('/servers/{server}/apps/{tool}', [ClusterToolController::class, 'show'])->name('servers.apps.show');
Route::get('/servers/{server}/apps/{tool}/credentials', [ClusterToolController::class, 'credentials'])->name('servers.apps.credentials');
Route::post('/servers/{server}/apps/{tool}', [ClusterToolController::class, 'store'])->name('servers.apps.store');
Route::post('/servers/{server}/apps/{tool}/rebind', [ClusterToolController::class, 'rebind'])->name('servers.apps.rebind');
Route::post('/servers/{server}/apps/{tool}/wire', [ClusterToolController::class, 'wire'])->name('servers.apps.wire');
Route::post('/servers/{server}/apps/{tool}/unwire', [ClusterToolController::class, 'unwire'])->name('servers.apps.unwire');
Route::delete('/servers/{server}/apps/{tool}', [ClusterToolController::class, 'destroy'])->name('servers.apps.destroy');
Route::get('/servers/{server}/apps/supabase/functions', [SupabaseFunctionsController::class, 'index'])->name('servers.apps.supabase.functions');
Route::post('/servers/{server}/apps/supabase/functions/deploy', [SupabaseFunctionsController::class, 'deploy'])->name('servers.apps.supabase.functions.deploy');
Route::post('/servers/{server}/apps/supabase/functions/delete', [SupabaseFunctionsController::class, 'destroy'])->name('servers.apps.supabase.functions.delete');
Route::get('/servers/{server}/apps/supabase/mcp', [SupabaseMcpController::class, 'show'])->name('servers.apps.supabase.mcp');
Route::post('/servers/{server}/apps/supabase/mcp/start', [SupabaseMcpController::class, 'start'])->name('servers.apps.supabase.mcp.start');
Route::post('/servers/{server}/apps/supabase/mcp/stop', [SupabaseMcpController::class, 'stop'])->name('servers.apps.supabase.mcp.stop');
Route::get('/servers/{server}/apps/{tool}/resources', [ClusterToolInspectController::class, 'resources'])->name('servers.apps.resources');
Route::post('/servers/{server}/apps/{tool}/resources/reveal', [ClusterToolInspectController::class, 'reveal'])->name('servers.apps.resources.reveal');
Route::get('/servers/{server}/apps/{tool}/logs', [ClusterToolInspectController::class, 'logs'])->name('servers.apps.logs');
Route::get('/servers/{server}/apps/{tool}/env', [ClusterToolEnvController::class, 'status'])->name('servers.apps.env.status');
Route::post('/servers/{server}/apps/{tool}/env', [ClusterToolEnvController::class, 'update'])->name('servers.apps.env.update');

// Legacy routes preserved for backward compatibility
Route::get('/tools', [ClusterToolController::class, 'entry'])->name('tools');
Route::get('/servers/{server}/tools', [ClusterToolController::class, 'index'])->name('servers.tools.index');
Route::get('/servers/{server}/check-dns', [ClusterToolController::class, 'checkDns'])->name('servers.tools.check-dns');
Route::get('/servers/{server}/domains', [ClusterToolController::class, 'domains'])->name('servers.domains');
Route::post('/servers/{server}/tools/refresh', [ClusterToolController::class, 'refresh'])->name('servers.tools.refresh');
Route::post('/servers/{server}/tools/update-all', [ClusterToolController::class, 'updateAll'])->name('servers.tools.update-all');
Route::get('/servers/{server}/tools/{tool}', [ClusterToolController::class, 'show'])->name('servers.tools.show');
Route::get('/servers/{server}/tools/{tool}/credentials', [ClusterToolController::class, 'credentials'])->name('servers.tools.credentials');
Route::post('/servers/{server}/tools/{tool}/wire', [ClusterToolController::class, 'wire'])->name('servers.tools.wire');
Route::post('/servers/{server}/tools/{tool}/unwire', [ClusterToolController::class, 'unwire'])->name('servers.tools.unwire');
Route::post('/servers/{server}/tools/{tool}', [ClusterToolController::class, 'store'])
    ->middleware(HandlePrecognitiveRequests::class)
    ->name('servers.tools.store');
Route::post('/servers/{server}/tools/{tool}/rebind', [ClusterToolController::class, 'rebind'])
    ->middleware(HandlePrecognitiveRequests::class)
    ->name('servers.tools.rebind');
Route::post('/servers/{server}/tools/{tool}/pause', [ClusterToolController::class, 'pause'])->name('servers.tools.pause');
Route::post('/servers/{server}/tools/{tool}/resume', [ClusterToolController::class, 'resume'])->name('servers.tools.resume');
Route::post('/servers/{server}/tools/{tool}/update', [ClusterToolController::class, 'update'])->name('servers.tools.update');
Route::delete('/servers/{server}/tools/{tool}', [ClusterToolController::class, 'destroy'])->name('servers.tools.destroy');
Route::get('/servers/{server}/tools/{tool}/env', [ClusterToolEnvController::class, 'status'])->name('servers.tools.env.status');
Route::post('/servers/{server}/tools/{tool}/env', [ClusterToolEnvController::class, 'update'])->name('servers.tools.env.update');
Route::get('/quick-actions/fields', [QuickActionController::class, 'fields'])->name('quick-actions.fields');
Route::get('/quick-actions/fit', [QuickActionController::class, 'fit'])->name('quick-actions.fit');
Route::post('/quick-actions/launch', [QuickActionController::class, 'launch'])->name('quick-actions.launch');

Route::post('/companions/add', [CompanionController::class, 'add'])->name('companions.add');
Route::post('/companions/remove', [CompanionController::class, 'remove'])->name('companions.remove');
Route::post('/companions/start', [CompanionController::class, 'start'])->name('companions.start');
Route::post('/companions/stop', [CompanionController::class, 'stop'])->name('companions.stop');
Route::post('/companions/update', [CompanionController::class, 'update'])->name('companions.update');

Route::get('/tunnels', [TunnelController::class, 'index'])->name('tunnels.index');
Route::post('/tunnels/start', [TunnelController::class, 'start'])->name('tunnels.start');
Route::post('/tunnels/stop', [TunnelController::class, 'stop'])->name('tunnels.stop');

Route::match(['get', 'post'], '/context/pick-file', [ContextController::class, 'pickFile'])->name('context.pick-file');
Route::post('/context/import', [ContextController::class, 'import'])->name('context.import');
Route::post('/context/switch', [ContextController::class, 'switchContext'])->name('context.switch');
Route::post('/context/backup', [ContextController::class, 'backup'])->name('context.backup');
Route::post('/context/restore', [ContextController::class, 'restore'])->name('context.restore');
Route::post('/context/remove', [ContextController::class, 'remove'])->name('context.remove');

Route::get('/diagnostics', DiagnosticsController::class)->name('diagnostics');
Route::post('/diagnostics/folder', [DiagnosticsController::class, 'folder'])->name('diagnostics.folder');
Route::get('/diagnostics/runtime', [DiagnosticsController::class, 'runtime'])->name('diagnostics.runtime');
Route::post('/diagnostics/queues/retry/{uuid?}', [DiagnosticsController::class, 'retryQueue'])->name('diagnostics.queues.retry');
Route::post('/diagnostics/queues/flush', [DiagnosticsController::class, 'flushQueue'])->name('diagnostics.queues.flush');
Route::post('/diagnostics/processes/{alias}/restart', [DiagnosticsController::class, 'restartProcess'])
    ->where('alias', '[a-zA-Z0-9._-]+')
    ->name('diagnostics.processes.restart');
Route::post('/diagnostics/processes/{alias}/stop', [DiagnosticsController::class, 'stopProcess'])
    ->where('alias', '[a-zA-Z0-9._-]+')
    ->name('diagnostics.processes.stop');
Route::get('/updates', [UpdatesController::class, 'status'])->name('updates.status');
Route::post('/updates/check', [UpdatesController::class, 'check'])->name('updates.check');
Route::post('/updates/install', [UpdatesController::class, 'install'])->name('updates.install');
Route::get('/help', [HelpController::class, 'show'])->name('help.show');
Route::get('/simulator', [SimulatorController::class, 'index'])->name('simulator.index');

Route::get('/settings', [SettingsController::class, 'show'])->name('settings.show');
Route::post('/settings', [SettingsController::class, 'update'])->name('settings.update');
Route::post('/settings/theme', [SettingsController::class, 'setTheme'])->name('settings.theme');
Route::post('/settings/demo-mode', [SettingsController::class, 'toggleDemoMode'])->name('settings.demo-mode');
Route::post('/settings/sync-cli', [SettingsController::class, 'syncCli'])->name('settings.sync-cli');
Route::post('/settings/bridge/{agent}', [SettingsController::class, 'bridge'])->name('settings.bridge');
Route::post('/settings/mcp-http', [SettingsController::class, 'updateMcpHttp'])->name('settings.mcp-http');
Route::post('/settings/mcp-http/regenerate-token', [SettingsController::class, 'regenerateMcpHttpToken'])->name('settings.mcp-http.regenerate-token');
Route::post('/uninstall', [UninstallController::class, 'execute'])->name('uninstall.execute');

Route::get('/tray', [TrayController::class, 'index'])->name('tray.index');
Route::get('/tray/data', [TrayController::class, 'data'])->name('tray.data');
Route::post('/tray/open-main', [TrayController::class, 'openMain'])->name('tray.open-main');
Route::post('/tray/open-settings', [TrayController::class, 'openSettings'])->name('tray.open-settings');
Route::post('/tray/open-project/{project}', [TrayController::class, 'openProject'])->name('tray.open-project');
Route::post('/tray/open-server/{server}', [TrayController::class, 'openServer'])->name('tray.open-server');
Route::post('/tray/open-editor/{project}', [TrayController::class, 'openEditor'])->name('tray.open-editor');
Route::post('/tray/projects/{project}/toggle', [TrayController::class, 'toggleProject'])->name('tray.project.toggle');
Route::post('/tray/stop-all', [TrayController::class, 'stopAll'])->name('tray.stop-all');
Route::post('/tray/settings', [TrayController::class, 'saveSettings'])->name('tray.settings');

Route::post('/open', OpenExternalController::class)->name('open');
Route::get('/api/qr', [QrCodeController::class, 'show'])->name('api.qr');
Route::get('/domains/status', [DomainStatusController::class, 'show'])->name('domains.status');

Route::get('/runs', [RunController::class, 'index'])->name('runs.index');
Route::get('/runs/{run}', [RunController::class, 'show'])->name('runs.show');
Route::get('/runs/{run}/stream', [RunController::class, 'stream'])->name('runs.stream');
Route::post('/runs/{run}/detach', [RunController::class, 'detach'])->name('runs.detach');
Route::post('/runs/{run}/cancel', [RunController::class, 'cancel'])->name('runs.cancel');
Route::post('/runs/{run}/reveal', [RunController::class, 'reveal'])->name('runs.reveal');
Route::get('/runs/{run}/file', [RunController::class, 'fileContent'])->name('runs.file');

Route::post('/notifications/read-all', [NotificationController::class, 'markAllAsRead'])->name('notifications.read-all');
Route::post('/notifications/{notification}/read', [NotificationController::class, 'markAsRead'])->name('notifications.read');
Route::delete('/notifications/{notification}', [NotificationController::class, 'destroy'])->name('notifications.destroy');
