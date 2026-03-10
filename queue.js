(function () {
  "use strict";

  // =========================================================================
  // Settings — defaults, overridden by chrome.storage
  // =========================================================================
  let settings = {
    queueShortcut: "Enter", // key used to send / queue
    queueModifier: "", // modifier for explicit "add to queue" (e.g. "ctrl")
  };

  function loadSettings() {
    if (chrome && chrome.storage && chrome.storage.sync) {
      chrome.storage.sync.get(
        { queueShortcut: "Enter", queueModifier: "" },
        (s) => {
          settings.queueShortcut = s.queueShortcut || "Enter";
          settings.queueModifier = s.queueModifier || "";
        }
      );
      chrome.storage.onChanged.addListener((changes) => {
        if (changes.queueShortcut)
          settings.queueShortcut = changes.queueShortcut.newValue;
        if (changes.queueModifier)
          settings.queueModifier = changes.queueModifier.newValue;
      });
    }
  }

  // =========================================================================
  // Queue state
  // =========================================================================
  let queue = [];
  let isProcessing = false;
  let isSendingFromQueue = false;
  let isCollapsed = false;
  let interceptSetup = false;

  function addToQueue(text) {
    queue.push({
      id: Date.now() + "-" + Math.random().toString(36).substr(2, 5),
      text: text,
      addedAt: Date.now(),
    });
    renderQueueUI();

    // If ChatGPT is idle and not already processing, start processing the queue
    if (!isChatGPTBusy() && !isProcessing && queue.length === 1) {
      console.log("[ChatGPT Queue] Item added while idle — starting queue processing");
      onChatGPTBecameIdle();
    }
  }

  function removeFromQueue(id) {
    queue = queue.filter((item) => item.id !== id);
    renderQueueUI();
    if (queue.length === 0) isProcessing = false;
  }

  function clearQueue() {
    queue = [];
    isProcessing = false;
    renderQueueUI();
  }

  function reorderQueue(fromIndex, toIndex) {
    const item = queue.splice(fromIndex, 1)[0];
    queue.splice(toIndex, 0, item);
    renderQueueUI();
  }

  function getNextMessage() {
    if (queue.length === 0) return null;
    return queue.shift();
  }

  // =========================================================================
  // Busy detection — is ChatGPT currently generating?
  // =========================================================================
  function isChatGPTBusy() {
    // Check for the "Stop" button
    if (document.querySelector('[data-testid="stop-button"]')) return true;
    if (document.querySelector('button[aria-label="Stop generating"]')) return true;
    if (document.querySelector('button[aria-label="Stop"]')) return true;

    // Check for streaming indicator
    if (document.querySelector('[data-is-streaming="true"]')) return true;

    // Check for a response being generated (thinking indicator)
    const thinkingIndicator = document.querySelector('.result-thinking');
    if (thinkingIndicator) return true;

    // Check for assistant messages that are still streaming — they may have
    // the streaming attribute or contain a blinking cursor
    const assistantMsgs = document.querySelectorAll('[data-message-author-role="assistant"]');
    if (assistantMsgs.length > 0) {
      const last = assistantMsgs[assistantMsgs.length - 1];
      // If the last assistant message has a streaming cursor or animation
      const cursor = last.querySelector('.cursor, .blinking-cursor, [class*="cursor"]');
      if (cursor) return true;
    }

    return false;
  }

  // Watch for busy -> idle transitions
  function setupBusyWatcher() {
    let wasBusy = false;
    const observer = new MutationObserver(() => {
      const busy = isChatGPTBusy();
      if (busy !== wasBusy) {
        wasBusy = busy;
        if (!busy) onChatGPTBecameIdle();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  // =========================================================================
  // Auto-processing — send next queued message when ChatGPT finishes
  // =========================================================================
  function onChatGPTBecameIdle() {
    console.log("[ChatGPT Queue] ChatGPT became idle. Queue length:", queue.length);
    if (queue.length === 0) {
      isProcessing = false;
      return;
    }
    isProcessing = true;

    // Delay to let ChatGPT stabilize after finishing
    setTimeout(async () => {
      if (isChatGPTBusy()) {
        console.log("[ChatGPT Queue] Still busy after delay, skipping");
        return;
      }

      const nextItem = getNextMessage();
      if (!nextItem) {
        isProcessing = false;
        return;
      }
      console.log("[ChatGPT Queue] Auto-sending next:", nextItem.text.substring(0, 50));
      renderQueueUI();

      const success = await sendMessage(nextItem.text);
      if (!success) {
        console.log("[ChatGPT Queue] Auto-send failed, re-queuing");
        queue.unshift(nextItem);
        isProcessing = false;
        renderQueueUI();
      } else {
        console.log("[ChatGPT Queue] Auto-send succeeded");
      }
    }, 1500);
  }

  // =========================================================================
  // Programmatic message sending
  // =========================================================================
  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function getEditor() {
    // ChatGPT uses a ProseMirror contenteditable div
    return (
      document.querySelector("#prompt-textarea") ||
      document.querySelector(".ProseMirror") ||
      document.querySelector("[contenteditable='true']")
    );
  }

  function getSendButton() {
    return (
      document.querySelector('[data-testid="send-button"]') ||
      document.querySelector('button[aria-label="Send prompt"]') ||
      document.querySelector('form button[type="submit"]')
    );
  }

  async function sendMessage(text) {
    const editor = getEditor();
    if (!editor) return false;

    console.log("[ChatGPT Queue] sendMessage: attempting to type:", text.substring(0, 50));

    // Focus the editor
    editor.focus();
    await delay(50);

    // Select all existing content and delete it
    document.execCommand("selectAll", false, null);
    document.execCommand("delete", false, null);
    await delay(50);

    // Insert text using execCommand which triggers proper input events
    // and ProseMirror change detection (simulates real typing)
    document.execCommand("insertText", false, text);

    // Also dispatch input event as a fallback
    editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));

    await delay(300);

    // Wait for send button to appear and be enabled (up to 3 seconds)
    let sendBtn = null;
    for (let i = 0; i < 15; i++) {
      sendBtn = getSendButton();
      if (sendBtn && !sendBtn.disabled) break;
      await delay(200);
    }

    if (!sendBtn || sendBtn.disabled) {
      console.log("[ChatGPT Queue] sendMessage: send button not available after waiting");
      return false;
    }

    console.log("[ChatGPT Queue] sendMessage: clicking send button");
    isSendingFromQueue = true;
    sendBtn.click();
    isSendingFromQueue = false;
    return true;
  }

  // =========================================================================
  // Send interception
  // =========================================================================
  function shouldInterceptSend() {
    if (isSendingFromQueue) return false;
    return isChatGPTBusy() || queue.length > 0;
  }

  function getEditorText() {
    const editor = getEditor();
    if (!editor) return "";
    return editor.innerText.trim();
  }

  function clearEditor() {
    const editor = getEditor();
    if (!editor) return;
    editor.focus();
    document.execCommand("selectAll", false, null);
    document.execCommand("delete", false, null);
    editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContent" }));
  }

  function interceptAndQueue() {
    const text = getEditorText();
    if (!text) return;

    console.log("[ChatGPT Queue] Intercepted send, queuing:", text.substring(0, 50));
    addToQueue(text);
    clearEditor();
  }

  function explicitAddToQueue() {
    const text = getEditorText();
    if (!text) return;

    console.log("[ChatGPT Queue] Explicit add to queue:", text.substring(0, 50));
    addToQueue(text);
    clearEditor();
  }

  function setupSendInterception() {
    if (interceptSetup) return;

    const editor = getEditor();
    if (!editor) return;

    console.log("[ChatGPT Queue] Setting up send interception on editor:", editor.tagName, editor.className);

    // Intercept Enter key on DOCUMENT (capture phase) so it catches all editors
    document.addEventListener(
      "keydown",
      function (e) {
        // Only intercept when the editor or its children are focused
        const currentEditor = getEditor();
        if (!currentEditor || (!currentEditor.contains(document.activeElement) && document.activeElement !== currentEditor)) {
          return;
        }

        // Check for explicit "add to queue" shortcut
        if (
          settings.queueModifier &&
          e.key === settings.queueShortcut &&
          isModifierPressed(e, settings.queueModifier)
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          explicitAddToQueue();
          return;
        }

        // Auto-intercept: normal Enter while busy or queue has items
        if (e.key === "Enter" && !e.shiftKey) {
          const shouldIntercept = shouldInterceptSend();
          console.log("[ChatGPT Queue] Enter pressed. Busy:", isChatGPTBusy(), "Queue length:", queue.length, "Intercept:", shouldIntercept);
          if (shouldIntercept) {
            e.preventDefault();
            e.stopImmediatePropagation();
            interceptAndQueue();
          }
        }
      },
      true
    );

    // Intercept send button clicks (capture phase on document)
    document.addEventListener(
      "click",
      function (e) {
        const sendBtn = getSendButton();
        if (!sendBtn) return;
        if (e.target === sendBtn || sendBtn.contains(e.target)) {
          if (shouldInterceptSend()) {
            console.log("[ChatGPT Queue] Send button click intercepted. Busy:", isChatGPTBusy(), "Queue length:", queue.length);
            e.preventDefault();
            e.stopImmediatePropagation();
            interceptAndQueue();
          }
        }
      },
      true
    );

    interceptSetup = true;
    console.log("[ChatGPT Queue] Send interception setup complete");
  }

  function isModifierPressed(e, modifier) {
    switch (modifier.toLowerCase()) {
      case "ctrl":
        return e.ctrlKey;
      case "alt":
        return e.altKey;
      case "shift":
        return e.shiftKey;
      case "meta":
      case "cmd":
        return e.metaKey;
      default:
        return false;
    }
  }

  // =========================================================================
  // SVG icon helpers (Trusted Types safe — no innerHTML)
  // =========================================================================
  function createSVG(width, height, viewBox) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    return svg;
  }

  function chevronDownIcon(size) {
    const svg = createSVG(size, size, "0 0 24 24");
    const poly = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "polyline"
    );
    poly.setAttribute("points", "6 9 12 15 18 9");
    svg.appendChild(poly);
    return svg;
  }

  function trashIcon(size) {
    const svg = createSVG(size, size, "0 0 24 24");
    const paths = [
      "M3 6h18",
      "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
      "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6",
    ];
    paths.forEach((d) => {
      const path = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "path"
      );
      path.setAttribute("d", d);
      svg.appendChild(path);
    });
    return svg;
  }

  function xIcon(size) {
    const svg = createSVG(size, size, "0 0 24 24");
    const l1 = document.createElementNS("http://www.w3.org/2000/svg", "line");
    l1.setAttribute("x1", "18");
    l1.setAttribute("y1", "6");
    l1.setAttribute("x2", "6");
    l1.setAttribute("y2", "18");
    svg.appendChild(l1);
    const l2 = document.createElementNS("http://www.w3.org/2000/svg", "line");
    l2.setAttribute("x1", "6");
    l2.setAttribute("y1", "6");
    l2.setAttribute("x2", "18");
    l2.setAttribute("y2", "18");
    svg.appendChild(l2);
    return svg;
  }

  function queueAddIcon(size) {
    const svg = createSVG(size, size, "0 0 24 24");
    // Three horizontal lines + a plus
    [
      { d: "M4 6h10" },
      { d: "M4 12h10" },
      { d: "M4 18h7" },
      { d: "M19 15v6" },
      { d: "M16 18h6" },
    ].forEach(({ d }) => {
      const path = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "path"
      );
      path.setAttribute("d", d);
      svg.appendChild(path);
    });
    return svg;
  }

  function gripIcon(size) {
    const svg = createSVG(size, size, "0 0 24 24");
    // Six dots in two columns (drag handle pattern)
    [
      { cx: "9", cy: "5" },
      { cx: "9", cy: "12" },
      { cx: "9", cy: "19" },
      { cx: "15", cy: "5" },
      { cx: "15", cy: "12" },
      { cx: "15", cy: "19" },
    ].forEach(({ cx, cy }) => {
      const circle = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "circle"
      );
      circle.setAttribute("cx", cx);
      circle.setAttribute("cy", cy);
      circle.setAttribute("r", "1.5");
      circle.setAttribute("fill", "currentColor");
      circle.setAttribute("stroke", "none");
      svg.appendChild(circle);
    });
    return svg;
  }

  // =========================================================================
  // Queue UI rendering
  // =========================================================================
  function renderQueueUI() {
    let panel = document.getElementById("chatgpt-queue-panel");

    if (!panel) {
      panel = document.createElement("div");
      panel.id = "chatgpt-queue-panel";
      document.body.appendChild(panel);
      injectAddToQueueButton();
    }

    if (queue.length === 0) {
      panel.classList.remove("gq-visible");
      if (window.ChatGPTExt.positionScrollButton)
        window.ChatGPTExt.positionScrollButton();
      return;
    }

    panel.classList.add("gq-visible");
    panel.classList.toggle("gq-collapsed", isCollapsed);

    // Clear and rebuild (DOM-safe, no innerHTML)
    while (panel.firstChild) panel.removeChild(panel.firstChild);

    // Header
    const header = document.createElement("div");
    header.className = "gq-header";
    header.addEventListener("click", (e) => {
      if (!e.target.closest(".gq-clear-btn")) {
        isCollapsed = !isCollapsed;
        panel.classList.toggle("gq-collapsed", isCollapsed);
      }
    });

    const collapseBtn = document.createElement("button");
    collapseBtn.className = "gq-collapse-btn";
    collapseBtn.appendChild(chevronDownIcon(14));
    header.appendChild(collapseBtn);

    const label = document.createElement("span");
    label.className = "gq-label";
    label.textContent = "Queue";
    header.appendChild(label);

    const badge = document.createElement("span");
    badge.className = "gq-badge";
    badge.textContent = String(queue.length);
    header.appendChild(badge);

    const clearBtn = document.createElement("button");
    clearBtn.className = "gq-clear-btn";
    clearBtn.title = "Clear queue";
    clearBtn.appendChild(trashIcon(14));
    clearBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      clearQueue();
    });
    header.appendChild(clearBtn);

    panel.appendChild(header);

    // Items
    const itemsContainer = document.createElement("div");
    itemsContainer.className = "gq-items";

    queue.forEach((item, index) => {
      const row = document.createElement("div");
      row.className = "gq-item";
      row.draggable = true;
      row.dataset.index = String(index);

      // Drag handle
      const handle = document.createElement("span");
      handle.className = "gq-item-handle";
      handle.title = "Drag to reorder";
      handle.appendChild(gripIcon(12));
      row.appendChild(handle);

      if (index === 0) {
        const nextBadge = document.createElement("span");
        nextBadge.className = "gq-item-badge";
        nextBadge.textContent = "Next";
        row.appendChild(nextBadge);
      }

      const textEl = document.createElement("span");
      textEl.className = "gq-item-text";
      textEl.textContent =
        item.text.length > 80 ? item.text.substring(0, 80) + "\u2026" : item.text;
      textEl.title = item.text;
      row.appendChild(textEl);

      const removeBtn = document.createElement("button");
      removeBtn.className = "gq-item-remove";
      removeBtn.title = "Remove";
      removeBtn.appendChild(xIcon(12));
      removeBtn.addEventListener("click", () => removeFromQueue(item.id));
      row.appendChild(removeBtn);

      // Drag events
      row.addEventListener("dragstart", (e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(index));
        row.classList.add("gq-item-dragging");
      });
      row.addEventListener("dragend", () => {
        row.classList.remove("gq-item-dragging");
        itemsContainer
          .querySelectorAll(".gq-item-dragover")
          .forEach((el) => el.classList.remove("gq-item-dragover"));
      });
      row.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        row.classList.add("gq-item-dragover");
      });
      row.addEventListener("dragleave", () => {
        row.classList.remove("gq-item-dragover");
      });
      row.addEventListener("drop", (e) => {
        e.preventDefault();
        row.classList.remove("gq-item-dragover");
        const fromIndex = parseInt(e.dataTransfer.getData("text/plain"), 10);
        const toIndex = index;
        if (fromIndex !== toIndex) {
          reorderQueue(fromIndex, toIndex);
        }
      });

      itemsContainer.appendChild(row);
    });

    panel.appendChild(itemsContainer);
    positionQueuePanel();

    if (window.ChatGPTExt.positionScrollButton)
      window.ChatGPTExt.positionScrollButton();
  }

  // =========================================================================
  // Queue UI positioning
  // =========================================================================
  function positionQueuePanel() {
    const panel = document.getElementById("chatgpt-queue-panel");
    if (!panel) return;

    const inputBar = window.ChatGPTExt.findInputBar
      ? window.ChatGPTExt.findInputBar()
      : null;
    if (!inputBar) return;

    const rect = inputBar.getBoundingClientRect();
    panel.style.left = rect.left + "px";
    panel.style.width = rect.width + "px";
    panel.style.bottom = window.innerHeight - rect.top + 8 + "px";
  }

  // =========================================================================
  // "Add to Queue" button
  // =========================================================================
  function injectAddToQueueButton() {
    if (document.getElementById("chatgpt-add-to-queue-btn")) return;

    const btn = document.createElement("button");
    btn.id = "chatgpt-add-to-queue-btn";
    btn.title = "Add to Queue";
    btn.setAttribute("aria-label", "Add message to queue");
    btn.appendChild(queueAddIcon(18));

    const label = document.createElement("span");
    label.className = "gq-add-label";
    label.textContent = "Queue";
    btn.appendChild(label);

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      explicitAddToQueue();
    });

    document.body.appendChild(btn);
    positionAddToQueueButton();
    window.addEventListener("resize", positionAddToQueueButton);
  }

  function positionAddToQueueButton() {
    const btn = document.getElementById("chatgpt-add-to-queue-btn");
    if (!btn) return;

    // Anchor to the input area (form), not the send button which may be hidden
    const inputArea =
      document.querySelector("form") ||
      (window.ChatGPTExt.findInputBar ? window.ChatGPTExt.findInputBar() : null);

    if (inputArea) {
      const rect = inputArea.getBoundingClientRect();
      // Position inside the input area, bottom-right, left of the action buttons
      btn.style.top = rect.bottom - 40 + "px";
      btn.style.left = rect.right - 180 + "px";
    }
  }

  // =========================================================================
  // Initialization
  // =========================================================================
  function init() {
    loadSettings();
    setupBusyWatcher();

    // Try setting up interception immediately and retry periodically
    function trySetup() {
      setupSendInterception();
      injectAddToQueueButton();
      positionAddToQueueButton();
      positionQueuePanel();
    }

    trySetup();

    // Retry for up to 30 seconds as ChatGPT may load slowly
    let attempts = 0;
    const interval = setInterval(() => {
      trySetup();
      attempts++;
      if (attempts >= 30 || interceptSetup) clearInterval(interval);
    }, 1000);

    // Re-setup on DOM changes
    let mutTimer = null;
    const obs = new MutationObserver(() => {
      if (mutTimer) clearTimeout(mutTimer);
      mutTimer = setTimeout(trySetup, 500);
    });
    obs.observe(document.body, { childList: true, subtree: true });

    // Re-init on SPA navigation
    if (window.ChatGPTExt.onNavigate) {
      window.ChatGPTExt.onNavigate(() => {
        interceptSetup = false;
        isProcessing = false;
        isSendingFromQueue = false;
        setTimeout(trySetup, 1000);
      });
    }
  }

  if (
    document.readyState === "complete" ||
    document.readyState === "interactive"
  ) {
    setTimeout(init, 1200);
  } else {
    document.addEventListener("DOMContentLoaded", () => setTimeout(init, 1200));
  }
})();
