# Reply "Received" in a WhatsApp group and email your team

## Who it's for

Teams that take requests in a WhatsApp group, such as customer service, operations, and field teams, and want requests acknowledged and the team alerted automatically.

## What it does

When someone posts text in your chosen WhatsApp group, the workflow requests a "Received" reply in the same group and emails your team who asked and what they wrote.

Messages from the linked WhatsApp account, empty messages, and messages that say only "Received" are ignored. Other team members' messages still qualify. Every other text message is treated as a request; edit the filter if only some messages should qualify.

## How to set it up

1. Link your personal WhatsApp in [WhatSync](https://whatsync.app) and turn on group saving for the group under **Dashboard > What's saved**.
2. Create a WhatSync API key with **Read**, **Send**, **Manage groups**, and **Manage webhooks**, and add it as a **WhatSync API** credential.
3. Use **WhatSync > Group > Get Many** to find your group's ID. Enter it in **WhatSync Trigger > Filters > Group ID** before activating. This template blocks email and replies unless one specific Group ID matches. Filters run after n8n receives events. Only allow chats you want delivered to n8n under **What’s saved**.
4. Connect Gmail in **Email the team** and replace the example addresses with your team's addresses.
5. Activate the workflow. Test with a message from someone other than the linked WhatsApp account.

## Requirements

A WhatSync plan that includes API keys and webhooks, a linked personal WhatsApp account, and a Gmail account. Group messages use personal WhatsApp. WhatSync's personal WhatsApp API sending limits apply. On n8n Cloud, the WhatSync package must first be verified and available for installation.

## Workflow

Import [group-received-and-email-team.json](group-received-and-email-team.json), then configure your credentials, group, and email recipients. The template contains no account credentials or real group identifiers.
