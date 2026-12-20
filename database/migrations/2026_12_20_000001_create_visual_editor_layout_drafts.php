<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('sve_layout_heads', function (Blueprint $table): void {
            $table->string('scope', 64);
            $table->string('actor', 128);
            $table->string('workspace', 36);
            $table->uuid('revision')->nullable();
            $table->primary(['scope', 'actor', 'workspace']);
        });
        Schema::create('sve_layout_revisions', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->string('scope', 64);
            $table->string('actor', 128);
            $table->string('workspace', 36);
            $table->uuid('operation');
            $table->uuid('parent')->nullable();
            $table->unsignedSmallInteger('schema_version');
            $table->string('digest', 64);
            $table->text('tree');
            $table->timestamp('created_at');
            $table->unique(['scope', 'actor', 'operation']);
        });
        Schema::create('sve_layout_reviews', function (Blueprint $table): void {
            $table->uuid('revision')->primary();
            $table->string('scope', 64);
            $table->string('reviewer', 128);
            $table->timestamp('requested_at');
            $table->index(['scope', 'reviewer', 'requested_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('sve_layout_reviews');
        Schema::dropIfExists('sve_layout_revisions');
        Schema::dropIfExists('sve_layout_heads');
    }
};
