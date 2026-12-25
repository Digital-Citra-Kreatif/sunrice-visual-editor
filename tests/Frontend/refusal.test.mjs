import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layoutRequest, LayoutRequestError } from '../../resources/js/layout/model.ts';

const answer = (status, body) => { globalThis.fetch = async () => new Response(body, { status }); };
globalThis.document = { cookie: '' };

test('says what to do when the server refuses without words of its own', async () => {
    for (const [status, words] of [[401, /signed out.*sign in in another tab/i], [419, /signed out/i], [403, /administrator/], [429, /wait a minute/i], [500, /still here/i], [502, /still here/i]]) {
        for (const body of ['{"message":""}', '<h1>Bad gateway</h1>', '']) {
            answer(status, body);
            await assert.rejects(layoutRequest('/save', {}), error => error instanceof LayoutRequestError && error.status === status && words.test(error.message), String(status));
        }
    }
});

test('keeps the words of the server where it has any', async () => {
    answer(422, '{"message":"x","errors":{"tree":["A link has no address."]}}');
    await assert.rejects(layoutRequest('/save', {}), /A link has no address\./);
});

test('a connection lost halfway through an answer is a lost connection', async () => {
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => { throw new TypeError('network error'); } });
    await assert.rejects(layoutRequest('/save', {}), error => error instanceof TypeError);
});

test('takes no answer it cannot read for a success', async () => {
    for (const body of ['<h1>Back soon</h1>', '']) {
        answer(200, body);
        await assert.rejects(layoutRequest('/approve', {}), error => error instanceof LayoutRequestError && /could not be read/.test(error.message));
    }
});
