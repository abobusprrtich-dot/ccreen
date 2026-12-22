# Security

Please report a vulnerability in private: open the **Security** tab of this repository and choose **Report a vulnerability**. You get an answer as soon as possible. Do not open a public issue for it.

## What the app relies on

- The interface runs in Chromium's sandbox, without Node.js, under a content policy that allows only the app's own files. It reaches the computer through a fixed list of calls, and the main process checks that a call comes from the app's own page.
- Answers are cleaned before they are shown. Raw HTML in an answer is displayed as text.
- Drawings from an answer run in a sandboxed frame with its own origin and a policy that blocks every connection.
- The browser tool uses a separate profile, opens only `http` and `https` addresses, and gets no permissions and no downloads.
- Git runs with file system monitors, external diff programs and text converters turned off, so a repository cannot start programs when you look at its changes.
- Permission decisions are made by Claude Code. The app passes on what you choose and approves nothing by itself, except its own two drawing tools.

What Claude Code does with your permission can change files and run programs. Use it only in folders you trust.
