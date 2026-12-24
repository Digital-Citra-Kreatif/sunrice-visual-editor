<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sve_canvas_projects', function (Blueprint $table): void {
            $table->mediumText('card')->nullable();
        });
        Schema::create('sve_canvas_history', function (Blueprint $table): void {
            $table->id();
            $table->string('slot', 64);
            $table->uuid('revision');
            $table->mediumText('payload');
            $table->timestamp('saved_at');
            $table->index(['slot', 'id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('sve_canvas_history');
        Schema::table('sve_canvas_projects', function (Blueprint $table): void {
            $table->dropColumn('card');
        });
    }
};
