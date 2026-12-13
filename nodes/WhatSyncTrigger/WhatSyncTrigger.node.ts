import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { listFrom, verifyWebhookSignature, whatSyncApiRequest } from '../WhatSync/GenericFunctions';
import { credentialKey, sealSecret, signingSecret, type TriggerState } from './SigningSecret';

export class WhatSyncTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'WhatSync Trigger',
		name: 'whatSyncTrigger',
		icon: { light: 'file:../../icons/whatsync.svg', dark: 'file:../../icons/whatsync.dark.svg' },
		group: ['trigger'],
		// 1.1: Groups Only needs a Group ID or All Saved Groups. Version 1 workflows keep 0.1.2's behaviour (blank = every group).
		version: [1, 1.1],
		defaultVersion: 1.1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when a WhatsApp message arrives or a number connects or disconnects in WhatSync',
		defaults: { name: 'WhatSync Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'whatSyncApi', required: true }],
		webhooks: [{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' }],
		properties: [
			{
				displayName: 'n8n must be reachable from the internet over HTTPS for WhatSync to send events. Filters apply after events from saved chats reach n8n. For Groups Only, select a Group ID or explicitly enable All Saved Groups. To limit delivery, choose them in the WhatSync dashboard under What\'s saved.',
				name: 'notice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				options: [
					{ name: 'Message Received', value: 'message.received', description: 'Someone sent you a message' },
					{ name: 'Message Sent', value: 'message.sent', description: 'A message you sent was saved' },
					{ name: 'Message Status Changed', value: 'message.status', description: 'A Business API message was delivered, read or failed' },
					{ name: 'Number Connected', value: 'connection.connected', description: 'A WhatsApp number connected' },
					{ name: 'Number Needs Reconnecting', value: 'connection.disconnected', description: 'A WhatsApp number disconnected and needs attention' },
				],
				default: ['message.received'],
			},
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				description: 'Applies to message events only',
				options: [
					{
						displayName: 'Channel',
						name: 'channel',
						type: 'options',
						options: [
							{ name: 'Any', value: 'any' },
							{ name: 'Personal WhatsApp', value: 'qr' },
							{ name: 'WhatsApp Business API', value: 'business' },
						],
						default: 'any',
					},
					{
						displayName: 'Chat Type',
						name: 'chatType',
						type: 'options',
						options: [
							{ name: 'Any', value: 'any' },
							{ name: 'Direct Chats Only', value: 'direct' },
							{ name: 'Groups Only', value: 'group' },
						],
						default: 'any',
					},
					{
						displayName: 'Group ID',
						name: 'groupId',
						type: 'string',
						default: '',
						placeholder: '120363012345678901@g.us',
						description: 'Only messages from this group. A Group ID takes precedence over All Saved Groups.',
					},
					{
						displayName: 'All Saved Groups',
						name: 'allGroups',
						type: 'boolean',
						default: false,
						description: 'Whether to allow all saved groups when Groups Only is selected and no Group ID is set',
					},
				],
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node') as TriggerState;
				validateGroupChoice(this);
				const url = this.getNodeWebhookUrl('default');
				const endpoints = listFrom(await whatSyncApiRequest.call(this, 'GET', '/api/v1/webhooks'));
				const ours = endpoints.find((endpoint) => endpoint.id === data.webhookId && endpoint.url === url);
				if (ours) {
					// A replaced API key can no longer open the sealed secret; that is ours to fix, not an error.
					const secret = await signingSecret(this, data).catch(() => undefined);
					if (ours.status === 'active' && secret) return true;
					// Our own endpoint, but paused, disabled by WhatSync after failures, or unreadable: replace it.
					await removeEndpoint(this, String(ours.id));
					clearState(data);
					return false;
				}
				// An existing endpoint could belong to another workflow. Never remove it during a check.
				if (endpoints.some(endpoint => endpoint.url === url)) {
					throw new NodeOperationError(this.getNode(), 'A webhook already uses this URL. Check its ownership and credential in WhatSync before activating.');
				}
				return false;
			},
			async create(this: IHookFunctions): Promise<boolean> {
				validateGroupChoice(this);
				const url = this.getNodeWebhookUrl('default');
				if (!url) throw new NodeOperationError(this.getNode(), 'n8n did not provide a webhook URL');
				if (!url.startsWith('https://')) {
					throw new NodeOperationError(this.getNode(), 'WhatSync can only send events to an HTTPS address', {
						description: `This n8n's webhook URL is ${url}. Set WEBHOOK_URL in n8n to a public HTTPS address, for example with a tunnel, then try again.`,
					});
				}
				const apiKey = await credentialKey(this);
				const events = this.getNodeParameter('events') as string[];
				const response = await whatSyncApiRequest.call(this, 'POST', '/api/v1/webhooks', {
					url,
					event_types: events,
					description: `n8n: ${this.getWorkflow().name ?? 'workflow'}`.slice(0, 500),
				});
				if (!response.id || !response.secret) return false;
				const data = this.getWorkflowStaticData('node') as TriggerState;
				data.webhookId = String(response.id);
				data.sealedSecret = sealSecret(apiKey, data.webhookId, String(response.secret));
				delete data.webhookSecret;
				data.webhookUrl = url;
				data.recentEventIds = [];
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node') as TriggerState;
				if (data.webhookId) await removeEndpoint(this, data.webhookId);
				clearState(data);
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const data = this.getWorkflowStaticData('node') as TriggerState;
		const request = this.getRequestObject();
		const response = this.getResponseObject();
		if (!request.rawBody && typeof request.readRawBody === 'function') await request.readRawBody();
		const rawBody = request.rawBody ?? JSON.stringify(this.getBodyData());

		const secret = await signingSecret(this, data);
		if (!secret || !verifyWebhookSignature(secret, this.getHeaderData(), rawBody)) {
			response.status(401).json({ error: 'invalid_signature' });
			return { noWebhookResponse: true };
		}

		const event = this.getBodyData() as IDataObject;
		const events = this.getNodeParameter('events') as string[];
		const eventId = String(event.id ?? '');
		// WhatSync delivers at least once, so the same event can arrive twice.
		const recent = data.recentEventIds ?? [];
		if (!events.includes(String(event.type)) || (eventId && recent.includes(eventId))) return { webhookResponse: { received: true } };
		if (!matchesFilters(event, this.getNodeParameter('filters', {}) as IDataObject, this.getNode().typeVersion)) return { webhookResponse: { received: true } };
		if (eventId) data.recentEventIds = [...recent, eventId].slice(-200);

		return { workflowData: [this.helpers.returnJsonArray(event)] };
	}
}

async function removeEndpoint(context: IHookFunctions, id: string) {
	try {
		await whatSyncApiRequest.call(context, 'DELETE', `/api/v1/webhooks/${encodeURIComponent(id)}`);
	} catch (error) {
		// Already removed in the WhatSync dashboard: nothing left to clean up.
		if ((error as { httpCode?: string }).httpCode !== '404') {
			throw new NodeApiError(context.getNode(), error as JsonObject);
		}
	}
}

function clearState(data: TriggerState) {
	delete data.webhookId;
	delete data.webhookSecret;
	delete data.sealedSecret;
	delete data.webhookUrl;
	delete data.recentEventIds;
}

/** Version 1 (0.1.2 and earlier) treats Groups Only without a Group ID as every saved group, so it is never refused. */
function missingGroupChoice(filters: IDataObject, typeVersion: number): boolean {
	return typeVersion >= 1.1 && filters.chatType === 'group' &&
		!String(filters.groupId ?? '').trim() && filters.allGroups !== true;
}

function validateGroupChoice(context: IHookFunctions) {
	const filters = context.getNodeParameter('filters', {}) as IDataObject;
	if (missingGroupChoice(filters, context.getNode().typeVersion)) {
		throw new NodeOperationError(context.getNode(), 'Choose a Group ID or explicitly enable All Saved Groups in Filters before activating.');
	}
}

function matchesFilters(event: IDataObject, filters: IDataObject, typeVersion: number): boolean {
	const message = ((event.data as IDataObject | undefined)?.message ?? null) as IDataObject | null;
	if (!message) return event.type !== 'message.received' && event.type !== 'message.sent';
	if (missingGroupChoice(filters, typeVersion)) return false;
	if (filters.channel && filters.channel !== 'any' && message.channel !== filters.channel) return false;
	if (filters.chatType && filters.chatType !== 'any' && message.chat_type !== filters.chatType) return false;
	const group = message.group as IDataObject | null | undefined;
	const groupId = String(filters.groupId ?? '').trim();
	if (groupId && (message.chat_type !== 'group' || group?.id !== groupId)) return false;
	return true;
}
