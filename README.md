# n8n-nodes-whatsync

Send and read WhatsApp messages from [n8n](https://n8n.io/) with [WhatSync](https://whatsync.app), and start workflows when a WhatsApp message arrives.

WhatSync connects your personal WhatsApp (linked like WhatsApp Web) or a number on the official WhatsApp Business API. This package works with both.

- [Installation](#installation)
- [Credentials](#credentials)
- [Operations](#operations)
- [Trigger](#trigger)
- [Example: reply to new messages](#example-reply-to-new-messages)
- [Templates](#templates)
- [Limits](#limits)
- [Compatibility](#compatibility)
- [Resources](#resources)

## Installation

On self-hosted n8n, open **Settings > Community Nodes**, choose **Install**, and enter `n8n-nodes-whatsync`. n8n Cloud installation requires n8n to verify the package first. See the [community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) for details.

## Credentials

You need a WhatSync account on the **Max plan**. API keys and webhooks are part of Max.

1. Sign in at [whatsync.app](https://whatsync.app) and link your WhatsApp or connect a WhatsApp Business API number.
2. Open **Dashboard > Developers** and choose **Create key**.
3. Pick permissions. Read and Send are selected by default. Add **Manage groups** for group messages, **Manage templates** to list templates, and **Manage webhooks** for the WhatSync Trigger.
4. Copy the key (it starts with `wsk_live_`). It is shown once.
5. In n8n, create a **WhatSync API** credential and paste the key. Requests go only to `https://whatsync.app` and do not follow redirects.

The credential test calls `GET /api/v1/me` and shows an error if the key is wrong, revoked, or the account is not on Max.

## Operations

| Resource | Operation | What it does |
| --- | --- | --- |
| Message | Send Text | Send a text to a phone number or reply in an existing chat. Choose personal WhatsApp, the Business API, or Automatic. |
| Message | Send Template | Send an approved template from a WhatsApp Business API number, with variables. You confirm the recipient agreed to receive messages. |
| Message | Send to Group | Send a text to a group on your personal WhatsApp. |
| Message | Get Send Status | Check whether a sent message was accepted, delivered or read. |
| Message | Search | Search saved messages by text, file name or contact. |
| Chat | Get Many | List recent chats. |
| Chat | Get Messages | Read the messages in one chat. |
| Chat | Get Unanswered | List chats where the last message came from the other person. |
| Group | Get Many | List the groups your personal WhatsApp is in. |
| Template | Get Many | List message templates on your Business account. |
| Account | Get | Show your connected numbers and what the key may do. |
| Tool | Run | Run any [WhatSync tool](https://whatsync.app/docs/api/tools) by name with a JSON input. |

The node can also be used as a tool by n8n's AI Agent.

### Choosing output fields

Existing workflows keep returning the full response by default. In a regular workflow, turn on **Simplify** to return at most 10 useful top-level fields per item. This changes the output only; it makes no extra API requests.

When used by an AI Agent, choose **Output**:

- **Raw** returns every field and is the default.
- **Simplified** returns at most 10 useful top-level fields per item.
- **Selected Fields** returns the fields chosen in **Fields to Include**, plus any item identifiers (`id`, `intent_id`, `message_id`, `conversation_id`, or `jid`). Unavailable fields are omitted. Use an expression returning an array, such as `{{ ['text', 'custom_field'] }}`, for other top-level field names. Leave the field list empty to return only identifiers.

Use Raw if a later node needs fields outside the simplified response. Nested objects remain nested in every mode.

### Sending safely

Every send uses an **idempotency key**: WhatSync performs an action once per key, even if n8n repeats the request. By default the node uses one key per execution and item. When a send follows the WhatSync Trigger, set **Options > Idempotency Key** to the event ID (`{{ $json.id }}`) so a repeated event never sends twice.

A free-text message on the Business API only works within 24 hours of the person's last message to you. Outside that window, send a template.

For workflows that run with nobody watching, call the [safe send sub-workflow](examples/safe-send.json) instead of sending directly. It retries a timeout with the same key, waits out rate limits, checks delivery on the Business API, and reports `sent`, `delivered`, `not_sent`, `undelivered` or `unknown` so you can alert a person. See [Safe send](https://whatsync.app/docs/guides/safe-send).

## Trigger

The **WhatSync Trigger** starts a workflow on:

- **Message Received**: someone sent you a message
- **Message Sent**: a message you sent was saved
- **Message Status Changed**: a Business API message was delivered, read or failed
- **Number Connected** and **Number Needs Reconnecting**

Filters run in n8n after delivery. Choose which chats can reach n8n in WhatSync under **What's saved**. With **Groups Only**, set a **Group ID** or deliberately enable **All Saved Groups**. A specific ID takes precedence.

### Before upgrading or sharing

- Workflows made with 0.1.2 keep working as before: a Groups Only trigger without a Group ID still passes every saved group. Triggers added from 0.1.3 on need a Group ID or **All Saved Groups**.
- New triggers encrypt the webhook signing secret using the selected API key. Earlier plaintext state is encrypted on the next trigger check or use and the change takes effect when n8n saves the state. Previous backups are unchanged. Treat workflow backups as confidential and share only clean templates.
- After replacing the API key in the credential, switch the workflow off and on again (or restart n8n). The trigger then replaces its own webhook in WhatSync with a fresh one.
- Keep alert URLs private. Configured workflows and execution history may include those URLs, recipients and message text. Limit access to execution data and disable saving unnecessary runs.

How it works:

- When you activate the workflow (or listen for a test event), the trigger registers a webhook in WhatSync. When you deactivate it, the webhook is removed.
- Every event is signed. The trigger checks the signature with the secret WhatSync gave it and rejects anything else.
- WhatSync delivers each event at least once and retries failures. The trigger skips an event ID it has already seen recently.
- Only chats that WhatSync saves produce message events. Choose them in the WhatSync dashboard under **What's saved**.
- WhatSync can only send events to a public **HTTPS** address. n8n Cloud works as is. For self-hosted n8n, set `WEBHOOK_URL` to your public HTTPS address (a tunnel works for testing).

Event payloads are documented at [whatsync.app/docs/webhooks](https://whatsync.app/docs/webhooks). A received message looks like this (shortened):

```json
{
  "id": "evt_01J9XK2Q8V7Y3M4N5P6R7S8T9U",
  "type": "message.received",
  "created_at": "2026-10-08T09:41:12.512Z",
  "data": {
    "message": {
      "conversation_id": "15550000001",
      "channel": "business",
      "chat_type": "direct",
      "from": { "phone": "15550000001", "name": "Ravi" },
      "type": "text",
      "text": "Hi, is the order ready?"
    }
  }
}
```

## Example: reply to new messages

1. Add **WhatSync Trigger** with event **Message Received** and filter **Chat Type: Direct Chats Only**.
2. Add **WhatSync**, resource **Message**, operation **Send Text**:
   - Send To: **Existing Chat**
   - Conversation ID: `{{ $json.data.message.conversation_id }}`
   - Text: `Thanks, we got your message and will reply soon.`
   - Options > Idempotency Key: `{{ $json.id }}`
3. Activate the workflow and send a WhatsApp message to your number from another phone.

Your reply creates a Message Sent event, not Message Received, so it does not start the workflow again.

The same workflow is in [examples/reply-to-new-messages.json](examples/reply-to-new-messages.json). Import it in n8n with **Import from File**, then pick your WhatSync credential in both nodes.

## Templates

[Reply "Received" in a WhatsApp group and email your team](examples/group-received-and-email-team.json). Import the workflow, choose one group, and connect your WhatSync and Gmail credentials.

The filter ignores messages from the linked WhatsApp account, empty messages, and messages that say only "Received". Messages from other team members still qualify. It acknowledges every other text message; add your own conditions if only some messages are requests.

WhatSync does not send the same text to the same group twice within an hour, so a bare "Received" posts once an hour. The group message alert below quotes each message in its reply, so every one is acknowledged.

Additional templates to test in your own environment. Import **safe send** first and publish it, then pick it in the workflow that sends:

| Workflow | What it does |
| --- | --- |
| [Safe send](examples/safe-send.json) | Sub-workflow: sends one message exactly once and reports what happened. [Guide](https://whatsync.app/docs/guides/safe-send) |
| [Answer bookings with AI](examples/ai-booking-replies.json) | A customer asks for a table or a slot. AI reads the message, n8n checks your booking system, books and replies. [Guide](https://whatsync.app/docs/guides/ai-booking-replies) |
| [Group message alert](examples/group-message-alert.json) | Posts each group message to Slack or email and answers "Received" with a quote. [Guide](https://whatsync.app/docs/guides/group-message-alert) |

These start from the **WhatSync Trigger** and use HTTP Request nodes for the rest, so they also need a **Header Auth** credential named `WhatSync API key` (Name `Authorization`, Value `Bearer wsk_live_...`). Versions that use only built-in nodes, and more workflows (reminders, daily digest, human approval, Google Sheets log, disconnect alert), are at [whatsync.app/docs/guides](https://whatsync.app/docs/guides).

## Limits

- **Personal WhatsApp**: up to 200 messages a day per number through the API on Max (300 on Business), and 5 a minute. The same text to the same person or group is sent once an hour. This protects the number from a WhatsApp ban. Messages, files, reactions, polls and group messages all count. The count resets at 00:00 UTC.
- **WhatsApp Business API**: no WhatSync daily limit. Meta's own messaging limits and template rules apply.
- 600 read requests and 120 write requests a minute per key.

See [errors and limits](https://whatsync.app/docs/api/errors-and-limits) and [Running WhatsApp unattended](https://whatsync.app/docs/guides/running-unattended).

## Compatibility

Built with the n8n node CLI for n8n 1.x and later. No runtime dependencies.

List operations return at most 5,000 items and make at most 100 API page requests per input. They also stop on an empty page or repeated cursor.

## Resources

- [WhatSync API quickstart](https://whatsync.app/docs/api/quickstart)
- [Tool reference](https://whatsync.app/docs/api/tools)
- [Webhooks](https://whatsync.app/docs/webhooks)
- [n8n community nodes](https://docs.n8n.io/integrations/#community-nodes)
- Support: hello@whatsync.app

## License

[MIT](LICENSE.md)
