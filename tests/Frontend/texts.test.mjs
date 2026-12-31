import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

// The pages that speak the panel's language. Their Indonesian is checked in tests/Feature/TextsTest.php.
const folder = new URL('../../resources/js/', import.meta.url);
const files = readdirSync(folder, { recursive: true }).filter(name => /\.tsx?$/.test(name) && !name.endsWith('.d.ts'));
const shown = new Set(['aria-label', 'aria-description', 'title', 'placeholder', 'alt', 'label', 'caption', 'hint']);
/** The same in both: units, and what is printed on a keyboard. */
const same = new Set(['px', 'KB', 'Alt', 'Ctrl', 'Delete']);
const words = /\p{L}{2}/u;

/** Every place in the file that `look` has something to say about. */
function places(name, look) {
    const file = ts.createSourceFile(name, readFileSync(new URL(name, folder), 'utf8'), ts.ScriptTarget.Latest, true);
    const found = [];
    const visit = node => {
        const said = look(node);
        if (said) found.push(`${name}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${said}`);
        ts.forEachChild(node, visit);
    };
    visit(file);
    return found;
}

test('every text is looked up as it is written, so its Indonesian can be checked', () => {
    assert.ok(files.length > 40);
    assert.deepEqual(files.flatMap(name => places(name, node => ts.isCallExpression(node) && node.expression.getText() === 't'
        && !ts.isStringLiteral(node.arguments[0] ?? node) && node.getText())), []);
});

test('no words on the screen stay English', () => {
    assert.deepEqual(files.flatMap(name => places(name, node => {
        if (ts.isJsxText(node)) return words.test(node.text) && !same.has(node.text.trim()) && node.text.trim();
        if (!ts.isJsxAttribute(node) || !shown.has(node.name.getText())) return null;
        const value = node.initializer && ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer;
        const bare = part => part && (ts.isStringLiteralLike(part) ? words.test(part.text)
            : ts.isTemplateExpression(part) ? words.test(part.head.text + part.templateSpans.map(span => span.literal.text).join(' '))
            : ts.isConditionalExpression(part) && (bare(part.whenTrue) || bare(part.whenFalse)));
        return bare(value) && value.getText();
    })), []);
});
