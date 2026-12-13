import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class WhatSyncApi implements ICredentialType {
	name = 'whatSyncApi';

	displayName = 'WhatSync API';

	icon: Icon = { light: 'file:../icons/whatsync.svg', dark: 'file:../icons/whatsync.dark.svg' };

	documentationUrl = 'https://whatsync.app/docs/api/authentication';

	restrictToSupportedNodes = true as const;

	supportedNodes = ['n8n-nodes-whatsync.whatSync', 'n8n-nodes-whatsync.whatSyncTool', 'n8n-nodes-whatsync.whatSyncTrigger'];

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			placeholder: 'wsk_live_...',
			description:
				'Create a key in the WhatSync dashboard under Developers. API keys are part of the Max plan.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://whatsync.app',
			disableFollowRedirect: true,
			url: '/api/v1/me',
			method: 'GET',
		},
	};
}
