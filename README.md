<div align="center">
<img src="build/icon.png" width="112" alt="" />

# CCreen Code

An open-source desktop experience for the Claude Code CLI on Windows, macOS and Linux.<br>
Built by an enthusiast, not affiliated with Anthropic.

[Download](https://github.com/abobusprrtich-dot/ccreen/releases/latest) &nbsp; [Website](https://abobusprrtich-dot.github.io/ccreen/) &nbsp; [Report a problem](https://github.com/abobusprrtich-dot/ccreen/issues/new/choose)

[![Latest release](https://img.shields.io/github/v/release/abobusprrtich-dot/ccreen?color=2f7fe6)](https://github.com/abobusprrtich-dot/ccreen/releases/latest)
[![Checks](https://github.com/abobusprrtich-dot/ccreen/actions/workflows/check.yml/badge.svg)](https://github.com/abobusprrtich-dot/ccreen/actions/workflows/check.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-2f7fe6)](LICENSE)

</div>

![A Claude Code session in the CCreen Code desktop app](docs/images/session.png)

CCreen Code is a free desktop app, a GUI for Claude Code. It opens a window for the Claude Code that is already on your computer. Same sessions, same settings, same commands. You see diffs instead of escape codes, answer questions with a click, and keep several sessions going at once.

## What you get

**Conversations that are easy to read.** Tables, formulas, diagrams and highlighted code. The steps between answers fold into one line, and every turn ends with a card of the files that changed. One click puts them back.

**Charts and small interactive pieces.** The app lends Claude two tools, so an answer can contain a real chart with tooltips and a table view, or a small drawing you can click. Drawings run in a closed-off frame without network access.

![Charts inside a Claude Code answer](docs/images/charts.png)

**Requests you control.** Allow a command once, or write the rule that should apply from now on and choose where it is kept: this session, this folder, everyone in the repository, or all your folders. Settings lists the rules, and Claude Code follows them in your terminal too.

**Questions you answer with a key.** Several questions, multiple choices, previews side by side, and always room for your own words.

![A question from Claude Code with previews of each choice](docs/images/question.png)

**The tools around the work.** Uncommitted changes with a commit button, a file tree and editor, a real terminal, a browser for your local server, background tasks, and a side chat that answers without interrupting.

**And more**

- Two sessions side by side, or a session on its own branch in a separate worktree
- Edit an earlier message and continue from there. The original session stays as it was
- Search every session by title and by what was said
- Saved prompts, permission modes, plans, plugins, connectors, memory and Remote Control
- Insights: what you did and when, read from your sessions and kept on your computer
- Light and dark themes, six accent colors, and a keyboard shortcut for almost everything

![Insights: messages and tokens over the last 30 days](docs/images/insights.png)

## Install

You need [Claude Code](https://code.claude.com/docs/en/setup) and an account that can use it. If either is missing, the app tells you what to run.

Download the file for your system from the [latest release](https://github.com/abobusprrtich-dot/ccreen/releases/latest).

| System | File | First start |
| :-- | :-- | :-- |
| Windows 10 and 11 | `win-x64-setup.exe`, or `win-x64-portable.exe` to run without installing | The app is not signed, so Windows may warn you. Choose **More info**, then **Run anyway** |
| macOS | `mac-arm64.dmg` for Apple silicon, `mac-x64.dmg` for Intel | The app is not notarized. Open it once, then allow it under **System Settings › Privacy & Security** |
| Linux | `linux-x86_64.AppImage` or `linux-amd64.deb`, also for arm64 | Make the AppImage executable: `chmod +x CCreen-Code-*.AppImage` |

Every release has a `SHA256SUMS.txt` to check a download against.

## Signing in

CCreen Code has no login of its own. Claude Code does that: run `claude auth login` in a terminal, or set `ANTHROPIC_API_KEY`. The app never sees a password, a code or a key. It only asks the CLI whether somebody is signed in.

## Privacy and safety

- The app collects nothing. It talks to the CLI on your computer and to nobody else.
- Claude Code updates itself in a terminal, but not while an app runs it. So CCreen Code starts the CLI's own updater in the background, at most twice a day. You can turn that off under **Settings › General**.
- A model that your plan does not include is hidden, or asks you before it uses usage credits.
- Sessions stay where Claude Code keeps them. The app adds only its own settings file and a cache of totals.
- Pictures from the web in an answer are not loaded, because that would tell their server that you read it.
- A folder is used only after you trust it. Skipping permissions is a choice for one session and is never remembered.
- The interface runs in a sandbox with a strict content policy. [SECURITY.md](SECURITY.md) says how to report a problem.

## Build it yourself

```sh
git clone https://github.com/abobusprrtich-dot/ccreen.git
cd ccreen
npm ci --ignore-scripts
node node_modules/electron/install.js
npm start
```

`npm run check` runs the type check, the unit tests and the app checks. The app checks open the real window and drive the real Claude Code CLI against a small model that runs locally, so they cost nothing and need no account. `npm run dist` makes the packages for your system.

[docs/architecture.md](docs/architecture.md) explains how the parts fit together, and [docs/cli-protocol.md](docs/cli-protocol.md) describes how the app talks to the CLI. Ideas and fixes are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Questions

**Is there a GUI for Claude Code on Linux?** This is one. It comes as an AppImage and a `.deb` package, for x64 and arm64.

**Do I need the terminal at all?** Only to install Claude Code and to sign in. The app shows both commands, and it has a terminal inside.

**Does it work with my Claude plan or an API key?** It uses whatever the `claude` command on your computer uses. Billing and limits are the ones of Claude Code.

**Can I switch between the app and the terminal?** Yes. Sessions are stored by Claude Code itself, so one that you start here continues in the terminal with `claude --resume`, and the other way round.

**How is this different from Anthropic's own desktop app?** Anthropic's app is the official product. This one is open source, runs the CLI that you installed, and can be changed by anyone.

## Good to know

- 0.1.0 is the first version. Its checks run against a stand-in for the model, not against every kind of account. If something behaves differently for you, please [open an issue](https://github.com/abobusprrtich-dot/ccreen/issues/new/choose).
- The app works with the `stream-json` interface of the CLI. Parts of it are not documented and can change with an update. The checks run against version 2.1.356.
- Some commands need a full terminal, for example `/design-login`. Open the session menu and choose **Continue in a terminal**.
- Dictation is left to your operating system: <kbd>Win</kbd> + <kbd>H</kbd> on Windows, or the dictation key on a Mac.

## Built with

| Tool | What it does here |
| :-- | :-- |
| [Claude Code](https://code.claude.com/docs/en/overview) | Helped to write the code, and is the CLI that the app runs |
| [Electron](https://www.electronjs.org), [React](https://react.dev), [TypeScript](https://www.typescriptlang.org) | The window and everything in it |
| [xterm.js](https://xtermjs.org), [node-pty](https://github.com/microsoft/node-pty) | The terminal |
| [Marked](https://marked.js.org), [highlight.js](https://highlightjs.org), [KaTeX](https://katex.org), [Mermaid](https://mermaid.js.org) | Text, code, formulas and diagrams in answers |
| [DOMPurify](https://github.com/cure53/DOMPurify) | Keeps answers from running anything |
| [Lucide](https://lucide.dev) | Icons |
| [esbuild](https://esbuild.github.io), [electron-builder](https://www.electron.build), [Playwright](https://playwright.dev) | Building, packaging and testing |

## License

[MIT](LICENSE). Claude and Claude Code are trademarks of Anthropic, PBC. This project uses the names only to say what it works with. Claude Code itself is not part of this repository or of its packages, and has its own terms.
