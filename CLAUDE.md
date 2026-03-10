# ChatGPT Power Tools — Compounding Memory

## What This Project Is

A Chrome extension that adds scroll-to-bottom, message queue, and conversation navigator features to ChatGPT (chatgpt.com).

## Tech Stack

- Chrome Extension (Manifest V3)
- Vanilla JavaScript (content scripts)
- CSS (injected styles)
- Chrome Storage API (user settings)

## Build and Run

1. Open `chrome://extensions/` in Chrome
2. Enable "Developer mode" (top right)
3. Click "Load unpacked" and select this project directory
4. Navigate to `https://chatgpt.com/` to see the extension in action

No build step required — plain JS/CSS content scripts.

## How to Use This File

This file is **compounding memory**. Every mistake we make, every hard-won lesson, every pattern that works gets recorded here. Future sessions read this file automatically, so we never repeat the same error twice.

Rules:
- When something breaks and we figure out why, add a rule.
- When a pattern works reliably, document it.
- When a selector changes or ChatGPT updates its DOM, update the relevant section.
- Never delete a rule unless it is proven obsolete — annotate it as deprecated instead.

## Chrome Extension Rules

- **Always use Manifest V3.** Manifest V2 is deprecated and will not be accepted by the Chrome Web Store.
- **Use `MutationObserver` for dynamic pages.** ChatGPT is a single-page app — DOM elements appear asynchronously. Never assume an element exists on `document_idle`; observe and wait.
- **Never inject UI until the target element is confirmed present.** If `findInputBar()` or `findScrollableContainer()` returns null, retry on a timer or observer callback. Do not inject orphaned UI.
- **Icons at 16/48/128px.** These are the three required sizes for Manifest V3 extensions.
- **Minimum permissions only.** Only request permissions that are actively used. Currently: `storage` (for user settings). Do not add `tabs`, `activeTab`, `host_permissions`, etc. unless a feature strictly requires them.
- **Trusted Types compliance.** ChatGPT may enforce Trusted Types. Never use `innerHTML` on the ChatGPT page — build all DOM with `document.createElement()` and `textContent`.
- **Content scripts share execution context.** Files listed in the manifest `js` array run in order and share the same global scope. Use `window.ChatGPTExt` as the shared namespace.

## ChatGPT DOM Selectors (as of March 2026)

- **Input bar:** `#prompt-textarea` (a `div[contenteditable="true"]` with ProseMirror)
- **Send button:** `[data-testid="send-button"]` or `button[aria-label="Send prompt"]`
- **Stop button:** `[data-testid="stop-button"]` or `button[aria-label="Stop generating"]`
- **User messages:** `[data-message-author-role="user"]`
- **Assistant messages:** `[data-message-author-role="assistant"]`
- **Conversation turns:** `article[data-testid^="conversation-turn"]`
- **Scrollable container:** `div` descendant of `main` with scrollbar-gutter style
- **Sidebar nav:** `nav` element, 260px wide

## Verification Loop

After **every code change**, complete this loop before marking the task done:

1. **Reload the extension** — go to `chrome://extensions`, click the reload button on "ChatGPT Power Tools".
2. **Reload the ChatGPT tab** — hard refresh (`Cmd+Shift+R`) the `chatgpt.com` tab.
3. **Check the console** — use Chrome DevTools MCP to read console output. Look for errors, warnings, and `[ChatGPT ...]` log messages.
4. **Confirm behavior in browser** — visually verify the feature works as expected. Take a screenshot if useful.
5. **Report observations** — summarize what you saw: what worked, what didn't, any console errors.
6. **Never mark a task done without completing this loop.** If the loop reveals a problem, fix it and re-run the loop.

## Mistakes We've Already Made

<!-- Add entries here as they happen -->
<!-- Format: [Date] What went wrong and what to do instead -->
