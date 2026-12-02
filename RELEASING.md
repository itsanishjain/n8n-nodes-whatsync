# Release 0.1.2 for n8n verification

This release is prepared locally. No npm publication or n8n submission has been made. Anish handles npm authentication, settings and publication.

## Local checks

Run from this repository:

```sh
bun run lint
bun run build
bun run test
git diff --check
```

The n8n scanner also supports a local directory. It checks the source and built package; it skips provenance and attested-source checks until after publication. The scanner uses a local package dry run to inspect the files and does not publish anything.

```sh
bunx @n8n/scan-community-package .
```

These are offline regression and static checks, not proof of delivery through WhatsApp or acceptance by n8n reviewers. No live sends, webhook creation or customer workflow changes are needed for them.

## Anish's npm setup

Open the existing package settings on [npm](https://www.npmjs.com/package/n8n-nodes-whatsync/access). Under **Trusted Publishers**, configure GitHub Actions with:

| Field | Value |
| --- | --- |
| Repository owner | `itsanishjain` |
| Repository name | `n8n-nodes-whatsync` |
| Workflow filename | `publish.yml` |
| Environment | Leave empty |

If a matching publisher already exists, inspect it rather than creating another. This authorizes the named GitHub workflow to publish this package. It does not itself publish a version. Keep npm account security settings and existing access unchanged.

## Publication, when Anish is ready

First review and commit the prepared changes. Keep `.DS_Store` files and the untracked `examples/n8n-cloud-group-received-and-email-team.json` export out of the commit. The package's explicit file list excludes that export.

Publish from the exact reviewed commit using the existing GitHub Actions workflow. The package version is `0.1.2`; the workflow triggers when a matching `0.1.2` tag is pushed. **Pushing that tag publishes to npm.** Anish controls that action. Do not reuse or move the old local `0.1.1` tag, which points at an older commit.

The workflow installs dependencies, runs lint/build/tests, and invokes the node CLI in GitHub Actions to publish with provenance. Confirm the `0.1.2` workflow succeeded and npm shows the new version and provenance before submission.

The one-time trusted publisher setting has not been inspected or changed by the agent. Successful OIDC authentication and public provenance can only be confirmed by the actual publish run.

## n8n verification

After publication, scan the exact version:

```sh
bunx @n8n/scan-community-package n8n-nodes-whatsync@0.1.2
```

This checks the public package, its provenance, and the source commit from its attestation. Do not treat a local scan as a substitute.

Once that passes, use the [Creator Portal Nodes page](https://creators.n8n.io/nodes):

- Package URL: `https://www.npmjs.com/package/n8n-nodes-whatsync`
- Author confirmation: Anish is the package author.
- Official representative confirmation: Anish owns WhatSync.

Submitting for review is a separate external action requiring Anish's confirmation. Creating the creator account and verifying its email did not submit this package.

References: [n8n submission requirements](https://docs.n8n.io/connect/create-nodes/deploy-your-node/submit-community-nodes.md), [verification guidelines](https://docs.n8n.io/connect/create-nodes/build-your-node/reference/verification-guidelines.md), [UX guidelines](https://docs.n8n.io/connect/create-nodes/build-your-node/reference/ux-guidelines.md).
