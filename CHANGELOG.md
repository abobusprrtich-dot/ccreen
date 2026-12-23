# Changelog

## 0.2.1

- Menus open and close without drawing the whole conversation again, which made long sessions stutter
- The choices of a submenu stay open while the pointer moves towards them
- Menus and dialogs appear with a short, smooth movement. It follows the "reduce motion" setting of your system

## 0.2.0

- New models show up on their own: Claude Code is kept up to date, as it is in a terminal. A switch in Settings turns that off
- The model menu shows the newest models first, older ones under "More models", and a number key for each
- Models that a plan does not include are hidden. With usage credits turned on they ask before they are used
- A picture of your own beside your name
- The first message asks for a folder if none is chosen. Before, it failed with "This folder no longer exists"
- An empty path could be saved as a trusted folder, which on macOS and Linux covered every folder. It is ignored and removed now

## 0.1.0

The first version.

- Conversations with streaming answers, tables, formulas, diagrams, highlighted code and folded steps
- Charts and small interactive drawings that Claude can put into an answer
- Requests with a rule you can edit, a list of all rules, questions with previews, plans, and forms from connectors
- Undo for the files of a turn, and continuing from an earlier message in a copy
- Several sessions at once, two side by side, a queue of messages, and sessions in a separate worktree
- Changes, browser, files, editor, terminal, side chat, background tasks and memory beside a session
- Search, projects, library, plugins, connectors, saved prompts and insights
- Packages for Windows, macOS and Linux
