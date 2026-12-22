# VibeTribe CI

What is red or waiting in your GitLab™ pipelines, on your Stream Deck: one key per pipeline, red until a newer one is green, one press opens the first failed job.

VibeTribe CI is a plugin of its own with its own profile and keys. It runs without [VibeTribe Code](../../README.md) and next to it.

## Install

1. If you use VibeTribe, update it to **VibeTribe Code 2.0** first. Earlier versions still include GitLab and should not run alongside VibeTribe CI.
2. Install **VibeTribe CI** from the Elgato Marketplace, or, until it is there, [from source](../../docs/development.md#install-from-source).
3. Drag the action **Pipelines** (category "VibeTribe") onto your main screen: this is the live key. Click it in the Stream Deck app, enter your GitLab address (with `https://`, otherwise the token is not saved), save a personal access token with the scope `read_api`, then add your projects.

There is no on/off switch: a saved token means GitLab runs, and without one the keys say `Set token` and nothing is sent.

## The keys

- **Live key** (action **Pipelines**): shows your six most urgent pipelines as dots (red failed, amber waiting for a manual step, blue running, calm green, grey canceled) and counts the rest as `+N`; a press opens the VibeTribe CI profile (15-key hardware), whose top-left key leads back to the previous profile.
- **Pipeline keys** (action **Pipeline**): a short press opens the pipeline (a failed one opens its first failed job) and counts it as seen; a long press (600 ms) only marks it as seen.

**What it shows.** For every project you add (up to 20): the main branch, plus your own pipelines in those projects (merge request pipelines as `!42`, tag pipelines under the tag name). A failed pipeline breathes red until you have seen it and then stays red until a newer pipeline of the same branch is green; while a fix is running it stays red and says so. A manual step is calm amber and does not breathe. At most two keys breathe at a time. Pipelines of other people and child pipelines are not shown.

## Coming from VibeTribe 1.x

VibeTribe CI reuses the GitLab setup you already have: your address, your projects and your stored token. Open a VibeTribe CI key in the Stream Deck app, check them, and the keys fill by themselves. If the address shows gitlab.com although you use your own server, the settings copy was missing: enter the address and save the token again.

**Placed keys.** Pipelines and Pipeline keys you placed earlier stop working with this update. Delete them in the Stream Deck app and place the VibeTribe CI keys, or use the VibeTribe CI profile.

**Using both?** The live key of VibeTribe CI opens the VibeTribe CI profile. To get back to the VibeTribe profile, use Stream Deck's own **Navigation → Switch Profile** action with the target "VibeTribe". The old profile "VibeTribe Pipelines" is no longer used; delete it in the Stream Deck app.

**Never installing VibeTribe CI?** VibeTribe Code no longer reads or writes the GitLab files, so what earlier versions saved stays where it was: the token (`%USERPROFILE%\.vibetribe\gitlab-token` on Windows, the login-keychain item `dev.h2k.vibetribe.gitlab` on a Mac) and `pipelines.json` and `gitlab-settings.json` in `%APPDATA%\vibetribe` (`~/Library/Application Support/vibetribe` on a Mac). Delete them if you want them gone.

## Requests, token and privacy

**What it requests.** Read-only polling over HTTPS to the one address you set, with your token as `Authorization: Bearer`, no redirects, every 30 s while something runs and every 3 min otherwise. The token needs the scope `read_api`. On Windows it is stored encrypted with DPAPI (`%USERPROFILE%\.vibetribe\gitlab-token`), on a Mac in your login keychain (service `dev.h2k.vibetribe.gitlab`, account = the address); it is never logged or shown again. Changing the address removes the saved token, because a token is bound to its address. On a Mac the address must be `https://host` or `https://host:port` (host of letters, digits, dots and hyphens), and a token at most 512 printable ASCII characters without spaces, `"`, `'` or `\`; anything else shows `Token not saved`. VibeTribe CI cannot start, retry or cancel pipelines.

**Limits.** A GitLab server with a company certificate is not supported yet: the Node.js runtime of Stream Deck does not use the system's certificate store, so the connection fails, no data arrives, the keys stay empty and the settings show `TLS error`. gitlab.com and servers with a public certificate work.

## How it is built

`plugin-ci` is the composition root: it wires the GitLab adapter and the pipeline rules (`pipelines`), the pipeline tiles (`render/pipelines`) and the shared key handling (`deck`). It has no hub and opens no port. The [package overview](../../README.md#architecture) shows how it sits next to VibeTribe Code.

## Troubleshooting

| You see | Cause | Do |
|---|---|---|
| `Set token` on the live key or the pipeline keys | No token is saved, GitLab rejected it, or the saved one was bound to another address; or it cannot be read right now (a locked keychain on a Mac, a very busy computer) | Save a token with the scope `read_api`. If the keys show `Set token` again right after saving, the token lacks `read_api` or has expired: create a new one. A token that cannot be read right now needs no action: VibeTribe CI tries again by itself, after 30 s and then at growing intervals up to 10 min |
| `Not found` on a pipeline key | GitLab does not know that project for your token (renamed, moved, or no access) | VibeTribe CI keeps asking by itself, usually every 3 min (every 10 min if GitLab already refused the project when Stream Deck started). Only if the project was moved: remove it in the settings and add it again with its current path. The other projects keep running |
| `As of 14:32` on a pipeline key | This project has not answered properly for more than 5 min (network, server error, no access, or GitLab asks for a slower pace); the other projects stay current | Usually temporary; VibeTribe CI keeps trying, with growing pauses up to 10 min if no project answers. The live key has an amber frame meanwhile, and the settings show the error next to the project |
| Red frame on the live key | GitLab rejected the token (also when it has expired), or the server's certificate is not trusted | Open the key settings: with `TLS error` see below, otherwise save a new token |
| Amber frame on the live key, a date in the settings | The token runs out in less than 7 days | Create a new token and save it |
| Keys stay empty and the settings show `TLS error` | The server's certificate (often a company certificate) is not trusted by Stream Deck's Node.js | Not solvable in the plugin yet |

The log is `ci.log` in `%APPDATA%\vibetribe\logs\`, on a Mac in `~/Library/Application Support/vibetribe/logs/`; it never contains the token, an address or a project. From source, `pnpm drift ci` checks the GitLab connection read-only.

<sub>GITLAB is a trademark of GitLab Inc. in the United States and other countries and regions. VibeTribe is not affiliated with, endorsed or sponsored by GitLab Inc.</sub>
