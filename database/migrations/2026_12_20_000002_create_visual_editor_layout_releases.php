<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('sve_layout_approvals', function (Blueprint $table): void {
            $table->uuid('revision')->primary();
            $table->string('scope', 64);
            $table->string('reviewer', 128);
            $table->uuid('expected_epoch')->nullable();
            $table->string('fingerprint', 64);
            $table->timestamp('expires_at');
        });
        Schema::create('sve_layout_active', function (Blueprint $table): void {
            $table->string('scope', 64)->primary();
            $table->uuid('release')->nullable();
            $table->uuid('epoch')->nullable();
        });
        Schema::create('sve_layout_releases', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->string('scope', 64);
            $table->uuid('revision');
            $table->unsignedSmallInteger('schema_version');
            $table->string('renderer_version', 120);
            $table->text('css');
            $table->string('css_digest', 64);
            $table->timestamp('created_at');
            $table->index(['scope', 'created_at']);
        });
        Schema::create('sve_layout_audit', function (Blueprint $table): void {
            $table->id();
            $table->string('scope', 64);
            $table->string('actor', 128);
            $table->string('action', 16);
            $table->uuid('revision')->nullable();
            $table->uuid('from_release')->nullable();
            $table->uuid('to_release')->nullable();
            $table->unsignedInteger('elapsed_ms');
            $table->timestamp('occurred_at');
            $table->index(['scope', 'id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('sve_layout_audit');
        Schema::dropIfExists('sve_layout_releases');
        Schema::dropIfExists('sve_layout_active');
        Schema::dropIfExists('sve_layout_approvals');
    }
};
