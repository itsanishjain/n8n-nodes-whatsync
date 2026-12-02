import type { IDataObject } from 'n8n-workflow';

const identityFields = ['id', 'intent_id', 'message_id', 'conversation_id', 'jid'];
const usefulFields = [
	...identityFields,
	'outcome', 'ok', 'error', 'status', 'sent', 'needs_human', 'retry_later',
	'text', 'name', 'type', 'timestamp', 'channel', 'from_me', 'phone_number',
];

/** Formats an already-fetched item without changing the API request or its result. */
export function formatOutput(row: IDataObject, mode: string, fields: string[] = []): IDataObject {
	if (mode === 'raw') return row;
	const keys = mode === 'selected'
		? [...identityFields, ...fields]
		: [...usefulFields, ...Object.keys(row)];
	const present = [...new Set(keys)].filter((key) => Object.prototype.hasOwnProperty.call(row, key));
	const selected = mode === 'selected' ? present : present.slice(0, 10);
	return Object.fromEntries(selected.map((key) => [key, row[key]]));
}
