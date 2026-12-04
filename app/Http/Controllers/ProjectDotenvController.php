<?php

namespace App\Http\Controllers;

use App\Enums\RunKind;
use App\Models\Project;
use App\Services\LaraKube\CliRunner;
use App\Services\LaraKube\ProjectDotenv;
use App\Services\LaraKube\ProjectInspector;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;

class ProjectDotenvController extends Controller
{
    public function __construct(
        private ProjectInspector $inspector,
        private ProjectDotenv $dotenv,
        private CliRunner $runner,
    ) {}

    public function status(Request $request, Project $project): JsonResponse
    {
        $environment = (string) $request->input('environment', 'production');
        $reveal = $request->boolean('reveal');

        $status = $this->dotenv->get($project->path, $environment, $reveal);
        $inspection = $this->inspector->inspect($project->path);

        return response()->json([
            'environment' => $environment,
            'status' => $status,
            'pushMeta' => $this->dotenv->pushMetadata($project, $environment, $inspection),
        ]);
    }

    public function update(Request $request, Project $project): JsonResponse
    {
        abort_unless($project->existsOnHost(), 404);

        $environment = (string) $request->input('environment', 'production');
        $variables = (array) $request->input('variables', []);
        $redeploy = $request->boolean('redeploy');

        // Pushing and restarting can take minutes, so Save & Redeploy runs both as runs with live
        // progress; the restart starts once the push has succeeded (RecordRunOutput).
        if ($redeploy && $environment !== 'local' && ! $this->isStatic($project)) {
            $filename = $this->dotenv->write($project->path, $environment, $variables);
            $this->dotenv->forgetRemoteCiCache($project->path, $environment);
            $this->start($project, RunKind::DotenvPush, "Push secret keys to {$environment}", ['dotenv:push', $environment], $environment, ['restart_after' => '1']);

            return response()->json([
                'success' => true,
                'started' => true,
                'message' => "Saved to {$filename}. Pushing to {$environment}, then restarting the app's pods…",
            ]);
        }

        $result = $this->dotenv->update($project->path, $environment, $variables, $redeploy);
        $inspection = $this->inspector->inspect($project->path);
        $result['pushMeta'] = $this->dotenv->pushMetadata($project, $environment, $inspection);

        return response()->json($result);
    }

    public function classify(Request $request, Project $project): JsonResponse
    {
        $validated = $request->validate([
            'environment' => ['nullable', 'string'],
            'key' => ['required', 'string', 'regex:/^[A-Za-z_][A-Za-z0-9_]*$/'],
            'value' => ['nullable', 'string'],
        ]);

        $environment = (string) ($validated['environment'] ?? 'production');
        $key = (string) $validated['key'];
        $value = isset($validated['value']) ? (string) $validated['value'] : null;

        return response()->json([
            'classification' => $this->dotenv->classify($project->path, $environment, $key, $value),
        ]);
    }

    public function mark(Request $request, Project $project): JsonResponse
    {
        abort_unless($project->existsOnHost(), 404);

        $validated = $request->validate([
            'environment' => ['nullable', 'string'],
            'key' => ['required', 'string', 'regex:/^[A-Za-z_][A-Za-z0-9_]*$/'],
            'action' => ['required', 'string', 'in:secret,setting,build,setting-build,runtime,reset'],
            'reveal' => ['nullable', 'boolean'],
        ]);

        $environment = (string) ($validated['environment'] ?? 'production');
        $key = (string) $validated['key'];
        $action = (string) $validated['action'];
        $reveal = (bool) ($validated['reveal'] ?? false);

        $result = $this->dotenv->mark($project->path, $key, $action);

        if (! $result['success']) {
            return response()->json([
                'success' => false,
                'error' => $result['error'] ?? 'Failed to update key classification.',
            ], 422);
        }

        return response()->json([
            'success' => true,
            'result' => $result,
            'status' => $this->dotenv->get($project->path, $environment, $reveal),
        ]);
    }

    public function push(Request $request, Project $project): RedirectResponse
    {
        $environment = (string) $request->input('environment', 'production');
        $label = $this->isStatic($project) && $environment !== 'local'
            ? "Push build environment to CI ({$environment})"
            : "Push secret keys to {$environment}";

        $this->dotenv->forgetRemoteCiCache($project->path, $environment);

        return $this->run($project, RunKind::DotenvPush, $label, ['dotenv:push', $environment], $environment);
    }

    public function pull(Request $request, Project $project): RedirectResponse
    {
        $environment = (string) $request->input('environment', 'production');
        $label = "Pull secret keys from {$environment}";

        return $this->run($project, RunKind::DotenvPull, $label, ['dotenv:pull', $environment], $environment);
    }

    /** A rolling restart of the environment's app pods, so they pick up its current settings. */
    public function redeploy(Request $request, Project $project): RedirectResponse
    {
        $environment = (string) $request->input('environment', 'production');

        return $this->run($project, RunKind::RestartProject, "Restart app pods ({$environment})", ['restart', $environment], $environment);
    }

    /** Static sites build their environment into CI; there are no app pods to restart. */
    private function isStatic(Project $project): bool
    {
        $framework = strtolower((string) ($this->inspector->inspect($project->path)['framework'] ?? ''));

        return in_array($framework, ['astro', 'vite', 'vue', 'react', 'svelte', 'solid', 'docusaurus'], true);
    }

    /**
     * @param  list<string>  $arguments
     */
    private function run(Project $project, RunKind $kind, string $label, array $arguments, string $environment): RedirectResponse
    {
        $this->start($project, $kind, $label, $arguments, $environment);

        return back();
    }

    /**
     * @param  list<string>  $arguments
     * @param  array<string, string>  $meta
     */
    private function start(Project $project, RunKind $kind, string $label, array $arguments, string $environment, array $meta = []): void
    {
        abort_unless($project->existsOnHost(), 404);

        $projectName = $this->inspector->inspect($project->path)['name'];

        $this->runner->start(
            label: $label,
            arguments: $arguments,
            kind: $kind,
            subject: "project:{$project->id}",
            meta: [
                'project' => (string) $project->id,
                'environment' => $environment,
                ...$meta,
            ],
            cwd: $project->path,
            targetType: 'project',
            targetName: $projectName,
            projectId: $project->id,
            projectName: $projectName,
            environment: $environment,
        );
    }
}
