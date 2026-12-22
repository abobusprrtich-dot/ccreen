# Talking to the CLI

The app starts `claude` like this, once for each session, and exchanges one JSON object per line:

```sh
claude -p --input-format stream-json --output-format stream-json --verbose \
  --include-partial-messages --permission-prompt-tool stdio --session-id <uuid>
```

A saved session continues with `--resume <id>`. A copy adds `--fork-session`, and a copy that ends at an earlier message adds `--resume-session-at <uuid>`.

## From the app

| Message | Purpose |
| :-- | :-- |
| `{"type":"user","uuid":…,"message":{"role":"user","content":…}}` | What you typed. The `uuid` is the point that Undo returns to |
| `{"type":"control_request","request_id":…,"request":{"subtype":…}}` | Everything else. The answer has the same `request_id` |

Requests in use: `initialize`, `interrupt`, `set_model`, `set_permission_mode`, `apply_flag_settings`, `get_context_usage`, `get_usage`, `mcp_status`, `mcp_reconnect`, `mcp_toggle`, `rewind_files`, `side_question`, `stop_task`, `reload_plugins`, `remote_control`.

## From the CLI

| Message | What the app does with it |
| :-- | :-- |
| `stream_event` | Shows the answer while it is written |
| `assistant`, `user` | The finished blocks, tool calls and their results |
| `system` | `init`, `session_state_changed`, `compact_boundary`, background tasks and more |
| `result` | The end of a turn |
| `control_request` with `can_use_tool` | A permission, a question (`AskUserQuestion`) or a plan (`ExitPlanMode`) that waits for you |
| `control_request` with `mcp_message` | Calls to the two drawing tools |

Two environment variables turn on what the app needs: `CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS=1` reports when a session is busy or idle, and `CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING=1` keeps the versions of files that Undo restores.

`test/mock-model.mjs` answers as the model does, which makes it easy to try all of this without an account.
