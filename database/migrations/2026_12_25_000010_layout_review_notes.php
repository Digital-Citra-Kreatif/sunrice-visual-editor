<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** What a version is called, and what its reviewer asked to change. Reviews from before have neither. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sve_layout_reviews', function (Blueprint $table): void {
            $table->string('name', 80)->nullable();
            $table->text('note')->nullable();
            $table->timestamp('returned_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('sve_layout_reviews', function (Blueprint $table): void {
            $table->dropColumn(['name', 'note', 'returned_at']);
        });
    }
};
