# Contributing

Thank you for wanting to help. Small fixes can go straight into a pull request. For anything larger, open an issue first, so nobody does the same work twice.

## Set up

```sh
npm ci --ignore-scripts
node node_modules/electron/install.js
npm start
```

`npm run dev` rebuilds while you work. Restart the app to see a change in the main process, or press <kbd>Ctrl</kbd> + <kbd>R</kbd> for the interface.

## Before you open a pull request

Run `npm run check`. It takes about half a minute and needs Claude Code on your computer, but no account. Pictures of every screen end up in `test/app/.runs/*/shots`, which is a quick way to see what a change did.

- Add a check for what you fix or build. `test/app/*.check.mjs` drives the real window, `test/unit` covers plain functions.
- Keep new packages to a minimum, and say why one is needed.
- Texts are short, in plain English, and say what happens. Buttons name the action.
- Colors come from the variables in `src/renderer/styles/base.css`. The checks measure contrast in both themes and all accents.
- Do not add anything that handles passwords, codes or tokens. Signing in belongs to Claude Code.

## Reporting a problem

Say which system and which version of Claude Code you use, what you did, and what happened instead of what you expected. A screenshot helps. Remove private parts of a conversation first.
