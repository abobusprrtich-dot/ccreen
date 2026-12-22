# How it fits together

```mermaid
flowchart LR
  subgraph Window
    UI[Interface<br>src/renderer]
  end
  subgraph Main[Main process, src/main]
    IPC[index.ts] --> Engine[engine.ts]
    IPC --> Git[git.ts, files.ts]
    IPC --> Term[terminal.ts]
    IPC --> Worker[worker.ts<br>sessions.ts]
  end
  UI <-- "fixed list of calls and events" --> IPC
  Engine <-- "lines of JSON" --> CLI[Claude Code CLI]
  Worker -- reads --> Files[(~/.claude/projects)]
```

| Folder | What is in it |
| :-- | :-- |
| `src/shared` | Types and small functions that both sides use. `types.ts` lists every call and event |
| `src/main` | One `Engine` for each running session, the terminal, Git, files, settings and the window |
| `src/preload` | The only connection between the page and the main process |
| `src/renderer` | The interface, written with React |
| `test` | Unit tests, a stand-in for the model, and checks that drive the real app |
| `site` | The page at abobusprrtich-dot.github.io/ccreen. `npm run site` puts it together |

## One path for live and saved messages

`src/renderer/conversation.ts` turns messages into a list of items: a prompt, an answer, a run of steps, a chart, a card with changes. A running session and a transcript from disk go through the same code, so a session looks the same after you open it again. Items are replaced, never changed in place. That lets React redraw only what is new, even while an answer is being written.

## State

`src/renderer/app.ts` holds the state of the window and everything that can happen to it. It is a plain object. A function changes it and calls `changed()`, and all changes within one frame are drawn together.

## Large transcripts

A transcript can be hundreds of megabytes. The list needs only the first and last 64 KB of each file. Opening one reads from the end until there is enough to show, in a worker, and older messages follow when you scroll up. Pictures travel as bytes instead of text.

## Drawings

`src/main/visuals.ts` offers two tools to Claude over the connection that already exists: `show_chart` for data and `show_visual` for free HTML. Charts are drawn by `components/Chart.tsx`. Free HTML goes to the address `ccreen://visual`, which has its own origin and a policy without any network.
