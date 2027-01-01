<?php

namespace App\Http\Controllers;

use App\Enums\RunKind;
use App\Enums\RunStatus;
use App\Models\LocalClusterState;
use App\Models\Project;
use App\Models\ProjectGroup;
use App\Models\Run;
use App\Models\Server;
use App\Services\EditorLauncher;
use App\Services\FolderPicker;
use App\Services\LaraKube\CliRunner;
use App\Services\LaraKube\ClusterMetrics;
use App\Services\LaraKube\ClusterStatus;
use App\Services\LaraKube\DevBoxShell;
use App\Services\LaraKube\DomainCatalog;
use App\Services\LaraKube\FleetMetrics;
use App\Services\LaraKube\FrameworkCatalog;
use App\Services\LaraKube\FrameworkForm;
use App\Services\LaraKube\GlobalSettings;
use App\Services\LaraKube\HealthPing;
use App\Services\LaraKube\LaravelOptions;
use App\Services\LaraKube\LocalCluster;
use App\Services\LaraKube\PlexCatalog;
use App\Services\LaraKube\ProjectCompanions;
use App\Services\LaraKube\ProjectInspector;
use App\Services\LaraKube\ProjectPods;
use App\Services\LaraKube\ProjectServices;
use App\Services\LaraKube\ProjectWorkloadStatus;
use App\Services\LaraKube\ReadinessCheck;
use App\Services\LaraKube\StackCatalog;
use App\Services\LaraKube\ToolLocator;
use App\Services\Runtime\WslDistro;
use App\Services\TerminalLauncher;
use App\Services\Wsl;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;
use Native\Desktop\Facades\Shell;

/**
 * Apps the user deploys. Every step runs the LaraKube CLI inside the project
 * folder, against its `production` environment.
 */
class ProjectController extends Controller
{
    public const ENVIRONMENT = 'production';

    /** The Let's Encrypt email last used for a new Laravel app, prefilled next time. */
    private const EMAIL_CACHE_KEY = 'desktop.new-app.email';

    private ToolLocator $locator;

    private ProjectWorkloadStatus $workloadStatus;

    public function __construct(
        private ProjectInspector $inspector,
        ?ToolLocator $locator = null,
        ?ProjectWorkloadStatus $workloadStatus = null,
    ) {
        $this->locator = $locator ?? app(ToolLocator::class);
        $this->workloadStatus = $workloadStatus ?? app(ProjectWorkloadStatus::class);
    }

    private function hostPath(string $path): string
    {
        return $this->locator->isWindows() ? WslDistro::toWindows($path) : $path;
    }

    private function canonicalPath(string $path): string
    {
        if ($this->locator->isWindows()) {
            return WslDistro::toLinux($path);
        }

        return realpath($path) ?: $path;
    }

    public function index(Request $request, ToolLocator $locator): Response
    {
        // The latest create run per project: keyBy keeps the last of each subject.
        $scaffolds = Run::query()->where('kind', RunKind::NewProject)->orderBy('id')->get(['subject', 'project_id', 'status'])->keyBy(fn (Run $r) => $r->project_id ? "project:{$r->project_id}" : (string) $r->subject);

        $activeRuns = Run::query()
            ->where('status', RunStatus::Running)
            ->whereIn('kind', [
                RunKind::UpProject,
                RunKind::DownProject,
                RunKind::StartProject,
                RunKind::StopProject,
            ])
            ->get()
            ->keyBy(fn (Run $r) => (int) ($r->project_id ?: (str_starts_with((string) $r->subject, 'project:') ? substr((string) $r->subject, 8) : 0)));

        $workloads = $this->localWorkloadStatuses($locator);

        $servers = Server::query()->get(['id', 'name', 'ip', 'context', 'provider']);
        $serverByIp = $servers->whereNotNull('ip')->keyBy('ip');
        $serverByContext = $servers->whereNotNull('context')->keyBy('context');

        $stacks = app(StackCatalog::class)->all() ?? [];
        $stackByIp = collect($stacks)->filter(fn (array $s): bool => ! empty($s['ip']))->keyBy('ip');
        $stackByContext = collect($stacks)->filter(fn (array $s): bool => ! empty($s['context']))->keyBy('context');

        $distroRunning = ! $locator->isWindows() || app(Wsl::class)->distroIsRunning();

        $projects = Project::query()->visible()->with('server')->latest('id')->get()->map(function (Project $project) use ($scaffolds, $activeRuns, $workloads, $serverByIp, $serverByContext, $stackByIp, $stackByContext, $distroRunning): array {
            $inspection = $this->inspector->inspect($project->path, allowWslFilesystem: $distroRunning, projectModel: $project);
            $activeRun = $activeRuns->get($project->id);

            $matchedServer = $project->server !== null
                ? $project->server
                : (($inspection['serverIp'] ? $serverByIp->get($inspection['serverIp']) : null)
                    ?? ($inspection['serverContext'] ? $serverByContext->get($inspection['serverContext']) : null));

            $matchedStack = ($inspection['serverIp'] ? $stackByIp->get($inspection['serverIp']) : null)
                ?? ($inspection['serverContext'] ? $stackByContext->get($inspection['serverContext']) : null);

            $serverName = $matchedServer !== null
                ? $matchedServer->name
                : ($matchedStack !== null ? $matchedStack['name'] : null);

            $serverProvider = $matchedServer !== null
                ? $matchedServer->provider
                : ($matchedStack !== null ? $matchedStack['provider'] : null);

            return [
                'id' => $project->id,
                'group' => $project->group,
                'serverName' => $serverName,
                'serverProvider' => $serverProvider,
                'scaffoldStatus' => $scaffolds->get("project:{$project->id}")?->status,
                'localStatus' => $this->resolveLocalStatus($project, $inspection, $activeRun, $workloads),
                'activeRun' => $activeRun ? [
                    'id' => $activeRun->id,
                    'label' => $activeRun->label,
                    'kind' => $activeRun->kind?->value,
                    'status' => $activeRun->status->value,
                ] : null,
            ] + $inspection;
        })->all();

        return Inertia::render('projects/index', [
            'projects' => $projects,
            'groupColors' => ProjectGroup::query()->visible()->whereNotNull('color')->pluck('color', 'name'),
            'hasActiveRuns' => $activeRuns->isNotEmpty(),
            // Kept fresh by SyncLocalClusterJob; true only on Windows, once WSL has idled LaraKube Linux out.
            'localAsleep' => LocalClusterState::current()->status === LocalCluster::ASLEEP_STATUS,
            // Dev boxes to switch to (experimental), and the apps on the chosen one, asked of the box itself.
            'devBoxes' => Inertia::defer(fn (): array => $this->readyDevBoxNames(), 'devBoxes'),
            'box' => $this->chosenDevBox($request),
            'boxProjects' => Inertia::defer(function () use ($request): ?array {
                $box = $this->chosenDevBox($request);
                $stack = $box === null ? null : collect(app(StackCatalog::class)->devBoxes() ?? [])->firstWhere('name', $box);

                if ($stack === null || $stack['status'] !== 'ready') {
                    return null;
                }

                $result = app(DevBoxShell::class)->json($stack, ['project:list', '--json']);

                return is_array($result['projects'] ?? null) ? array_values($result['projects']) : null;
            }, 'boxProjects'),
            'hasRunningLocal' => collect($projects)->some(fn (array $p): bool => $p['localStatus']['state'] === 'running'),
            'defaultParent' => $this->locator->defaultProjectsDirectory(),
            'editors' => app(EditorLauncher::class)->available(),
            'defaultEditor' => rescue(fn () => app(GlobalSettings::class)->getDefaultEditor(), 'vscode', false),
        ]);
    }

    public function store(Request $request, FolderPicker $picker): RedirectResponse|JsonResponse
    {
        $defaultPath = $this->hostPath($this->locator->defaultProjectsDirectory());
        $path = $picker->pick('Choose your app folder', $defaultPath);

        if ($request->wantsJson()) {
            if ($path === null) {
                return response()->json(['path' => null]);
            }

            if (! $this->insideHome($path)) {
                return response()->json(['path' => null, 'error' => 'Choose a folder inside your home folder.'], 422);
            }

            $canonical = $this->canonicalPath($path);
            $project = Project::firstOrCreate(['path' => $canonical]);

            return response()->json([
                'path' => $canonical,
                'redirect' => route('projects.show', $project),
            ]);
        }

        if ($path === null) {
            return back();
        }

        if (! $this->insideHome($path)) {
            return back()->withErrors(['path' => 'Choose a folder inside your home folder.']);
        }

        $canonical = $this->canonicalPath($path);
        $project = Project::firstOrCreate(['path' => $canonical]);

        return to_route('projects.show', $project);
    }

    /** @return list<string> the names of the dev boxes that can be switched to, none unless experimental features are on */
    private function readyDevBoxNames(): array
    {
        if (! app(GlobalSettings::class)->experimental()) {
            return [];
        }

        return array_values(array_map(
            fn (array $box): string => $box['name'],
            array_filter(app(StackCatalog::class)->devBoxes() ?? [], fn (array $box): bool => $box['status'] === 'ready'),
        ));
    }

    /** The dev box named in ?box=, when the feature is on and the name is a plain one. */
    private function chosenDevBox(Request $request): ?string
    {
        $box = $request->query('box');

        return is_string($box) && preg_match('/^[a-z0-9][a-z0-9-]*$/', $box) === 1 && app(GlobalSettings::class)->experimental() ? $box : null;
    }

    public function create(Request $request, FrameworkCatalog $frameworks, LocalCluster $local, ClusterStatus $status): Response
    {
        $defaultParent = $this->locator->defaultProjectsDirectory();
        $parent = (string) $request->query('parent', '');
        $canonicalParent = $parent !== '' ? $this->canonicalPath($parent) : '';
        $resolvedParent = $canonicalParent !== '' && $this->insideHome($canonicalParent, allowHome: true) && is_dir($this->hostPath($canonicalParent))
            ? $canonicalParent
            : $defaultParent;
        $requestedFramework = (string) $request->query('framework', '');
        $offered = array_column($frameworks->visible(), 'slug');
        $defaultFramework = in_array($requestedFramework, $offered, true) ? $requestedFramework : 'laravel';

        return Inertia::render('projects/create', [
            'catalog' => Inertia::defer(fn (): ?array => $frameworks->catalog() === null ? null : [
                'categories' => $frameworks->catalog()['categories'],
                'frameworks' => $frameworks->visible(),
            ]),
            // The local Commons as it is now, so the form can say what creating the app will start.
            'commons' => Inertia::defer(function () use ($local, $status): ?array {
                $context = $local->detect()['context'];
                $plex = $context === null ? null : $status->plex($context);

                return $plex === null ? null : ['context' => $context, 'initialized' => $plex['initialized'], 'services' => $plex['services']];
            }),
            // Dev boxes the app can be created on instead (experimental), so the form can offer them.
            'devBoxes' => Inertia::defer(fn (): array => app(GlobalSettings::class)->experimental()
                ? array_map(fn (array $box): array => ['name' => $box['name'], 'ip' => $box['ip'] ?? null], array_values(array_filter(app(StackCatalog::class)->devBoxes() ?? [], fn (array $box): bool => $box['status'] === 'ready')))
                : []),
            'initialBox' => $this->chosenDevBox($request) ?? '',
            'email' => (string) Cache::get(self::EMAIL_CACHE_KEY, ''),
            'parent' => $resolvedParent,
            'name' => (string) $request->query('name', ''),
            'framework' => $defaultFramework,
        ]);
    }

    /** Opens the native folder dialog, then returns to the form with the choice. */
    public function chooseFolder(Request $request, FolderPicker $picker): RedirectResponse|JsonResponse
    {
        $currentParent = (string) $request->input('parent', '');
        $defaultPath = $this->hostPath($currentParent !== '' ? $currentParent : $this->locator->defaultProjectsDirectory());
        $path = $picker->pick('Choose where to create your app', $defaultPath);

        if ($request->wantsJson()) {
            if ($path === null) {
                return response()->json(['path' => null]);
            }

            if (! $this->insideHome($path, allowHome: true)) {
                return response()->json(['path' => null, 'error' => 'Choose a folder inside your home folder.'], 422);
            }

            return response()->json(['path' => $this->canonicalPath($path)]);
        }

        $query = array_filter([
            'name' => (string) $request->input('name', ''),
            'framework' => (string) $request->input('framework', ''),
        ]);

        if ($path === null) {
            return back();
        }

        if (! $this->insideHome($path, allowHome: true)) {
            return back()->withErrors(['parent' => 'Choose a folder inside your home folder.']);
        }

        $canonical = $this->canonicalPath($path);

        return to_route('projects.create', $query + ['parent' => $canonical]);
    }

    public function scaffold(Request $request, CliRunner $runner, FrameworkCatalog $frameworks, FrameworkForm $form): RedirectResponse
    {
        $input = $request->validate([
            'framework' => ['required', 'string'],
            'parent' => ['required', 'string'],
            'answers' => ['array'],
        ]);

        $framework = $frameworks->framework($input['framework']);

        if ($framework === null || ! empty($framework['hidden'])) {
            return back()->withErrors(['framework' => 'Update the LaraKube CLI from Setup to create this app.']);
        }

        if (! empty($framework['comingSoon'])) {
            return back()->withErrors(['framework' => "{$framework['label']} is coming soon!"]);
        }

        $resolved = $form->resolve($framework['fields'], (array) ($input['answers'] ?? []));

        if ($resolved['errors'] !== []) {
            return back()->withErrors(collect($resolved['errors'])->mapWithKeys(fn (string $error, string $key): array => ["answers.{$key}" => $error])->all());
        }

        $name = (string) $resolved['positional'];

        $parent = $this->canonicalPath($input['parent']);

        if (! is_dir($this->hostPath($parent)) || ! $this->insideHome($parent, allowHome: true)) {
            return back()->withErrors(['parent' => 'Choose a folder inside your home folder.']);
        }

        $path = "{$parent}/{$name}";

        if (file_exists($this->hostPath($path))) {
            return back()->withErrors(['answers.name' => "{$name} already exists in this folder."]);
        }

        if (is_string($email = $input['answers']['email'] ?? null)) {
            Cache::forever(self::EMAIL_CACHE_KEY, trim($email));
        }

        $project = Project::firstOrCreate(['path' => $path]);
        $arguments = $frameworks->scaffoldArguments($framework, $name, $resolved['flags']);

        // The arguments and folder are kept so a failed create can be retried as is.
        $run = $runner->start(
            label: "Create {$framework['label']} app {$name}",
            arguments: $arguments,
            kind: RunKind::NewProject,
            subject: "project:{$project->id}",
            meta: ['project' => (string) $project->id, 'arguments' => (string) json_encode($arguments), 'cwd' => $parent],
            cwd: $parent,
            targetType: 'project',
            targetName: $name,
            projectId: $project->id,
            projectName: $name,
            environment: 'local',
        );

        return to_route('runs.show', $run);
    }

    /**
     * Experimental. Creates the app on a dev box over SSH, in its projects folder. The same form and answers as a local
     * app; the project then lives on the box, so nothing is registered on this computer.
     */
    public function scaffoldOnDevBox(Request $request, CliRunner $runner, FrameworkCatalog $frameworks, FrameworkForm $form, StackCatalog $stacks): RedirectResponse
    {
        abort_unless(app(GlobalSettings::class)->experimental(), 404);

        $input = $request->validate([
            'framework' => ['required', 'string'],
            'box' => ['required', 'string'],
            'answers' => ['array'],
        ]);

        $box = collect($stacks->devBoxes() ?? [])->firstWhere('name', $input['box']);

        if ($box === null || $box['status'] !== 'ready') {
            return back()->withErrors(['box' => 'That dev box is not ready.']);
        }

        $framework = $frameworks->framework($input['framework']);

        if ($framework === null || ! empty($framework['hidden']) || ! empty($framework['comingSoon'])) {
            return back()->withErrors(['framework' => 'This app cannot be created yet.']);
        }

        $resolved = $form->resolve($framework['fields'], (array) ($input['answers'] ?? []));

        if ($resolved['errors'] !== []) {
            return back()->withErrors(collect($resolved['errors'])->mapWithKeys(fn (string $error, string $key): array => ["answers.{$key}" => $error])->all());
        }

        $name = (string) $resolved['positional'];

        if (is_string($email = $input['answers']['email'] ?? null)) {
            Cache::forever(self::EMAIL_CACHE_KEY, trim($email));
        }

        $run = $runner->start(
            label: "Create {$framework['label']} app {$name} on {$box['name']}",
            arguments: $frameworks->scaffoldArguments($framework, $name, $resolved['flags']),
            kind: RunKind::NewDevBoxProject,
            subject: $name,
            meta: ['server' => $box['name'], 'role' => 'dev', 'app' => $name],
            targetType: 'server',
            targetName: $box['name'],
            serverName: $box['name'],
            devBox: $box,
        );

        return to_route('runs.show', $run);
    }

    public function clone(Request $request, CliRunner $runner): RedirectResponse
    {
        $input = $request->validate([
            'repo' => ['required', 'string'],
            'directory' => ['nullable', 'string', 'regex:/^[a-zA-Z0-9_.-]+$/'],
            'branch' => ['nullable', 'string'],
            'parent' => ['nullable', 'string'],
        ]);

        $repo = trim($input['repo']);
        $directory = ! empty($input['directory']) ? trim($input['directory']) : $this->deriveDirectoryName($repo);
        $rawParent = ! empty($input['parent']) ? (string) $input['parent'] : '';
        $canonicalParent = $rawParent !== '' ? $this->canonicalPath($rawParent) : '';
        $parent = $canonicalParent !== '' && $this->insideHome($canonicalParent, allowHome: true) && is_dir($this->hostPath($canonicalParent))
            ? $canonicalParent
            : $this->locator->defaultProjectsDirectory();

        $path = "{$parent}/{$directory}";
        if (file_exists($this->hostPath($path))) {
            return back()->withErrors(['directory' => "Directory '{$directory}' already exists in {$parent}."]);
        }

        $project = Project::firstOrCreate(['path' => $path]);
        $arguments = ['clone', $repo, '--directory='.$directory];

        if (! empty($input['branch'])) {
            $arguments[] = '--branch='.trim($input['branch']);
        }

        $run = $runner->start(
            label: "Clone {$repo} into {$directory}",
            arguments: $arguments,
            kind: RunKind::CloneProject,
            subject: "project:{$project->id}",
            meta: [
                'project' => (string) $project->id,
                'cwd' => $parent,
                'directory' => $directory,
                'repo' => $repo,
            ],
            cwd: $parent,
            targetType: 'project',
            targetName: $directory,
            projectId: $project->id,
            projectName: $directory,
            environment: 'local',
        );

        return $request->header('X-Inertia') ? back() : to_route('runs.show', $run);
    }

    public function cloneOnDevBox(Request $request, CliRunner $runner, StackCatalog $stacks): RedirectResponse
    {
        abort_unless(app(GlobalSettings::class)->experimental(), 404);

        $input = $request->validate([
            'repo' => ['required', 'string'],
            'box' => ['required', 'string'],
            'directory' => ['nullable', 'string', 'regex:/^[a-zA-Z0-9_.-]+$/'],
            'branch' => ['nullable', 'string'],
        ]);

        $box = collect($stacks->devBoxes() ?? [])->firstWhere('name', $input['box']);

        if ($box === null || $box['status'] !== 'ready') {
            return back()->withErrors(['box' => 'That dev box is not ready.']);
        }

        $repo = trim($input['repo']);
        $directory = ! empty($input['directory']) ? trim($input['directory']) : $this->deriveDirectoryName($repo);

        $arguments = ['clone', $repo, '--directory='.$directory];

        if (! empty($input['branch'])) {
            $arguments[] = '--branch='.trim($input['branch']);
        }

        $run = $runner->start(
            label: "Clone {$repo} on {$box['name']}",
            arguments: $arguments,
            kind: RunKind::CloneDevBoxProject,
            subject: $directory,
            meta: [
                'server' => $box['name'],
                'role' => 'dev',
                'app' => $directory,
                'repo' => $repo,
            ],
            targetType: 'server',
            targetName: $box['name'],
            serverName: $box['name'],
            devBox: $box,
        );

        return $request->header('X-Inertia') ? back() : to_route('runs.show', $run);
    }

    public function pickParentFolder(Request $request, FolderPicker $picker): JsonResponse
    {
        $currentParent = (string) $request->input('parent', '');
        $defaultPath = $this->hostPath($currentParent !== '' ? $currentParent : $this->locator->defaultProjectsDirectory());
        $path = $picker->pick('Choose where to clone your app', $defaultPath);

        if ($path === null) {
            return response()->json(['path' => null]);
        }

        if (! $this->insideHome($path, allowHome: true)) {
            return response()->json(['path' => null, 'error' => 'Choose a folder inside your home folder.'], 422);
        }

        return response()->json(['path' => $this->canonicalPath($path)]);
    }

    private function deriveDirectoryName(string $repo): string
    {
        $base = basename(rtrim($repo, '/'));

        return preg_replace('/\.git$/', '', $base) ?: 'app';
    }

    /** Runs a failed or cancelled create again, with the same answers, if nothing was left behind. */
    public function retry(Project $project, CliRunner $runner): RedirectResponse
    {
        $last = $this->lastScaffold($project);

        abort_unless($last !== null && $this->canRetry($project, $last), 404);

        $projectName = $last->project_name ?? $this->name($project);

        $run = $runner->start(
            label: $last->label,
            arguments: $this->recordedArguments($last),
            kind: RunKind::NewProject,
            subject: "project:{$project->id}",
            meta: $last->meta ?? [],
            cwd: $last->meta['cwd'] ?? '',
            targetType: 'project',
            targetName: $last->target_name ?? $projectName,
            projectId: $project->id,
            projectName: $projectName,
            environment: $last->environment ?? 'local',
        );

        return to_route('runs.show', $run);
    }

    /**
     * The `php` field's options for a framework in the CLI's new:frameworks catalog.
     *
     * @return list<array{value: string, label: string}>
     */
    private function phpVersionOptions(FrameworkCatalog $frameworks, string $framework): array
    {
        $fields = $frameworks->framework($framework)['fields'] ?? null;

        foreach (is_array($fields) ? $fields : [] as $field) {
            if (! is_array($field) || ($field['key'] ?? null) !== 'php' || ! is_array($field['options'] ?? null)) {
                continue;
            }

            $options = [];
            foreach ($field['options'] as $option) {
                if (is_array($option) && is_string($option['value'] ?? null) && is_string($option['label'] ?? null)) {
                    $options[] = ['value' => $option['value'], 'label' => $option['label']];
                }
            }

            return $options;
        }

        return [];
    }

    public function show(
        Project $project,
        StackCatalog $stacks,
        EditorLauncher $editors,
        LaravelOptions $laravel,
        FrameworkCatalog $frameworks,
        ToolLocator $locator,
        ProjectServices $services,
        HealthPing $healthPing,
        ClusterMetrics $clusterMetrics,
        FleetMetrics $fleetMetrics,
        DomainCatalog $domains,
        ReadinessCheck $readiness,
        ProjectPods $projectPods,
        LocalCluster $localCluster,
        GlobalSettings $settings,
        PlexCatalog $plexCatalog,
    ): Response {
        $this->abortIfDemoHidden($project, $settings);

        $scaffold = $this->lastScaffold($project);

        $inspection = $this->inspector->inspect($project->path);
        $servers = array_values(array_filter($stacks->all() ?? [], fn (array $stack): bool => $stack['status'] === 'ready'));
        $server = null;

        foreach ($servers as $stack) {
            if (($inspection['serverIp'] !== null && $stack['ip'] === $inspection['serverIp'])
                || ($inspection['serverContext'] !== null && is_string($stack['context'] ?? null) && $stack['context'] === $inspection['serverContext'])) {
                $server = $stack;
                break;
            }
        }

        $enrichedEnvs = [];
        foreach ($inspection['environments'] as $name => $env) {
            $matchedServerName = null;
            $matchedServerProvider = null;
            if ($env['serverIp'] !== null || $env['serverContext'] !== null) {
                foreach ($servers as $stack) {
                    if (($env['serverIp'] !== null && $stack['ip'] === $env['serverIp'])
                        || ($env['serverContext'] !== null && is_string($stack['context'] ?? null) && $stack['context'] === $env['serverContext'])) {
                        $matchedServerName = $stack['name'];
                        $matchedServerProvider = $stack['provider'];
                        break;
                    }
                }
            }
            $enrichedEnvs[$name] = $env + [
                'serverName' => $matchedServerName,
                'serverProvider' => $matchedServerProvider,
            ];
        }
        $inspection['environments'] = $enrichedEnvs;

        $latestRun = Run::query()
            ->where(fn ($q) => $q->where('project_id', $project->id)->orWhere('subject', "project:{$project->id}"))
            ->latest('id')
            ->first();

        return Inertia::render('projects/show', [
            'project' => ['id' => $project->id, 'group' => $project->group, 'localStatus' => $this->resolveLocalStatus($project, $inspection, $latestRun, $this->localWorkloadStatuses($locator))] + $inspection,
            'server' => $server,
            'frameworks' => $this->inspector->deployableFrameworks(),
            // The PHP versions this project's framework can run, from the CLI (its PhpVersion enum), so a new
            // release shows up here without a Desktop change.
            'phpVersions' => Inertia::defer(fn (): array => $this->phpVersionOptions($frameworks, (string) ($inspection['framework'] ?? ''))),
            'runs' => Run::query()
                ->where(fn ($q) => $q->where('project_id', $project->id)->orWhere('subject', "project:{$project->id}"))
                ->latest('id')
                ->limit(20)
                ->get()
                ->map(fn (Run $run): array => [
                    'id' => $run->id,
                    'label' => $run->label,
                    'kind' => $run->kind?->value,
                    'status' => $run->status->value,
                    'created_at' => $run->created_at?->toIso8601String() ?? '',
                    'environment' => $run->environment ?: $this->resolveRunEnvironment($run),
                ])
                ->all(),
            'latestRun' => $latestRun ? [
                'id' => $latestRun->id,
                'label' => $latestRun->label,
                'kind' => $latestRun->kind?->value,
                'status' => $latestRun->status->value,
                'output' => (string) $latestRun->output,
                'startedAt' => $latestRun->created_at?->toISOString(),
                'finishedAt' => $latestRun->finished_at?->toISOString(),
                'environment' => $latestRun->environment ?: $this->resolveRunEnvironment($latestRun),
            ] : null,
            'editors' => $editors->available($inspection['framework'] ?? $inspection['detectedFramework'] ?? null),
            'defaultEditor' => rescue(fn () => app(GlobalSettings::class)->getDefaultEditor(), 'vscode', false),
            'readyServers' => array_map(function (array $stack) use ($plexCatalog): array {
                $context = is_string($stack['context'] ?? null) ? $stack['context'] : '';
                $plexData = $context !== '' ? $plexCatalog->forContext($context) : null;
                $enabledServices = [];

                if ($plexData !== null) {
                    foreach ($plexData['services'] as $serviceKey => $meta) {
                        if (is_array($meta) && ! empty($meta['enabled'])) {
                            $enabledServices[] = $serviceKey;
                        }
                    }
                }

                return [
                    'name' => $stack['name'],
                    'ip' => $stack['ip'],
                    'provider' => $stack['provider'],
                    'plex' => $plexData !== null ? [
                        'initialized' => $plexData['initialized'],
                        'services' => $enabledServices,
                    ] : null,
                ];
            }, $servers),
            'scaffold' => $scaffold === null ? null : ['id' => $scaffold->id, 'status' => $scaffold->status, 'canRetry' => $this->canRetry($project, $scaffold)],
            'wizardFrameworks' => $this->initEmailFrameworks($frameworks),
            'email' => (string) Cache::get(self::EMAIL_CACHE_KEY, ''),
            'laravelOptions' => Inertia::optional(fn (): ?array => $laravel->questions()),
            // Where each environment's database, cache and storage run, from the CLI.
            'backing' => Inertia::defer(fn (): array => collect(array_keys($inspection['environments']))
                ->mapWithKeys(fn (string $environment): array => [$environment => $services->get($project->path, $environment)])
                ->all()),
            'healthMetrics' => Inertia::defer(function () use ($healthPing, $inspection): array {
                $metrics = [];
                foreach ($inspection['environments'] as $name => $env) {
                    $host = $env['webHost'] ?? null;
                    if ($host) {
                        $metrics[$name] = $healthPing->check($host);
                    }
                }

                return $metrics;
            }, 'healthMetrics'),
            'podMetrics' => Inertia::defer(function () use ($clusterMetrics, $inspection): array {
                $metrics = [];
                foreach ($inspection['environments'] as $name => $env) {
                    $context = $env['serverContext'] ?? null;
                    if ($context) {
                        $ns = "{$inspection['name']}-{$name}";
                        $metrics[$name] = $clusterMetrics->podMetrics($context, $ns);
                    }
                }

                return $metrics;
            }, 'podMetrics'),
            'deployMetrics' => Inertia::defer(function () use ($fleetMetrics, $project, $inspection): array {
                $metrics = ['_all' => $fleetMetrics->projectDeployStats($project->id)];
                foreach (array_keys($inspection['environments']) as $name) {
                    $metrics[$name] = $fleetMetrics->projectDeployStats($project->id, $name);
                }

                return $metrics;
            }, 'deployMetrics'),
            // Which environments' hosts fall under a zone ExternalDNS already
            // manages, so the Address field can say the record creates
            // itself instead of always asking the user to point DNS by hand.
            'domains' => Inertia::defer(function () use ($domains, $inspection): array {
                $result = [];
                foreach ($inspection['environments'] as $name => $env) {
                    $context = $env['serverContext'] ?? null;
                    $result[$name] = $context !== null ? ($domains->forContext($context) ?? []) : [];
                }

                return $result;
            }, 'domains'),
            'companions' => Inertia::defer(fn (): array => app(CompanionController::class)->all(app(ToolLocator::class), app(GlobalSettings::class)), 'companions'),
            'companionCredentials' => Inertia::defer(fn (): array => app(ProjectCompanions::class)->credentials($project->path), 'companions'),
            'localTld' => app(GlobalSettings::class)->getLocalTld(),
            'k9sInstalled' => $readiness->status('k9s')['installed'],
            'pods' => Inertia::defer(function () use ($projectPods, $inspection, $localCluster, $stacks): array {
                $result = [];
                $localCtx = $localCluster->detect()['context'] ?? 'k3d-larakube';
                $result['local'] = $projectPods->pods($localCtx, "{$inspection['name']}-local");

                $allStacks = $stacks->all() ?? [];
                foreach ($inspection['environments'] as $name => $env) {
                    if ($name === 'local') {
                        continue;
                    }
                    $context = $env['serverContext'] ?? null;
                    if ($context === null && ! empty($env['serverIp'])) {
                        foreach ($allStacks as $s) {
                            if (($s['ip'] ?? null) === $env['serverIp']) {
                                $context = $s['context'] ?? null;
                                break;
                            }
                        }
                    }
                    $result[$name] = $context ? $projectPods->pods($context, "{$inspection['name']}-{$name}") : [];
                }

                return $result;
            }, 'pods'),
        ]);
    }

    /** The same, for one environment, with the secrets in it: what "reveal" fetches. */
    public function services(Request $request, Project $project, ProjectServices $services): JsonResponse
    {
        $environment = $request->validate(['environment' => ['required', 'string', 'alpha_dash']])['environment'];
        $result = $services->get($project->path, $environment, reveal: true);

        abort_if($result === null, 404);

        return response()->json($result)->header('Cache-Control', 'no-store');
    }

    public function openInEditor(Request $request, Project $project, EditorLauncher $editors): RedirectResponse
    {
        $editor = $request->validate(['editor' => ['required', Rule::in(array_keys(EditorLauncher::EDITORS))]])['editor'];

        if (! $editors->open($editor, $project->path)) {
            return back()->withErrors(['editor' => EditorLauncher::EDITORS[$editor]['label']." couldn't open this folder."]);
        }

        return back();
    }

    /** Shows the project's folder in Finder or File Explorer. On Windows a project inside the distro is reached through its network share. */
    public function showFolder(Project $project, ToolLocator $locator, GlobalSettings $settings): RedirectResponse
    {
        $this->abortIfDemoHidden($project, $settings);

        $path = $locator->isWindows() ? WslDistro::toWindows($project->path) : $project->path;

        Shell::showInFolder($path);

        return back();
    }

    /** 404s direct access to a project Demo Mode is currently hiding — mirrors ServerController's equivalent show() guard. */
    private function abortIfDemoHidden(Project $project, GlobalSettings $settings): void
    {
        abort_if(
            $settings->demoMode() && (
                in_array($project->path, $settings->demoHiddenProjects(), true)
                || ($project->group !== null && in_array($project->group, $settings->demoHiddenProjectGroups(), true))
            ),
            404,
        );
    }

    public function destroy(Request $request, Project $project): RedirectResponse
    {
        $validated = $request->validate([
            'delete_folder' => ['nullable', 'boolean'],
        ]);

        if (! empty($validated['delete_folder'])) {
            $this->deleteProjectFolder($project);
        }

        $project->delete();

        return to_route('projects.index');
    }

    /**
     * Best-effort delete of the project's own folder on disk. Guarded against
     * deleting an empty path, the user's home directory itself, or a folder
     * that's already gone (treated as success, not an error — the DB record
     * should still be removable either way).
     */
    private function deleteProjectFolder(Project $project): void
    {
        $path = $project->path;

        if ($path === '' || $path === '/' || $path === ToolLocator::home()) {
            report(new \RuntimeException("Refused to delete unsafe project path: {$path}"));

            return;
        }

        $hostPath = $project->hostPath();
        if (! is_dir($hostPath)) {
            return;
        }

        rescue(fn () => File::deleteDirectory($hostPath), report: true);
    }

    public function init(Request $request, Project $project, CliRunner $runner, LaravelOptions $laravel, FrameworkCatalog $frameworks): RedirectResponse
    {
        $framework = $request->validate(['framework' => ['required', Rule::in(array_keys($this->inspector->deployableFrameworks()))]])['framework'];
        $extra = [];

        if (in_array($framework, $this->initEmailFrameworks($frameworks), true)) {
            // An existing app's frontend is detected, never set from the form.
            $extra = $this->wizardFlags($request, $laravel, withOptions: $framework === 'laravel', skip: ['frontend']);

            if ($extra instanceof RedirectResponse) {
                return $extra;
            }
        }

        return $this->run($runner, $project, RunKind::InitProject, 'Set up '.basename($project->path).' for LaraKube', ['init', "--framework={$framework}", '--fast', ...$extra], 'local');
    }

    /**
     * Creates the project's cloud environment bound to one of the user's ready
     * servers: `env` with every wizard answer as a flag, so nothing prompts.
     */
    public function link(Request $request, Project $project, CliRunner $runner, StackCatalog $stacks): RedirectResponse
    {
        $validated = $request->validate([
            'server' => ['required', 'string'],
            'environment' => ['nullable', 'string', 'alpha_dash'],
            // Required: `cloud:configure --only=target` always runs the
            // real-host guard (EnsuresRealHosts::ensureHosts()) before it'll
            // save a new environment, and non-interactively it can't prompt
            // for one — confirmed live (2026-11-01), an empty --web-hosts=
            // (plural — additional hostnames) was being passed with no
            // --web-host= (singular — the primary one) at all, so linking a
            // brand-new environment's server always failed.
            'web_host' => ['required', 'string', 'max:253', 'regex:/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/'],
            'plex' => ['nullable', 'array'],
            'plex.*' => ['string', 'alpha_dash'],
            'plex_configured' => ['nullable', 'boolean'],
            'managed' => ['nullable', 'array'],
            'managed.*' => ['string', 'alpha_dash'],
            'hosts' => ['nullable', 'array'],
            'hosts.*' => ['nullable', 'string', 'max:253', 'regex:/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/'],
        ], [
            'web_host.regex' => 'Enter a domain like app.example.com, without https://.',
            'hosts.*.regex' => 'Enter a domain like ws.example.com, without https://.',
        ]);
        $environment = $validated['environment'] ?? self::ENVIRONMENT;
        $name = $validated['server'];
        $server = $stacks->find($name);

        if ($server === null || $server['status'] !== 'ready' || ! is_string($server['context'])) {
            return back()->withErrors(['server' => 'Choose one of your ready servers.']);
        }

        // cloud:configure --only=target, not env: env's existing-environment
        // branch never touches the cloud target at all (a silent no-op on
        // every rebind attempt) — cloud:configure --rebind is the one path
        // that actually overwrites it, non-interactively, with a clear error
        // instead of a silent no-op if --rebind is ever dropped by mistake.
        // --only=target specifically (not the bare command): the bare command
        // also chains a Commons-join prompt and a full CI/registry re-config
        // afterward, which can fail for reasons that have nothing to do with
        // rebinding (no git remote, gh/tea not logged in) and would wrongly
        // report this as failed even though the rebind itself already saved.
        $args = [
            'cloud:configure', $environment, '--only=target', "--context={$server['context']}", '--rebind', "--web-host={$validated['web_host']}", '--web-hosts=',
        ];

        if ($request->has('plex') || $request->boolean('plex_configured')) {
            $plex = array_values(array_unique((array) ($validated['plex'] ?? [])));
            $args[] = '--plex='.implode(',', $plex);
        }

        // Services hosted outside the cluster (e.g. AWS RDS); their connection keys stay blank for the user.
        if ($request->boolean('managed_configured') || $request->has('managed')) {
            $args[] = '--managed='.implode(',', array_values(array_unique((array) ($validated['managed'] ?? []))));
        }

        // Client-facing hosts of individual services, e.g. Reverb's WebSocket host.
        foreach ((array) ($validated['hosts'] ?? []) as $service => $host) {
            if (is_string($service) && preg_match('/^[a-z0-9_-]+$/', $service) === 1 && is_string($host) && $host !== '') {
                $args[] = "--host={$service}={$host}";
            }
        }

        if (! empty($server['sshKey'])) {
            $args[] = "--ssh-key={$server['sshKey']}";
        }

        return $this->run($runner, $project, RunKind::LinkServer, "Link {$this->name($project)} ({$environment}) to {$name}", $args, $environment);
    }

    public function configureBackingServices(Request $request, Project $project, CliRunner $runner): RedirectResponse
    {
        $validated = $request->validate([
            'environment' => ['required', 'string', 'alpha_dash', 'not_in:local'],
            'plex' => ['nullable', 'array'],
            'plex.*' => ['string', 'alpha_dash'],
            'managed' => ['nullable', 'array'],
            'managed.*' => ['string', 'alpha_dash'],
            'managed_configured' => ['nullable', 'boolean'],
        ]);

        $environment = $validated['environment'];
        $plex = array_values(array_unique((array) ($validated['plex'] ?? [])));
        $args = ['cloud:configure', $environment, '--only=plex', '--plex='.implode(',', $plex)];

        // Services hosted outside the cluster (e.g. AWS RDS), when the picker offers that choice.
        if ($request->boolean('managed_configured') || $request->has('managed')) {
            $args[] = '--managed='.implode(',', array_values(array_unique((array) ($validated['managed'] ?? []))));
        }

        return $this->run(
            $runner,
            $project,
            RunKind::ConfigureBackingServices,
            "Configure backing services for {$this->name($project)} ({$environment})",
            $args,
            $environment,
        );
    }

    /** Keep an environment's files in an S3-compatible bucket outside its server. The CLI checks the bucket and copies the files. */
    public function connectStorage(Request $request, Project $project, CliRunner $runner): RedirectResponse
    {
        $validated = $request->validate([
            'environment' => ['required', 'string', 'alpha_dash', 'not_in:local'],
            'endpoint' => ['required', 'url:https', 'max:255'],
            'bucket' => ['required', 'string', 'max:63', 'regex:/^[a-z0-9][a-z0-9.-]+[a-z0-9]$/'],
            'access_key' => ['required', 'string', 'max:255', 'regex:/^\S+$/'],
            'secret_key' => ['required', 'string', 'max:255'],
            'public_url' => ['nullable', 'url:https', 'max:255'],
        ]);

        $environment = $validated['environment'];
        $args = ['storage:connect', $environment, "--endpoint={$validated['endpoint']}", "--bucket={$validated['bucket']}", "--access-key={$validated['access_key']}"];
        if (filled($validated['public_url'] ?? null)) {
            $args[] = "--public-url={$validated['public_url']}";
        }

        return $this->run(
            $runner,
            $project,
            RunKind::ConnectStorage,
            "Move the files of {$this->name($project)} ({$environment}) to {$validated['bucket']}",
            $args,
            $environment,
            ['LARAKUBE_STORAGE_SECRET_KEY' => $validated['secret_key']],
        );
    }

    public function host(Request $request, Project $project, CliRunner $runner): RedirectResponse
    {
        $validated = $request->validate([
            'host' => ['required', 'string', 'max:253', 'regex:/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/'],
            'environment' => ['nullable', 'string', 'alpha_dash'],
        ], ['host.regex' => 'Enter a hostname like app.example.com, without https://.']);

        $environment = $validated['environment'] ?? self::ENVIRONMENT;
        $host = $validated['host'];

        return $this->run($runner, $project, RunKind::ConfigureHost, "Set the address of {$this->name($project)} ({$environment})", ['cloud:configure', $environment, '--only=hosts', "--web-host={$host}"], $environment);
    }

    /**
     * Drops an environment from this project's blueprint — never touches a
     * live server or cluster. --force: Desktop drives the confirmation
     * itself (the browser confirm dialog before this request is even sent),
     * so the CLI's own "type confirm to proceed" prompt would otherwise just
     * hang non-interactively.
     */
    public function removeEnvironment(Request $request, Project $project, CliRunner $runner): RedirectResponse
    {
        $validated = $request->validate([
            'environment' => ['required', 'string', 'alpha_dash', 'not_in:local'],
        ]);
        $environment = $validated['environment'];

        return $this->run($runner, $project, RunKind::RemoveEnvironment, "Remove {$environment} from {$this->name($project)}'s blueprint", ['env:remove', $environment, '--force'], $environment);
    }

    /** Deletes a cloud environment completely: what it runs on its server and in Plex Commons, then its blueprint entry. */
    public function destroyEnvironment(Request $request, Project $project, CliRunner $runner): RedirectResponse
    {
        $validated = $request->validate([
            'environment' => ['required', 'string', 'alpha_dash', 'not_in:local'],
        ]);
        $environment = $validated['environment'];

        return $this->run($runner, $project, RunKind::DestroyEnvironment, "Delete {$environment} of {$this->name($project)}", ['env:destroy', $environment, '--force'], $environment);
    }

    public function configureCi(Request $request, Project $project, CliRunner $runner): RedirectResponse
    {
        $validated = $request->validate([
            'environment' => ['nullable', 'string', 'alpha_dash'],
            'git_remote' => ['nullable', 'string', 'max:100'],
            'ci_platform' => ['nullable', 'string', Rule::in(['github', 'forgejo', 'gitlab'])],
            'tea_login' => ['nullable', 'string', 'max:100'],
            'save_target_only' => ['boolean'],
            'forgejo_host' => ['nullable', 'string', 'max:253', 'regex:/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(:\d{1,5})?$/i'],
            'git_login_token' => ['nullable', 'string', 'max:512'],
            'registry' => ['nullable', 'string', Rule::in(['ghcr', 'dockerhub', 'gitlab', 'forgejo', 'gar'])],
            'image' => ['nullable', 'string', 'max:255'],
            'branch' => ['nullable', 'string', 'max:255'],
            'strict' => ['boolean'],
            'skip_audit' => ['boolean'],
            'with_tests' => ['boolean'],
            'no_gitleaks' => ['boolean'],
            'no_semgrep' => ['boolean'],
            'no_trivy' => ['boolean'],
            'rotate' => ['boolean'],
        ], ['forgejo_host.regex' => 'Enter a valid Forgejo domain like git.example.com.']);

        $environment = $validated['environment'] ?? self::ENVIRONMENT;

        if ($request->filled('git_remote') || $request->filled('ci_platform') || $request->has('tea_login')) {
            $blueprintPath = "{$this->hostPath($project->path)}/.larakube.json";
            if (is_file($blueprintPath)) {
                $data = json_decode((string) file_get_contents($blueprintPath), true);
                if (is_array($data)) {
                    if (! is_array($data['environments'] ?? null)) {
                        $data['environments'] = [];
                    }
                    if (! is_array($data['environments'][$environment] ?? null)) {
                        $data['environments'][$environment] = [];
                    }
                    if ($request->filled('git_remote')) {
                        $data['environments'][$environment]['gitRemote'] = $validated['git_remote'];
                    }
                    if ($request->filled('ci_platform')) {
                        $data['environments'][$environment]['ciPlatform'] = $validated['ci_platform'];
                    }
                    if ($request->has('tea_login')) {
                        $teaLogin = trim((string) ($validated['tea_login'] ?? ''));
                        if ($teaLogin !== '') {
                            $data['environments'][$environment]['teaLogin'] = $teaLogin;
                        } else {
                            unset($data['environments'][$environment]['teaLogin']);
                        }
                    }
                    file_put_contents($blueprintPath, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)."\n");
                    $this->inspector->inspect($project->path);
                }
            }
        }

        if ($request->filled('git_login_token')) {
            $token = trim((string) ($validated['git_login_token'] ?? ''));
            $forgejoHost = strtolower(trim((string) ($validated['forgejo_host'] ?? '')));

            if ($forgejoHost === '') {
                $inspection = $this->inspector->inspect($project->path);
                $forgejoHost = strtolower(trim((string) ($inspection['environments'][$environment]['ci']['forgejoHost'] ?? '')));
            }

            if ($forgejoHost === '') {
                return back()->withErrors(['git_login_token' => 'Enter your Forgejo domain (e.g. git.example.com).']);
            }

            $cli = $this->locator->find('larakube');
            if ($cli === null) {
                return back()->withErrors(['git_login_token' => 'LaraKube CLI could not be found.']);
            }

            $result = $this->locator->run(
                [$cli, 'git:login', $environment, "--domain={$forgejoHost}", '--json', '--no-interaction'],
                timeout: 30,
                environment: ['GITEA_SERVER_TOKEN' => $token],
                cwd: $project->path,
            );

            $decoded = json_decode(trim($result->output()), true);
            $cliSucceeded = $result->successful() && (! is_array($decoded) || ($decoded['success'] ?? true) !== false);

            if (! $cliSucceeded) {
                $error = is_array($decoded) && is_string($decoded['error'] ?? null) && $decoded['error'] !== ''
                    ? $decoded['error']
                    : (trim($result->errorOutput() ?: $result->output()) ?: "tea could not log in to {$forgejoHost}.");

                return back()->withErrors(['git_login_token' => $error]);
            }

            $this->inspector->inspect($project->path);
        }

        if ($request->boolean('save_target_only')) {
            return back();
        }

        $args = ['cloud:configure', $environment, '--only=ci'];

        if ($request->filled('ci_platform')) {
            $args[] = "--platform={$request->string('ci_platform')->toString()}";
        }
        if ($request->boolean('rotate')) {
            $args[] = '--rotate';
        }
        if ($request->filled('registry')) {
            $args[] = "--registry={$request->input('registry')}";
        }
        if ($request->filled('image')) {
            $args[] = "--image={$request->input('image')}";
        }
        if ($request->filled('branch')) {
            $args[] = "--branch={$request->input('branch')}";
        }
        if ($request->boolean('strict')) {
            $args[] = '--strict';
        }
        if ($request->boolean('skip_audit')) {
            $args[] = '--skip-audit';
        }
        if ($request->boolean('with_tests')) {
            $args[] = '--with-tests';
        }
        if ($request->boolean('no_gitleaks')) {
            $args[] = '--no-gitleaks';
        }
        if ($request->boolean('no_semgrep')) {
            $args[] = '--no-semgrep';
        }
        if ($request->boolean('no_trivy')) {
            $args[] = '--no-trivy';
        }

        $label = $request->boolean('rotate')
            ? "Rotate CI/CD secrets for {$this->name($project)} ({$environment})"
            : "Configure CI/CD for {$this->name($project)} ({$environment})";

        return $this->run($runner, $project, RunKind::ConfigureCi, $label, $args, $environment);
    }

    public function deploy(Request $request, Project $project, CliRunner $runner): RedirectResponse
    {
        $environment = (string) $request->input('environment', self::ENVIRONMENT);

        $running = Run::query()
            ->where(fn ($q) => $q->where('project_id', $project->id)->orWhere('subject', "project:{$project->id}"))
            ->where('kind', RunKind::DeployApp)
            ->where('status', RunStatus::Running)
            ->first();

        if ($running !== null) {
            return to_route('projects.show', $project);
        }

        return $this->run($runner, $project, RunKind::DeployApp, "Deploy {$this->name($project)} ({$environment})", ['cloud:deploy', $environment], $environment);
    }

    public function up(Request $request, Project $project, CliRunner $runner): RedirectResponse
    {
        $environment = (string) $request->input('environment', 'local');

        // up runs this computer's cluster only; given staging it would build staging here, not on its server.
        if ($environment !== 'local') {
            return back()->withErrors(['environment' => "Up runs on this computer only. Deploy {$environment} instead."]);
        }

        $args = ['up', $environment, '--no-console', '--no-test'];

        return $this->run($runner, $project, RunKind::UpProject, "Up {$this->name($project)} ({$environment})", $args, $environment);
    }

    public function heal(Project $project, CliRunner $runner): RedirectResponse
    {
        $args = ['heal', '--force', '--prune'];

        return $this->run($runner, $project, RunKind::HealProject, "Heal {$this->name($project)}", $args);
    }

    public function down(Request $request, Project $project, CliRunner $runner): RedirectResponse
    {
        $environment = (string) $request->input('environment', 'local');
        $purge = $request->boolean('purge');

        // A purge deletes the project's data volumes, so the project's name has to be typed back.
        if ($purge && $request->string('confirm')->toString() !== $this->name($project)) {
            return back()->withErrors(['confirm' => 'Type the project name to confirm purging its data.']);
        }

        $args = ['down', $environment, '--force'];
        if ($purge) {
            $args[] = '--full';
        }

        $label = $purge
            ? "Down & Purge {$this->name($project)} ({$environment})"
            : "Down {$this->name($project)} ({$environment})";

        return $this->run($runner, $project, RunKind::DownProject, $label, $args, $environment);
    }

    public function stopAll(CliRunner $runner, ToolLocator $locator): RedirectResponse
    {
        $projects = Project::all();
        $workloads = $this->localWorkloadStatuses($locator);

        foreach ($projects as $project) {
            $inspection = $this->inspector->inspect($project->path);
            if (! $inspection['exists'] || ! $inspection['initialized']) {
                continue;
            }

            $appName = $inspection['name'];
            $ns = "{$appName}-local";
            $workload = $workloads[$ns] ?? null;

            if ($workload === null || $workload['replicas'] === 0) {
                continue;
            }

            $this->run(
                $runner,
                $project,
                RunKind::StopProject,
                "Stop {$appName} (local)",
                ['stop', 'local'],
                'local',
            );
        }

        return back();
    }

    public function downAll(Request $request, CliRunner $runner, ToolLocator $locator): RedirectResponse
    {
        $purge = $request->boolean('purge');

        if ($purge && $request->string('confirm')->toString() !== 'purge all') {
            return back()->withErrors(['confirm' => 'Type "purge all" to confirm purging every local project.']);
        }

        $args = ['down', 'local', '--force'];
        if ($purge) {
            $args[] = '--full';
        }

        $projects = Project::all();
        $workloads = $this->localWorkloadStatuses($locator);

        foreach ($projects as $project) {
            $inspection = $this->inspector->inspect($project->path);
            if (! $inspection['exists'] || ! $inspection['initialized']) {
                continue;
            }

            $appName = $inspection['name'];
            $ns = "{$appName}-local";
            $workload = $workloads[$ns] ?? null;

            if ($workload === null && ! $purge) {
                continue;
            }

            $label = $purge
                ? "Down & Purge {$appName} (local)"
                : "Down {$appName} (local)";

            $this->run(
                $runner,
                $project,
                RunKind::DownProject,
                $label,
                $args,
                'local',
            );
        }

        return back();
    }

    public function start(Request $request, Project $project, CliRunner $runner): RedirectResponse
    {
        $environment = (string) $request->input('environment', 'local');
        $args = ['start', $environment];

        return $this->run($runner, $project, RunKind::StartProject, "Start {$this->name($project)} ({$environment})", $args, $environment);
    }

    public function stop(Request $request, Project $project, CliRunner $runner): RedirectResponse
    {
        $environment = (string) $request->input('environment', 'local');
        $args = ['stop', $environment];

        return $this->run($runner, $project, RunKind::StopProject, "Stop {$this->name($project)} ({$environment})", $args, $environment);
    }

    public function reload(Request $request, Project $project, CliRunner $runner): RedirectResponse
    {
        $environment = (string) $request->input('environment', 'local');
        $args = ['reload', "--environment={$environment}"];

        return $this->run($runner, $project, RunKind::ReloadProject, "Reload workers for {$this->name($project)} ({$environment})", $args, $environment);
    }

    public function previewUp(Project $project, CliRunner $runner): RedirectResponse
    {
        $inspection = $this->inspector->inspect($project->path);
        abort_unless($inspection['exists'], 404);

        return $this->run(
            $runner,
            $project,
            RunKind::PreviewUpProject,
            "Start production preview for {$this->name($project)}",
            ['preview:up'],
            'local',
        );
    }

    public function previewDown(Project $project, CliRunner $runner): RedirectResponse
    {
        $inspection = $this->inspector->inspect($project->path);
        abort_unless($inspection['exists'], 404);

        return $this->run(
            $runner,
            $project,
            RunKind::PreviewDownProject,
            "Stop production preview for {$this->name($project)}",
            ['preview:down'],
            'local',
        );
    }

    /**
     * Opens a new terminal window running k9s scoped to this project's
     * environment context and namespace.
     */
    public function k9s(
        Request $request,
        Project $project,
        ReadinessCheck $readiness,
        TerminalLauncher $launcher,
        LocalCluster $localCluster,
        ToolLocator $locator,
        StackCatalog $stacks,
    ): RedirectResponse {
        $environment = (string) $request->input('environment', 'local');
        $inspection = $this->inspector->inspect($project->path);

        abort_unless($inspection['exists'], 404);

        if (! $readiness->status('k9s')['installed']) {
            return back()->withErrors(['k9s' => 'k9s is not installed. Install it from Setup to use this.']);
        }

        $appName = $inspection['name'];
        $namespace = "{$appName}-{$environment}";

        $context = null;
        if ($environment === 'local') {
            $context = $localCluster->detect()['context'] ?? 'k3d-larakube';
        } else {
            $envConfig = $inspection['environments'][$environment] ?? null;
            $context = $envConfig['serverContext'] ?? null;
            if ($context === null && ! empty($envConfig['serverIp'])) {
                $readyStacks = $stacks->all() ?? [];
                foreach ($readyStacks as $s) {
                    if (($s['ip'] ?? null) === $envConfig['serverIp']) {
                        $context = $s['context'] ?? null;
                        break;
                    }
                }
            }
        }

        $k9sBin = $locator->find('k9s') ?? 'k9s';
        $cmd = escapeshellcmd($k9sBin);
        if ($context) {
            $cmd .= ' --context='.escapeshellarg($context);
        }
        $cmd .= ' -n '.escapeshellarg($namespace);

        if (! $launcher->open($cmd)) {
            return back()->withErrors(['terminal' => $launcher->lastFailure() ?? 'Could not open a terminal.']);
        }

        return back();
    }

    /** One merged stream of every service's logs for an environment. */
    public function logs(Request $request, Project $project, ProjectPods $projectPods): JsonResponse
    {
        $validated = $request->validate([
            'environment' => ['required', 'string', 'regex:/^[a-z0-9][a-z0-9-]*$/'],
            'component' => ['nullable', 'string', 'regex:/^[a-z0-9][a-z0-9-]*$/'],
            // Kubernetes timestamps carry nanoseconds, which PHP's date formats cannot parse.
            'since_time' => ['nullable', 'string', 'regex:/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/'],
            'tail' => ['nullable', 'integer'],
        ]);
        abort_unless($this->inspector->inspect($project->path)['exists'], 404);

        return response()->json($projectPods->mergedLogs(
            $project->path,
            $validated['environment'],
            $validated['component'] ?? null,
            $validated['since_time'] ?? null,
            max(10, min(500, (int) ($validated['tail'] ?? 300))),
        ));
    }

    public function podLogs(
        Request $request,
        Project $project,
        string $pod,
        ProjectPods $projectPods,
        LocalCluster $localCluster,
        StackCatalog $stacks,
    ): JsonResponse {
        $environment = (string) $request->input('environment', 'local');
        $container = $request->input('container');
        $inspection = $this->inspector->inspect($project->path);
        abort_unless($inspection['exists'], 404);

        $namespace = "{$inspection['name']}-{$environment}";
        $context = null;
        if ($environment === 'local') {
            $context = $localCluster->detect()['context'] ?? 'k3d-larakube';
        } else {
            $envConfig = $inspection['environments'][$environment] ?? null;
            $context = $envConfig['serverContext'] ?? null;
            if ($context === null && ! empty($envConfig['serverIp'])) {
                foreach ($stacks->all() ?? [] as $s) {
                    if (($s['ip'] ?? null) === $envConfig['serverIp']) {
                        $context = $s['context'] ?? null;
                        break;
                    }
                }
            }
        }

        abort_if($context === null, 404);

        $logs = $projectPods->logs($context, $namespace, $pod, is_string($container) ? $container : null);

        return response()->json(['logs' => $logs]);
    }

    public function podTerminal(
        Request $request,
        Project $project,
        string $pod,
        LocalCluster $localCluster,
        ToolLocator $locator,
        StackCatalog $stacks,
        TerminalLauncher $launcher,
    ): RedirectResponse {
        $environment = (string) $request->input('environment', 'local');
        $container = $request->input('container');
        $inspection = $this->inspector->inspect($project->path);
        abort_unless($inspection['exists'], 404);

        $namespace = "{$inspection['name']}-{$environment}";
        $context = null;
        if ($environment === 'local') {
            $context = $localCluster->detect()['context'] ?? 'k3d-larakube';
        } else {
            $envConfig = $inspection['environments'][$environment] ?? null;
            $context = $envConfig['serverContext'] ?? null;
            if ($context === null && ! empty($envConfig['serverIp'])) {
                foreach ($stacks->all() ?? [] as $s) {
                    if (($s['ip'] ?? null) === $envConfig['serverIp']) {
                        $context = $s['context'] ?? null;
                        break;
                    }
                }
            }
        }

        abort_if($context === null, 404);

        $kubectl = $locator->find('kubectl') ?? 'kubectl';
        $cmd = escapeshellcmd($kubectl);
        if ($context) {
            $cmd .= ' --context='.escapeshellarg($context);
        }
        $cmd .= ' exec -it -n '.escapeshellarg($namespace).' '.escapeshellarg($pod);

        if (is_string($container) && $container !== '') {
            $cmd .= ' -c '.escapeshellarg($container);
        }

        $cmd .= ' -- sh -c "command -v bash >/dev/null 2>&1 && exec bash || exec sh"';

        if (! $launcher->open($cmd)) {
            return back()->withErrors(['terminal' => $launcher->lastFailure() ?? 'Could not open a terminal.']);
        }

        return back();
    }

    public function restartPod(
        Request $request,
        Project $project,
        string $pod,
        ProjectPods $projectPods,
        LocalCluster $localCluster,
        StackCatalog $stacks,
    ): RedirectResponse {
        $environment = (string) $request->input('environment', 'local');
        $inspection = $this->inspector->inspect($project->path);
        abort_unless($inspection['exists'], 404);

        $namespace = "{$inspection['name']}-{$environment}";
        $context = null;
        if ($environment === 'local') {
            $context = $localCluster->detect()['context'] ?? 'k3d-larakube';
        } else {
            $envConfig = $inspection['environments'][$environment] ?? null;
            $context = $envConfig['serverContext'] ?? null;
            if ($context === null && ! empty($envConfig['serverIp'])) {
                foreach ($stacks->all() ?? [] as $s) {
                    if (($s['ip'] ?? null) === $envConfig['serverIp']) {
                        $context = $s['context'] ?? null;
                        break;
                    }
                }
            }
        }

        abort_if($context === null, 404);

        $projectPods->restartPod($context, $namespace, $pod);

        return back();
    }

    public function updateGroup(Request $request, Project $project): RedirectResponse
    {
        $validated = $request->validate([
            'group' => ['nullable', 'string', 'max:100'],
        ]);

        $group = isset($validated['group']) && is_string($validated['group']) && trim($validated['group']) !== ''
            ? trim($validated['group'])
            : null;

        $project->update(['group' => $group]);

        if ($group !== null) {
            ProjectGroup::firstOrCreate(['name' => $group]);
        }

        // Inertia visits (router.post) need a redirect, not JSON.
        return back();
    }

    /** Rename a group and every member's Project::group in one atomic move; merges into an existing group of the new name if one exists. */
    public function renameGroup(Request $request, string $group): RedirectResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:100'],
        ]);

        $newName = trim($validated['name']);

        if ($newName === '' || $newName === $group) {
            return back();
        }

        DB::transaction(function () use ($group, $newName): void {
            Project::query()->where('group', $group)->update(['group' => $newName]);

            $source = ProjectGroup::where('name', $group)->first();
            $destination = ProjectGroup::where('name', $newName)->first();

            if ($destination === null) {
                if ($source !== null) {
                    $source->update(['name' => $newName]);
                } else {
                    ProjectGroup::create(['name' => $newName]);
                }
            } elseif ($source !== null) {
                // Renaming into an existing group merges into it; keep the destination's color.
                $source->delete();
            }
        });

        return back();
    }

    /** Set or clear a group's display color. */
    public function updateGroupColor(Request $request, string $group): RedirectResponse
    {
        $validated = $request->validate([
            'color' => ['nullable', 'string', 'in:'.implode(',', ProjectGroup::COLORS)],
        ]);

        ProjectGroup::updateOrCreate(['name' => $group], ['color' => $validated['color'] ?? null]);

        return back();
    }

    /** Up (build & start, or rebuild if already running) every codebase in a group. */
    public function upGroup(Request $request, string $group, CliRunner $runner): RedirectResponse
    {
        $environment = (string) $request->input('environment', 'local');

        if ($environment !== 'local') {
            return back()->withErrors(['environment' => "Up runs on this computer only. Deploy {$environment} instead."]);
        }

        foreach (Project::query()->visible()->where('group', $group)->get() as $project) {
            $this->run($runner, $project, RunKind::UpProject, "Up {$this->name($project)} ({$environment})", ['up', $environment, '--no-console', '--no-test'], $environment);
        }

        return back();
    }

    /** Take every codebase in a group down (data volumes are kept). */
    public function downGroup(Request $request, string $group, CliRunner $runner): RedirectResponse
    {
        $environment = (string) $request->input('environment', 'local');

        foreach (Project::query()->visible()->where('group', $group)->get() as $project) {
            $this->run($runner, $project, RunKind::DownProject, "Down {$this->name($project)} ({$environment})", ['down', $environment, '--force'], $environment);
        }

        return back();
    }

    public function startGroup(Request $request, string $group, CliRunner $runner): RedirectResponse
    {
        $environment = (string) $request->input('environment', 'local');
        $projects = Project::query()->visible()->where('group', $group)->get();

        foreach ($projects as $project) {
            $this->run($runner, $project, RunKind::StartProject, "Start {$this->name($project)} ({$environment})", ['start', $environment], $environment);
        }

        return back();
    }

    public function stopGroup(Request $request, string $group, CliRunner $runner): RedirectResponse
    {
        $environment = (string) $request->input('environment', 'local');
        $projects = Project::query()->visible()->where('group', $group)->get();

        foreach ($projects as $project) {
            $this->run($runner, $project, RunKind::StopProject, "Stop {$this->name($project)} ({$environment})", ['stop', $environment], $environment);
        }

        return back();
    }

    public function tld(Request $request, Project $project): RedirectResponse
    {
        $validated = $request->validate([
            'tld' => ['nullable', 'string', 'in:kube,localhost,test,local,internal'],
        ]);

        $blueprintPath = "{$this->hostPath($project->path)}/.larakube.json";
        if (is_file($blueprintPath)) {
            $data = json_decode((string) file_get_contents($blueprintPath), true);
            if (is_array($data)) {
                $tld = $validated['tld'] ?? null;
                $data['localTld'] = ! empty($tld) ? ltrim(strtolower(trim($tld)), '.') : null;
                file_put_contents($blueprintPath, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
            }
        }

        return back();
    }

    public function addExtension(Request $request, Project $project): RedirectResponse
    {
        $validated = $request->validate([
            'extension' => ['required', 'string', 'regex:/^[a-z0-9_-]+$/i'],
        ]);

        $extension = strtolower(trim($validated['extension']));
        $hostPath = $this->hostPath($project->path);
        $configFile = "{$hostPath}/.larakube.json";
        $dockerfilePath = "{$hostPath}/Dockerfile.php";

        if (file_exists($configFile)) {
            $config = json_decode((string) file_get_contents($configFile), true);
            if (is_array($config)) {
                $exts = is_array($config['additionalExtensions'] ?? null) ? $config['additionalExtensions'] : [];
                if (! in_array($extension, $exts, true)) {
                    $exts[] = $extension;
                    $config['additionalExtensions'] = array_values($exts);
                    file_put_contents($configFile, json_encode($config, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)."\n");
                }
            }
        }

        if (file_exists($dockerfilePath)) {
            $dockerfile = (string) file_get_contents($dockerfilePath);

            if (preg_match('/RUN install-php-extensions (.*)/', $dockerfile, $matches)) {
                $currentExts = array_filter(explode(' ', trim($matches[1])));
                if (! in_array($extension, $currentExts, true)) {
                    $currentExts[] = $extension;
                    $newExts = implode(' ', array_unique($currentExts));
                    $dockerfile = str_replace($matches[0], "RUN install-php-extensions {$newExts}", $dockerfile);
                    file_put_contents($dockerfilePath, $dockerfile);
                }
            } elseif (preg_match('/^FROM\s+.*?\s+AS\s+base[^\n]*\n/mi', $dockerfile, $baseMatches)) {
                $block = "USER root\nRUN install-php-extensions {$extension}\nUSER www-data\n\n";
                $dockerfile = str_replace($baseMatches[0], $baseMatches[0]."\n".$block, $dockerfile);
                file_put_contents($dockerfilePath, $dockerfile);
            }
        }

        $this->inspector->inspect($project->path);

        return back();
    }

    public function removeExtension(Request $request, Project $project): RedirectResponse
    {
        $validated = $request->validate([
            'extension' => ['required', 'string'],
        ]);

        $extension = strtolower(trim($validated['extension']));
        $hostPath = $this->hostPath($project->path);
        $configFile = "{$hostPath}/.larakube.json";
        $dockerfilePath = "{$hostPath}/Dockerfile.php";

        if (file_exists($configFile)) {
            $config = json_decode((string) file_get_contents($configFile), true);
            if (is_array($config) && is_array($config['additionalExtensions'] ?? null)) {
                $config['additionalExtensions'] = array_values(array_diff($config['additionalExtensions'], [$extension]));
                file_put_contents($configFile, json_encode($config, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)."\n");
            }
        }

        if (file_exists($dockerfilePath)) {
            $dockerfile = (string) file_get_contents($dockerfilePath);

            if (preg_match('/RUN install-php-extensions (.*)/', $dockerfile, $matches)) {
                $currentExts = array_filter(explode(' ', trim($matches[1])));
                if (in_array($extension, $currentExts, true)) {
                    $remaining = array_values(array_diff($currentExts, [$extension]));
                    if (empty($remaining)) {
                        $pattern = '/\n?USER root\s*\n\s*RUN install-php-extensions[^\n]*\n\s*USER www-data\n?/m';
                        if (preg_match($pattern, $dockerfile)) {
                            $dockerfile = (string) preg_replace($pattern, "\n", $dockerfile, 1);
                        } else {
                            $dockerfile = str_replace($matches[0]."\n", '', $dockerfile);
                        }
                    } else {
                        $newExts = implode(' ', $remaining);
                        $dockerfile = str_replace($matches[0], "RUN install-php-extensions {$newExts}", $dockerfile);
                    }
                    file_put_contents($dockerfilePath, $dockerfile);
                }
            }
        }

        $this->inspector->inspect($project->path);

        return back();
    }

    public function updateRuntime(Request $request, Project $project, CliRunner $runner): RedirectResponse
    {
        $validated = $request->validate([
            'phpVersion' => ['nullable', 'string', 'in:8.2,8.3,8.4,8.5,8.1,8.0,7.4'],
            'serverVariation' => ['nullable', 'string', 'in:fpm-nginx,frankenphp,fpm-apache'],
            'environment' => ['nullable', 'string'],
        ]);

        $hostPath = $this->hostPath($project->path);
        $configFile = "{$hostPath}/.larakube.json";
        $dockerfilePath = "{$hostPath}/Dockerfile.php";

        $newPhp = isset($validated['phpVersion']) && is_string($validated['phpVersion']) ? $validated['phpVersion'] : null;
        $newServer = isset($validated['serverVariation']) && is_string($validated['serverVariation']) ? $validated['serverVariation'] : null;

        if (file_exists($configFile)) {
            $config = json_decode((string) file_get_contents($configFile), true);
            if (is_array($config)) {
                if ($newPhp !== null) {
                    $config['phpVersion'] = $newPhp;
                }
                if ($newServer !== null) {
                    $config['serverVariation'] = $newServer;
                }
                file_put_contents($configFile, json_encode($config, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)."\n");
            }
        }

        if (file_exists($dockerfilePath) && ($newPhp !== null || $newServer !== null)) {
            $dockerfile = (string) file_get_contents($dockerfilePath);
            $pattern = '/serversideup\/php:([0-9]+\.[0-9]+)-([a-z0-9_-]+)-(alpine|debian)/';
            if (preg_match($pattern, $dockerfile, $m)) {
                $targetPhp = $newPhp ?? $m[1];
                $targetServer = $newServer ?? $m[2];
                $targetOs = $m[3];
                $dockerfile = (string) preg_replace($pattern, "serversideup/php:{$targetPhp}-{$targetServer}-{$targetOs}", $dockerfile);
                file_put_contents($dockerfilePath, $dockerfile);
            }
        }

        $this->inspector->inspect($project->path);

        if ($request->boolean('heal', true)) {
            $env = (string) $request->input('environment', 'local');

            return $this->run($runner, $project, RunKind::HealProject, "Heal {$this->name($project)}", ['heal', '--force', '--prune'], $env);
        }

        return back();
    }

    public function addFeature(Request $request, Project $project, CliRunner $runner): RedirectResponse
    {
        $validated = $request->validate([
            'feature' => ['required', 'string', 'in:queues,horizon,reverb,scheduler,ssr,octane,ai,mcp,boost,scout,meet,seed-on-deploy'],
            'environment' => ['nullable', 'string'],
        ]);

        $feature = (string) $validated['feature'];
        $hostPath = $this->hostPath($project->path);
        $configFile = "{$hostPath}/.larakube.json";

        if (file_exists($configFile)) {
            $config = json_decode((string) file_get_contents($configFile), true);
            if (is_array($config)) {
                $features = is_array($config['features'] ?? null) ? $config['features'] : [];
                if (! in_array($feature, $features, true)) {
                    $features[] = $feature;
                    $config['features'] = array_values($features);
                    file_put_contents($configFile, json_encode($config, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)."\n");
                }
            }
        }

        $this->inspector->inspect($project->path);

        $env = (string) $request->input('environment', 'local');

        return $this->run($runner, $project, RunKind::HealProject, "Add Feature {$feature} to {$this->name($project)}", ['feature:add', $feature], $env);
    }

    public function removeFeature(Request $request, Project $project, CliRunner $runner): RedirectResponse
    {
        $validated = $request->validate([
            'feature' => ['required', 'string'],
            'environment' => ['nullable', 'string'],
        ]);

        $feature = (string) $validated['feature'];
        $hostPath = $this->hostPath($project->path);
        $configFile = "{$hostPath}/.larakube.json";

        if (file_exists($configFile)) {
            $config = json_decode((string) file_get_contents($configFile), true);
            if (is_array($config) && is_array($config['features'] ?? null)) {
                $config['features'] = array_values(array_diff($config['features'], [$feature]));
                file_put_contents($configFile, json_encode($config, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)."\n");
            }
        }

        $this->inspector->inspect($project->path);

        $env = (string) $request->input('environment', 'local');

        return $this->run($runner, $project, RunKind::HealProject, "Remove Feature {$feature} from {$this->name($project)}", ['feature:remove', $feature], $env);
    }

    /**
     * Whether $path is under the user's home folder or valid user workspace directory.
     * $allowHome also accepts the home folder itself: fine to create an app in, not to add as a project.
     */
    private function insideHome(string $path, bool $allowHome = false): bool
    {
        if (trim($path) === '') {
            return false;
        }

        if ($this->locator->isWindows()) {
            $linux = WslDistro::toLinux($path);
            $clean = rtrim($linux, '/');

            if (WslDistro::isSystemDirectory($clean)) {
                return false;
            }

            // 1. Inside WSL distro home: /home/larakube or /home/larakube/*
            $wslHome = WslDistro::HOME;
            if ($clean === $wslHome) {
                return $allowHome;
            }
            if (str_starts_with($clean, $wslHome.'/')) {
                return true;
            }

            // 2. Inside Windows user profile (%USERPROFILE% / C:\Users\<user> -> /mnt/c/Users/<user>)
            $hostProfile = ToolLocator::hostProfile(true);
            if ($hostProfile !== '') {
                $profileLinux = rtrim(WslDistro::toLinux($hostProfile), '/');
                if ($clean === $profileLinux) {
                    return $allowHome;
                }
                if (str_starts_with($clean, $profileLinux.'/')) {
                    return true;
                }
            }

            // 3. Any non-system folder on a mounted Windows drive (/mnt/c/..., /mnt/d/...)
            if (preg_match('#^/mnt/[a-z]/.+#i', $clean) === 1) {
                return true;
            }

            return false;
        }

        $home = ToolLocator::home();
        $resolved = realpath($path) ?: $path;

        return $home !== '' && (str_starts_with($resolved, $home.'/') || ($allowHome && $resolved === $home));
    }

    /**
     * The frameworks whose `init` wizard asks for a Let's Encrypt email, as the CLI says.
     *
     * @return list<string>
     */
    private function initEmailFrameworks(FrameworkCatalog $frameworks): array
    {
        return array_column(array_filter($frameworks->catalog()['frameworks'] ?? [], fn (array $framework): bool => ! empty($framework['initEmail'])), 'slug');
    }

    /**
     * The wizard's answers as LaraKube CLI flags: the Let's Encrypt email and,
     * with $withOptions, the Laravel options form (minus the $skip questions).
     *
     * @param  list<string>  $skip
     * @return list<string>|RedirectResponse
     */
    private function wizardFlags(Request $request, LaravelOptions $laravel, bool $withOptions, array $skip = []): array|RedirectResponse
    {
        if ($withOptions && $laravel->questions() === null) {
            return back()->withErrors(['framework' => 'Update the LaraKube CLI from Setup to set up Laravel apps.']);
        }

        $email = $request->validate(['email' => ['required', 'email']])['email'];
        $flags = [];

        if ($withOptions) {
            $answers = $request->input('laravel', []);
            $resolved = $laravel->flags(array_diff_key(is_array($answers) ? $answers : [], array_flip($skip)));

            if ($resolved['errors'] !== []) {
                return back()->withErrors(collect($resolved['errors'])->mapWithKeys(fn (string $error, string $key): array => ["laravel.{$key}" => $error])->all());
            }

            $flags = $resolved['flags'];
        }

        Cache::forever(self::EMAIL_CACHE_KEY, $email);

        return ["--email={$email}", ...$flags];
    }

    private function lastScaffold(Project $project): ?Run
    {
        return Run::query()
            ->where(fn ($q) => $q->where('project_id', $project->id)->orWhere('subject', "project:{$project->id}"))
            ->where('kind', RunKind::NewProject)
            ->latest('id')
            ->first();
    }

    /**
     * A create can run again when it failed or was cancelled, recorded what it
     * ran, and left no folder behind to collide with.
     */
    private function canRetry(Project $project, Run $run): bool
    {
        return in_array($run->status, [RunStatus::Failed, RunStatus::Cancelled], true)
            && $this->recordedArguments($run) !== []
            && is_dir($this->hostPath($run->meta['cwd'] ?? ''))
            && ! file_exists($this->hostPath($project->path));
    }

    /**
     * What a create run ran, as recorded in its meta.
     *
     * @return list<string>
     */
    private function recordedArguments(Run $run): array
    {
        $decoded = json_decode($run->meta['arguments'] ?? '', true);

        return is_array($decoded) ? array_values(array_filter($decoded, is_string(...))) : [];
    }

    private function name(Project $project): string
    {
        return $this->inspector->inspect($project->path)['name'];
    }

    private function resolveRunEnvironment(Run $run): string
    {
        if ($run->environment !== null && $run->environment !== '') {
            return $run->environment;
        }

        $meta = $run->meta;
        if (is_array($meta) && ! empty($meta['environment'])) {
            return strtolower(trim((string) $meta['environment']));
        }

        if (preg_match('/\(([^)]+)\)/', $run->label, $matches)) {
            return strtolower(trim($matches[1]));
        }

        if (in_array($run->kind, [RunKind::UpProject, RunKind::HealProject, RunKind::ReloadProject, RunKind::DownProject, RunKind::StartProject, RunKind::StopProject, RunKind::PreviewUpProject, RunKind::PreviewDownProject, RunKind::InitProject, RunKind::NewProject, RunKind::CloneProject], true)) {
            return 'local';
        }

        if (in_array($run->kind, [RunKind::DeployApp, RunKind::LinkServer, RunKind::ConfigureHost, RunKind::ConfigureBackingServices, RunKind::ConnectStorage, RunKind::ConfigureCi, RunKind::ConfigureReplicas, RunKind::ConfigureAutoscale, RunKind::ConfigureResources, RunKind::DotenvPush, RunKind::DotenvPull], true)) {
            return 'production';
        }

        return 'local';
    }

    /**
     * @param  list<string>  $arguments
     * @param  array<string, string>  $secretEnvironment  credentials passed by env, never stored on the Run
     */
    private function run(CliRunner $runner, Project $project, RunKind $kind, string $label, array $arguments, ?string $environment = null, array $secretEnvironment = []): RedirectResponse
    {
        abort_unless($project->existsOnHost(), 404);

        $projectName = $this->name($project);
        $env = $environment !== null && $environment !== '' ? $environment : 'local';

        $meta = ['project' => (string) $project->id];
        if ($environment !== null && $environment !== '') {
            $meta['environment'] = $environment;
        }

        $run = $runner->start(
            label: $label,
            arguments: $arguments,
            secretEnvironment: $secretEnvironment,
            kind: $kind,
            subject: "project:{$project->id}",
            meta: $meta,
            cwd: $project->path,
            targetType: 'project',
            targetName: $projectName,
            projectId: $project->id,
            projectName: $projectName,
            environment: $env,
        );

        return back();
    }

    /**
     * @return array<string, array{replicas: int, readyReplicas: int, deploymentsCount: int}>
     */
    private function localWorkloadStatuses(ToolLocator $locator): array
    {
        return $this->workloadStatus->localWorkloadStatuses($locator);
    }

    /**
     * @param  array<string, mixed>  $inspection
     * @param  array<string, array{replicas: int, readyReplicas: int, deploymentsCount: int}>  $workloads
     * @return array{state: 'running'|'paused'|'starting'|'stopping'|'down'|'uninitialized', label: string, tone: 'ok'|'warn'|'busy'|'muted', domain?: string, replicas?: int, readyReplicas?: int}
     */
    private function resolveLocalStatus(Project $project, array $inspection, ?Run $activeRun, array $workloads): array
    {
        return $this->workloadStatus->resolveLocalStatus($project, $inspection, $activeRun, $workloads);
    }
}
