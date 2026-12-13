const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { WhatSync } = require('../dist/nodes/WhatSync/WhatSync.node.js');
const { WhatSyncTrigger } = require('../dist/nodes/WhatSyncTrigger/WhatSyncTrigger.node.js');
const { formatOutput } = require('../dist/nodes/WhatSync/OutputFunctions.js');
const { NodeHelpers } = require('n8n-workflow');

test('n8n shows workflow and AI output controls in their respective modes', () => {
	const description = new WhatSync().description;
	const property = name => description.properties.find(p => p.name === name);
	const visible = (name, asTool, parameters = {}) => NodeHelpers.displayParameter(parameters, property(name), { typeVersion: 1 }, { ...description, name: asTool ? 'whatSyncTool' : 'whatSync' });
	assert.equal(visible('simplify', false), true);
	assert.equal(visible('simplify', true), false);
	assert.equal(visible('output', false), false);
	assert.equal(visible('output', true), true);
	assert.equal(visible('outputFields', true, { output: 'raw' }), false);
	assert.equal(visible('outputFields', true, { output: 'selected' }), true);
});

function execution(parameters = {}, response = {}, asTool = false, count = 1) {
	const requests = [];
	const context = {
		getInputData: () => Array.from({ length: count }, () => ({ json: {} })),
		getExecutionId: () => 'offline-release-test',
		getNode: () => ({ id: 'offline-node', name: 'WhatSync', type: 'n8n-nodes-whatsync.whatSync', typeVersion: 1, position: [0, 0] }),
		getNodeParameter: (name, _index, fallback) => ({ resource: 'account', operation: 'get', ...parameters })[name] ?? fallback,
		getCredentials: async () => ({ baseUrl: 'https://whatsync.app' }),
		isToolExecution: () => asTool,
		continueOnFail: () => false,
		helpers: {
			httpRequestWithAuthentication: async (_credential, request) => {
				assert.ok(request.url.startsWith('https://whatsync.app/'));
				requests.push(request);
				return { statusCode: 200, body: response };
			},
		},
	};
	return { context, requests, run: () => new WhatSync().execute.call(context) };
}

test('existing workflows keep the complete response and paired items by default', async () => {
	const response = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`field${i}`, i]));
	for (const asTool of [false, true]) {
		const run = execution({}, response, asTool);
		const [[item]] = await run.run();
		assert.deepEqual(item.json, response);
		assert.deepEqual(item.pairedItem, { item: 0 });
		assert.equal(run.requests.length, 1);
	}
});

test('simplifying workflow and AI output preserves identifiers and uses no extra requests', async () => {
	const response = { id: 'item', status: 'sent', text: 'offline sample', ...Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`field${i}`, i])) };
	for (const asTool of [false, true]) {
		const run = execution(asTool ? { output: 'simplified' } : { simplify: true }, response, asTool);
		const [[item]] = await run.run();
		assert.equal(Object.keys(item.json).length, 10);
		assert.equal(item.json.id, 'item');
		assert.equal(item.json.text, 'offline sample');
		assert.equal(item.json.status, 'sent');
		assert.equal(Object.keys(response).length, 18);
		assert.equal(run.requests.length, 1);
	}
});

test('AI selected fields keep identity fields, omit unselected data, and ignore inherited properties', async () => {
	const response = { id: 'item', jid: 'group', text: 'offline sample', private_detail: 'omit' };
	const run = execution({ output: 'selected', outputFields: ['text', 'text', 'missing', 'constructor'] }, response, true);
	const [[item]] = await run.run();
	assert.deepEqual(item.json, { id: 'item', jid: 'group', text: 'offline sample' });
	assert.deepEqual(formatOutput(response, 'selected'), { id: 'item', jid: 'group' });
	assert.equal(run.requests.length, 1);
});

test('formatting output keeps send retry keys stable and separate for each input item', async () => {
	const run = execution({ resource: 'message', operation: 'send', sendTo: 'conversationId', conversationId: 'offline-chat', channel: 'auto', text: 'offline sample', simplify: true }, { sent: true, intent_id: 'offline-intent' }, false, 2);
	await run.run();
	await run.run();
	assert.equal(run.requests.length, 4);
	const keys = run.requests.map(request => request.body.idempotencyKey);
	assert.equal(keys[0], keys[2]);
	assert.equal(keys[1], keys[3]);
	assert.notEqual(keys[0], keys[1]);
	assert.ok(run.requests.every(request => request.url.endsWith('/api/v1/tools/send_message')));
});

test('Business template opt-in refusal happens before any request', async () => {
	const run = execution({ resource: 'message', operation: 'sendTemplate', recipientOptIn: false });
	await assert.rejects(run.run(), /Confirm that the recipient agreed/);
	assert.equal(run.requests.length, 0);
});

test('trigger accepts a signed event once and rejects altered or stale signatures', async () => {
	const key = Buffer.alloc(32, 7);
	const secret = `whsec_${key.toString('base64')}`;
	const body = { id: 'offline-event', type: 'message.received', data: { message: { chat_type: 'direct', text: 'offline sample' } } };
	const rawBody = Buffer.from(JSON.stringify(body));
	const state = { webhookId: 'test-id', webhookSecret: secret };
	let timestamp = String(Math.floor(Date.now() / 1000));
	let signedBody = rawBody;
	let rejection;
	const context = {
		getNode: () => ({ id: 'trigger', name: 'Trigger', type: 'n8n-nodes-whatsync.whatSyncTrigger', typeVersion: 1.1, position: [0, 0] }),
		getCredentials: async () => ({ apiKey: 'offline-only' }),
		getWorkflowStaticData: () => state,
		getRequestObject: () => ({ rawBody }),
		getResponseObject: () => ({ status(code) { rejection = code; return this; }, json() {} }),
		getHeaderData: () => ({
			'webhook-id': body.id,
			'webhook-timestamp': timestamp,
			'webhook-signature': `v1,${createHmac('sha256', key).update(`${body.id}.${timestamp}.`).update(signedBody).digest('base64')}`,
		}),
		getBodyData: () => body,
		getNodeParameter: name => name === 'events' ? ['message.received'] : { chatType: 'direct' },
		helpers: { returnJsonArray: event => [{ json: event }] },
	};
	const trigger = new WhatSyncTrigger();
	assert.equal((await trigger.webhook.call(context)).workflowData[0][0].json.id, body.id);
	assert.equal((await trigger.webhook.call(context)).workflowData, undefined);
	signedBody = Buffer.from('{}');
	assert.deepEqual(await trigger.webhook.call(context), { noWebhookResponse: true });
	assert.equal(rejection, 401);
	signedBody = rawBody;
	timestamp = String(Math.floor(Date.now() / 1000) - 3600);
	assert.deepEqual(await trigger.webhook.call(context), { noWebhookResponse: true });
	assert.equal(rejection, 401);
});

test('all shipped workflow examples omit saved credentials, webhook IDs and instance data', () => {
	const manifest = require('../package.json');
	assert.ok(!manifest.files.includes('examples'));
	const paths = manifest.files.filter(path => path.startsWith('examples/') && path.endsWith('.json'));
	assert.equal(paths.length, 5);
	assert.ok(!paths.includes('examples/n8n-cloud-group-received-and-email-team.json'));
	for (const path of paths) {
		const workflow = JSON.parse(readFileSync(new URL(`../${path}`, `file://${__filename}`), 'utf8'));
		assert.ok(!workflow.active, path);
		for (const key of ['staticData', 'pinData', 'meta', 'id', 'versionId']) assert.equal(workflow[key], undefined, `${path}: ${key}`);
		for (const node of workflow.nodes) {
			assert.equal(node.credentials, undefined, `${path}: credentials`);
			assert.equal(node.webhookId, undefined, `${path}: webhookId`);
		}
	}
});
