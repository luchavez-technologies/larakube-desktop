<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::dropIfExists('mail_accounts');
        Schema::dropIfExists('mail_domains');
        Schema::dropIfExists('sso_grants');

        $columns = array_values(array_filter([
            'backup_sync_status',
            'backup_configured',
            'backup_data',
            'backup_last_synced_at',
            'backup_last_sync_error',
        ], fn (string $column): bool => Schema::hasColumn('servers', $column)));

        if ($columns !== []) {
            Schema::table('servers', function (Blueprint $table) use ($columns): void {
                $table->dropColumn($columns);
            });
        }
    }

    public function down(): void
    {
        Schema::table('servers', function (Blueprint $table): void {
            if (! Schema::hasColumn('servers', 'backup_sync_status')) {
                $table->string('backup_sync_status')->default('stale')->after('plex_data');
            }
            if (! Schema::hasColumn('servers', 'backup_configured')) {
                $table->boolean('backup_configured')->nullable()->after('backup_sync_status');
            }
            if (! Schema::hasColumn('servers', 'backup_data')) {
                $table->json('backup_data')->nullable()->after('backup_configured');
            }
            if (! Schema::hasColumn('servers', 'backup_last_synced_at')) {
                $table->timestamp('backup_last_synced_at')->nullable()->after('backup_configured');
            }
            if (! Schema::hasColumn('servers', 'backup_last_sync_error')) {
                $table->text('backup_last_sync_error')->nullable()->after('backup_last_synced_at');
            }
        });
    }
};
