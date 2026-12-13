import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'crypto';
import type { IHookFunctions, IWebhookFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

export type TriggerState = {
	webhookId?: string;
	webhookUrl?: string;
	recentEventIds?: string[];
	sealedSecret?: string;
	/** Only present on workflows saved by 0.1.2 and earlier. */
	webhookSecret?: string;
};

type Context = IHookFunctions | IWebhookFunctions;

// n8n includes static data in workflow backups. Keep the key material in its
// credential store and bind each encrypted value to its registered endpoint.
export async function credentialKey(context: Context): Promise<string> {
	const { apiKey } = await context.getCredentials('whatSyncApi');
	if (typeof apiKey !== 'string' || !apiKey.trim()) {
		throw new NodeOperationError(context.getNode(), 'Select a WhatSync API credential');
	}
	return apiKey;
}

function key(apiKey: string, id: string) {
	return Buffer.from(hkdfSync('sha256', apiKey, id, 'whatsync/n8n/webhook/v1', 32));
}

export function sealSecret(apiKey: string, id: string, secret: string): string {
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', key(apiKey, id), iv);
	const body = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
	return 'v1.' + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

export async function signingSecret(context: Context, data: TriggerState): Promise<string | undefined> {
	if (!data.webhookId) return undefined;
	const apiKey = await credentialKey(context);
	if (data.sealedSecret === undefined) {
		if (!data.webhookSecret) return undefined;
		const secret = data.webhookSecret;
		data.sealedSecret = sealSecret(apiKey, data.webhookId, secret);
		delete data.webhookSecret;
		return secret;
	}
	try {
		const bytes = Buffer.from(data.sealedSecret.slice(3), 'base64');
		if (!data.sealedSecret.startsWith('v1.') || bytes.length <= 28) throw new Error('Invalid format');
		const decipher = createDecipheriv('aes-256-gcm', key(apiKey, data.webhookId), bytes.subarray(0, 12));
		decipher.setAuthTag(bytes.subarray(12, 28));
		return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
	} catch {
		throw new NodeOperationError(context.getNode(), 'Cannot open the webhook signing secret. Restore the original WhatSync credential or deactivate and reactivate the trigger.');
	}
}
