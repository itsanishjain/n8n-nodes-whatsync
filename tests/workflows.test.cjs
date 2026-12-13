const assert = require('node:assert/strict');
const { test } = require('node:test');
const { WhatSync } = require('../dist/nodes/WhatSync/WhatSync.node.js');
const workflow = require('../examples/group-received-and-email-team.json');

async function listChats(page, parameters = {}) {
	let requests = 0;
	const context = {
		getInputData: () => [{ json: {} }],
		getExecutionId: () => 'offline-test',
		getNode: () => ({ id: 'test', name: 'WhatSync', type: 'n8n-nodes-whatsync.whatSync', typeVersion: 1, position: [0, 0] }),
		getNodeParameter: (name, _index, fallback) => ({ resource: 'chat', operation: 'getAll', returnAll: true, ...parameters })[name] ?? fallback,
		getCredentials: async () => ({ baseUrl: 'https://whatsync.app' }),
		continueOnFail: () => false,
		helpers: {
			httpRequestWithAuthentication: async (_credential, request) => {
				assert.equal(request.url, 'https://whatsync.app/api/v1/tools/list_conversations');
				requests++;
				return { statusCode: 200, body: page(request.body, requests) };
			},
		},
	};
	const [items] = await new WhatSync().execute.call(context);
	return { items, requests };
}

test('an empty page stops even if the API supplies another cursor', async () => {
	const result = await listChats(() => ({ conversations: [], next_cursor: 'next' }));
	assert.equal(result.requests, 1);
	assert.equal(result.items.length, 0);
});

test('a repeated cursor stops instead of looping', async () => {
	const result = await listChats(() => ({ conversations: [{ id: 'chat' }], next_cursor: 'same' }));
	assert.equal(result.requests, 2);
});

test('small pages with new cursors are bounded at 100 API requests', async () => {
	const result = await listChats((_input, number) => ({ conversations: [{ id: String(number) }], next_cursor: String(number) }));
	assert.equal(result.requests, 100);
	assert.equal(result.items.length, 100);
});

test('return all stops at 5,000 results', async () => {
	const result = await listChats((input, number) => ({ conversations: Array.from({ length: input.limit }, (_, index) => ({ id: `${number}-${index}` })), next_cursor: String(number) }));
	assert.equal(result.requests, 100);
	assert.equal(result.items.length, 5000);
});

test('short pages continue up to the requested result limit', async () => {
	const result = await listChats((input, number) => ({ conversations: Array.from({ length: Math.min(input.limit, 20) }, (_, index) => ({ id: `${number}-${index}` })), next_cursor: String(number) }), { returnAll: false, limit: 50 });
	assert.equal(result.requests, 3);
	assert.equal(result.items.length, 50);
	assert.ok(result.items.every(item => item.pairedItem.item === 0));
});

test('template filter accepts incoming text and excludes self, empty, and acknowledgement messages', () => {
	const node = workflow.nodes.find(node => node.name === 'Only real requests');
	const expression = node.parameters.conditions.conditions[0].leftValue;
	const filter = new Function('$json', '$', `return (${expression.slice(3, -2)});`);
	const accepts = (message, groupId = 'chosen@g.us') => filter(
		{ data: { message: { group: { id: 'chosen@g.us' }, ...message } } },
		() => ({ params: { filters: { groupId } } }),
	);
	assert.equal(accepts({ text: 'Private' }, ''), false);
	assert.equal(accepts({ text: 'Private' }, 'other@g.us'), false);
	assert.equal(accepts({ from_me: false, text: 'Please help with this order' }), true);
	assert.equal(accepts({ from_me: true, text: 'Please help with this order' }), false);
	assert.equal(accepts({ from_me: false, text: '' }), false);
	assert.equal(accepts({ from_me: false, text: '   ' }), false);
	assert.equal(accepts({ from_me: false, text: null }), false);
	assert.equal(accepts({ from_me: false, text: ' Received ' }), false);
});

test('template has no saved credentials, webhook ID, or real recipient addresses', () => {
	assert.ok(!workflow.active);
	assert.ok(!workflow.staticData);
	assert.ok(!workflow.pinData);
	for (const node of workflow.nodes) {
		assert.ok(!node.credentials);
		assert.ok(!node.webhookId);
	}
	const email = workflow.nodes.find(node => node.name === 'Email the team');
	assert.ok(email.parameters.sendTo.split(',').every(address => address.trim().endsWith('@example.com')));
});
