# VibeTribe CI – Marketplace listing

Texts for the Elgato Maker Console (organisation **h2k.dev**, price: free). The long description may have at most 4000 characters there. Media: `pnpm plugin:pack ci` writes the thumbnail, the gallery images and the app icon to `dist/dev.h2k.vibetribe-ci/marketplace/`.

## Name

VibeTribe CI

## Short description

Your GitLab™ pipelines on one deck: which one broke, for how long – one press opens the failed job.

## Long description

VibeTribe CI puts your GitLab pipelines on Stream Deck keys. A ready-made profile gives every pipeline its own key: the main branch of each project you add, plus your own branch, merge request and tag pipelines. A failed pipeline breathes red until you have seen it and stays red until a newer one is green. One press opens its first failed job.

- One key per pipeline, with project, branch, state and how long it has held
- A live key for your main screen: a circle of dots shows your most urgent pipelines; a press opens the VibeTribe CI profile
- Calm until something breaks: only unseen failures breathe, and at most two keys at a time
- A pipeline that was retried shows it, so you know a fix is already running
- Every state in color, shape and word
- Local: no hub, no telemetry; it only talks to the one GitLab address you set

**Part of the VibeTribe family.** GitLab pipelines now have a plugin of their own; your Claude Code and opencode sessions live in VibeTribe Code: https://github.com/h-mergel/vibetribe. If you want both, install VibeTribe Code first, then VibeTribe CI. Already using VibeTribe? Update it to VibeTribe Code 2.0 first: earlier versions still include GitLab and should not run alongside VibeTribe CI. Each runs on its own; they share only the GitLab setup and token described below.

**Already using GitLab pipelines in VibeTribe Code?** VibeTribe CI reuses that GitLab setup: your address, your projects and your stored token. Open a VibeTribe CI key in the Stream Deck app, check the address and the projects, and the keys fill by themselves. Nothing to enter twice. Without a stored token the keys say "Set token" and nothing is sent anywhere. If the address shows gitlab.com although you use your own server, the settings copy was missing: enter the address and save the token again.

**Setup:** after installing, drag the action "Pipelines" (category "VibeTribe") onto your main screen, click it in the Stream Deck app, enter your GitLab address, a personal access token (scope `read_api`) and the projects to watch.

**What VibeTribe CI reads and changes**

- Asks the one GitLab address you set, over HTTPS, with your own personal access token. Reads pipelines and jobs of the projects you add; it never changes anything in GitLab.
- The token is stored encrypted with Windows DPAPI in `%USERPROFILE%\.vibetribe`, on a Mac in your login keychain. It is never logged and never sent anywhere else. "Remove token" deletes it.
- Keeps your address and projects in a small settings file in the VibeTribe folder (never the token), so they survive when Stream Deck loses its settings.
- Does not read Claude Code files, hooks or prompts, and does not start a server.

**Requirements:** Windows 10 or later or macOS 13 or later, Stream Deck app 7.1 or later, a Stream Deck MK.2 (other models work, but are not designed for), a GitLab account with a personal access token.

VibeTribe is an independent open-source project (MIT) and is not affiliated with, endorsed or sponsored by GitLab Inc. or Anthropic. GITLAB is a trademark of GitLab Inc. in the United States and other countries and regions.

## Links

- Website: https://github.com/h-mergel/vibetribe
- Support: https://github.com/h-mergel/vibetribe/issues
- Additional link, "Buy me a coffee": https://ko-fi.com/h2kdev

## Category

Developer Tools

## Platform

Windows and macOS.
