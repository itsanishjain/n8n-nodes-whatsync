const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { test } = require('node:test');
const { WhatSyncTrigger } = require('../dist/nodes/WhatSyncTrigger/WhatSyncTrigger.node.js');
const { WhatSyncApi } = require('../dist/credentials/WhatSyncApi.credentials.js');
const { whatSyncApiRequest } = require('../dist/nodes/WhatSync/GenericFunctions.js');
const trigger = new WhatSyncTrigger();
const hooks = trigger.webhookMethods.default;
const key = Buffer.alloc(32, 4);
const secret = 'whsec_' + key.toString('base64');
const url = 'https://example.invalid/trigger';

function fixture(filters = {}, typeVersion = 1.1, endpoint = { id: 'endpoint', status: 'active', url }) {
	const state = {};
	const requests = [];
	const credentials = { apiKey: 'test-only-credential' };
	const context = {
		getNode: () => ({ id: 'trigger', name: 'Trigger', type: 'n8n-nodes-whatsync.whatSyncTrigger', typeVersion, position: [0, 0] }),
		getWorkflow: () => ({ name: 'Example' }),
		getNodeParameter: name => name === 'events' ? ['message.received'] : filters,
		getNodeWebhookUrl: () => url,
		getWorkflowStaticData: () => state,
		getCredentials: async () => credentials,
		helpers: {
			returnJsonArray: event => [{ json: event }],
			httpRequestWithAuthentication: async (_, request) => {
				requests.push(request);
				return { statusCode: 200, body: request.method === 'POST' ? { id: 'endpoint', secret } : {
					endpoints: [endpoint],
				} };
			},
		},
	};
	async function receive(id, group) {
		const event = { id, type: 'message.received', data: { message: { chat_type: 'group', group: { id: group } } } };
		const rawBody = Buffer.from(JSON.stringify(event));
		const time = String(Math.floor(Date.now() / 1000));
		const sig = createHmac('sha256', key).update(id + '.' + time + '.').update(rawBody).digest('base64');
		return trigger.webhook.call({
			...context,
			getRequestObject: () => ({ rawBody }),
			getResponseObject: () => assert,
			getBodyData: () => event,
			getHeaderData: () => ({ 'webhook-id': id, 'webhook-timestamp': time, 'webhook-signature': 'v1,' + sig }),
		});
	}
	return { state, context, requests, credentials, receive };
}

test('new registrations and legacy state protect secrets in serialized workflows', async () => {
	for (const legacy of [true, false]) {
		const { state, context, receive } = fixture();
		if (legacy) {
			Object.assign(state, { webhookId: 'endpoint', webhookSecret: secret });
			assert.equal(await hooks.checkExists.call(context), true);
		} else assert.equal(await hooks.create.call(context), true);
		assert.equal(state.webhookSecret, undefined);
		assert.match(state.sealedSecret, /^v1\./);
		assert.ok(!JSON.stringify(state).includes(secret));
		assert.ok(!JSON.stringify(state).includes('test-only-credential'));
		const saved = state.sealedSecret;
		assert.ok((await receive('1', 'team')).workflowData);
		assert.equal(state.sealedSecret, saved);
	}
});

test('another credential, modified ciphertext or a different endpoint cannot open saved state', async () => {
	for (const change of ['key', 'data', 'endpoint']) {
		const { context, credentials, state, receive, requests } = fixture();
		await hooks.create.call(context);
		if (change === 'key') credentials.apiKey = 'another-test-key';
		if (change === 'data') state.sealedSecret = state.sealedSecret.slice(0, 3) + (state.sealedSecret[3] === 'A' ? 'B' : 'A') + state.sealedSecret.slice(4);
		if (change === 'endpoint') state.webhookId = 'other';
		await assert.rejects(receive('1', 'team'), /Cannot open/);
		assert.deepEqual(requests.map(r => r.method), ['POST']);
	}
});

test('checking an unknown endpoint cannot remove it', async () => {
	const { context, requests } = fixture();
	await assert.rejects(hooks.checkExists.call(context), /already uses/);
	assert.deepEqual(requests.map(r => r.method), ['GET']);
});

test('group-only needs a choice both at activation and on delivery', async () => {
	const filters = { chatType: 'group', groupId: ' ' };
	const { context, receive, requests } = fixture(filters);
	await assert.rejects(hooks.create.call(context), /Choose a Group/);
	assert.equal(requests.length, 0);
	filters.groupId = 'team';
	await hooks.create.call(context);
	assert.ok((await receive('1', 'team')).workflowData);
	assert.equal((await receive('2', 'private')).workflowData, undefined);
	filters.groupId = '';
	assert.equal((await receive('3', 'private')).workflowData, undefined);
	filters.allGroups = true;
	assert.ok((await receive('4', 'private')).workflowData);
	filters.groupId = 'team';
	assert.equal((await receive('5', 'private')).workflowData, undefined);
});

test('version 1 workflows from 0.1.2 keep working: Groups Only without a Group ID means every group', async () => {
	const { context, receive } = fixture({ chatType: 'group', groupId: '' }, 1);
	assert.equal(await hooks.create.call(context), true);
	assert.ok((await receive('1', 'team')).workflowData);
	assert.ok((await receive('2', 'other')).workflowData);
	// A blank Group ID on a Direct Chats Only trigger is not a group choice in any version.
	const direct = fixture({ chatType: 'direct', groupId: '' });
	assert.equal(await hooks.create.call(direct.context), true);
});

test('our own paused endpoint, or one a replaced API key cannot open, is replaced instead of blocking activation', async () => {
	for (const change of ['disabled', 'key']) {
		const endpoint = { id: 'endpoint', status: 'active', url };
		const { context, credentials, state, requests } = fixture({}, 1.1, endpoint);
		await hooks.create.call(context);
		if (change === 'disabled') endpoint.status = 'disabled';
		if (change === 'key') credentials.apiKey = 'replaced-test-key';
		assert.equal(await hooks.checkExists.call(context), false);
		assert.deepEqual(requests.map(r => r.method), ['POST', 'GET', 'DELETE']);
		assert.match(requests[2].url, /\/api\/v1\/webhooks\/endpoint$/);
		assert.equal(state.webhookId, undefined);
		assert.equal(state.sealedSecret, undefined);
	}
});

test('group alert checks explicit consent independently of trigger version', () => {
	const workflow = require('../examples/group-message-alert.json');
	const checks = workflow.nodes.find(n => n.name === 'From the group?').parameters.conditions.conditions;
	const expr = checks.find(c => c.leftValue.includes('groupId')).leftValue;
	const fn = new Function('$json', '$', 'return (' + expr.slice(3, -2) + ')');
	const passes = filters => fn({ data: { message: { group: { id: 'team' } } } }, () => ({ params: { filters } }));
	assert.equal(passes({}), false);
	assert.equal(passes({ groupId: 'private' }), false);
	assert.equal(passes({ groupId: 'team' }), true);
	assert.equal(passes({ allGroups: true }), true);
});

test('credential tests and actual calls use the official origin and reject redirects', async () => {
	const { credentials, context, requests } = fixture();
	const { test: check } = new WhatSyncApi();
	assert.equal(check.request.baseURL, 'https://whatsync.app');
	assert.equal(check.request.disableFollowRedirect, true);
	credentials.baseUrl = 'https://example.invalid';
	await assert.rejects(whatSyncApiRequest.call(context, 'GET', '/api/v1/me'), /custom server/);
	assert.equal(requests.length, 0);
	credentials.baseUrl = 'https://whatsync.app/';
	await whatSyncApiRequest.call(context, 'GET', '/api/v1/me');
	assert.equal(requests[0].url, 'https://whatsync.app/api/v1/me');
	assert.equal(requests[0].disableFollowRedirect, true);
});
