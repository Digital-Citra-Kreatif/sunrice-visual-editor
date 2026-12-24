<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('sve_canvas_projects', function (Blueprint $table): void {
            $table->string('slot', 64)->primary();
            $table->uuid('revision');
            $table->longText('payload');
            $table->timestamp('updated_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('sve_canvas_projects');
    }
};
