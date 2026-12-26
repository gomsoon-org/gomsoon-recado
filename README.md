# Recado for Gomsoon

Open GitHub issues assigned to you, follow dependencies and launch a Gomsoon chat from an issue. Recado uses the screens and issue logic from [Paseo Recado](https://github.com/cw991210/paseo-recado/tree/4bcb9ef38ee5199e3e25354d53cf31eacb76670b).

## Install

On the Mac running Gomsoon 0.1.4 or later, install Node.js 22.13 or later with npm, Git and the GitHub CLI. Sign in to GitHub.com with `gh auth login`. In **Settings → Plugins → Add plugin**, enter `gomsoon-org/gomsoon-recado`. The build runs npm ci and bundles the app. Allow the screen on each device where you want to use it.

Open **Recado** in the sidebar. Select an issue to read its description and comments. If the repository has no workspace, choose **Add to Gomsoon** and select a matching checkout or a destination for a new clone. Recado matches the GitHub origin. Choose **Start agent** to pick a model, effort, permission mode and optional skills. A new chat runs in the selected workspace.

## What carries over

The list refreshes every minute. GitHub search returns up to 1,000 results and Recado reads up to 20 blockers per issue. Done includes issues closed in the last seven days. The waiting label defaults to `waiting-on-user` and can be changed in the plugin settings.

Gomsoon stores its own preferences and issue-to-chat links. Existing Paseo chats and preferences are not imported. Only chats started here are linked. Skill suggestions come from local shared and provider skill folders and may differ from the provider's actual commands. Check the chosen mode before starting. The app uses React Native Web and Gomsoon Markdown. Very large responses can exceed the paired device relay limit.

## Development

Run `npm ci`, `npm run typecheck`, `npm test` and `npm run build`. Install this folder using Gomsoon. After edits, rebuild and run `gomsoon plugin reload recado`. The generated app.js is ignored by Git.

Recado is MIT licensed. The type declarations in sdk/ come from [Gomsoon](https://github.com/gomsoon-org/gomsoon/tree/11eaf73/packages/plugin-sdk/src) under the Apache License 2.0.
