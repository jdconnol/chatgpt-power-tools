(function () {
  "use strict";

  // =========================================================================
  // Shared namespace — used by queue.js and navigator.js
  // =========================================================================
  window.ChatGPTExt = window.ChatGPTExt || {};

  // Dev helper: listen for custom DOM event to reload the extension
  document.addEventListener("__chatgpt_ext_reload__", () => {
    if (chrome && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ action: "reload-extension" });
    }
  });

  const BUTTON_ID = "chatgpt-scroll-to-bottom-btn";
  let cachedContainer = null;

  // Navigation callbacks — other scripts can push handlers here
  const navigateCallbacks = [];
  window.ChatGPTExt.onNavigate = function (fn) {
    navigateCallbacks.push(fn);
  };

  // =========================================================================
  // Sidebar detection — skip sidebar / nav elements
  // =========================================================================
  function isSidebarElement(el) {
    let node = el;
    while (node && node !== document.body) {
      const tag = node.tagName ? node.tagName.toLowerCase() : "";
      const cls =
        node.className && typeof node.className === "string"
          ? node.className.toLowerCase()
          : "";
      const role = node.getAttribute
        ? node.getAttribute("role") || ""
        : "";
      const testId = node.getAttribute
        ? node.getAttribute("data-testid") || ""
        : "";

      if (
        tag === "nav" ||
        role === "navigation" ||
        cls.includes("sidebar") ||
        cls.includes("side-nav") ||
        cls.includes("sidenav") ||
        testId === "conversation-panel" ||
        testId === "sidebar"
      ) {
        return true;
      }
      node = node.parentElement;
    }
    return false;
  }
  window.ChatGPTExt.isSidebarElement = isSidebarElement;

  // =========================================================================
  // Find the scrollable chat container
  // =========================================================================
  function findScrollableContainer() {
    if (
      cachedContainer &&
      document.contains(cachedContainer) &&
      cachedContainer.scrollHeight > cachedContainer.clientHeight
    ) {
      return cachedContainer;
    }

    // ChatGPT's main scrollable area is a div inside <main> with
    // scrollbar-gutter style and overflow-y auto
    const main = document.querySelector("main");
    if (main) {
      // Try direct children of main first
      const children = main.querySelectorAll(":scope > div");
      for (const child of children) {
        const style = getComputedStyle(child);
        if (
          (style.overflowY === "auto" ||
            style.overflowY === "scroll" ||
            style.overflowY === "overlay") &&
          child.scrollHeight > child.clientHeight
        ) {
          cachedContainer = child;
          return child;
        }
      }

      // Try any descendant of main
      const allInMain = main.querySelectorAll("div");
      for (const el of allInMain) {
        if (isSidebarElement(el)) continue;
        const style = getComputedStyle(el);
        if (
          (style.overflowY === "auto" ||
            style.overflowY === "scroll" ||
            style.overflowY === "overlay") &&
          el.scrollHeight > el.clientHeight + 100
        ) {
          const width = el.getBoundingClientRect().width;
          if (width > 300) {
            cachedContainer = el;
            return el;
          }
        }
      }
    }

    // Look for conversation turn elements and walk up
    const chatMessage =
      document.querySelector('[data-message-author-role="assistant"]') ||
      document.querySelector('[data-message-author-role="user"]') ||
      document.querySelector('article[data-testid^="conversation-turn"]');
    if (chatMessage) {
      let node = chatMessage.parentElement;
      while (node && node !== document.body) {
        const style = getComputedStyle(node);
        const overflowY = style.overflowY;
        if (
          (overflowY === "auto" ||
            overflowY === "scroll" ||
            overflowY === "overlay") &&
          node.scrollHeight > node.clientHeight
        ) {
          cachedContainer = node;
          return node;
        }
        node = node.parentElement;
      }
    }

    // Fallback: main itself
    if (
      main &&
      main.scrollHeight > main.clientHeight &&
      !isSidebarElement(main)
    ) {
      cachedContainer = main;
      return main;
    }

    // Last resort: widest scrollable element
    let best = null;
    let bestScore = 0;
    const allElements = document.querySelectorAll("*");
    for (const el of allElements) {
      if (
        el === document.documentElement ||
        el === document.body ||
        el.id === BUTTON_ID
      )
        continue;

      const style = getComputedStyle(el);
      const overflowY = style.overflowY;
      if (
        (overflowY === "auto" ||
          overflowY === "scroll" ||
          overflowY === "overlay") &&
        el.scrollHeight > el.clientHeight + 100
      ) {
        if (isSidebarElement(el)) continue;
        const width = el.getBoundingClientRect().width;
        const score = width * 2 + el.scrollHeight;
        if (score > bestScore) {
          best = el;
          bestScore = score;
        }
      }
    }

    if (best) {
      cachedContainer = best;
    }
    return best;
  }
  window.ChatGPTExt.findScrollableContainer = findScrollableContainer;

  // =========================================================================
  // Find the ChatGPT text input bar
  // =========================================================================
  function findInputBar() {
    // ChatGPT uses a ProseMirror contenteditable div with id #prompt-textarea
    const selectors = [
      "#prompt-textarea",
      ".ProseMirror",
      "[contenteditable='true']",
      "textarea",
      "[aria-label*='prompt']",
      "[aria-label*='Message']",
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) {
        // Walk up to find the form or containing wrapper
        let wrapper = el;
        while (
          wrapper.parentElement &&
          wrapper.parentElement !== document.body
        ) {
          const rect = wrapper.parentElement.getBoundingClientRect();
          if (rect.width > 300 && rect.height > 30 && rect.height < 200) {
            wrapper = wrapper.parentElement;
          } else {
            break;
          }
        }
        return wrapper;
      }
    }
    return null;
  }
  window.ChatGPTExt.findInputBar = findInputBar;

  // =========================================================================
  // Scroll-to-bottom feature
  // =========================================================================
  function scrollToBottom() {
    const container = findScrollableContainer();
    if (container) {
      container.scrollTo({
        top: container.scrollHeight,
        behavior: "smooth",
      });
    }
  }

  function isNearBottom(container) {
    if (!container) return true;
    const threshold = 200;
    return (
      container.scrollHeight - container.scrollTop - container.clientHeight <
      threshold
    );
  }

  function positionButton() {
    const btn = document.getElementById(BUTTON_ID);
    if (!btn) return;

    const inputBar = findInputBar();
    if (inputBar) {
      const rect = inputBar.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      let topY = rect.top - 10;

      // Account for queue panel height if visible
      const queuePanel = document.getElementById("chatgpt-queue-panel");
      if (queuePanel && queuePanel.classList.contains("gq-visible")) {
        const queueRect = queuePanel.getBoundingClientRect();
        topY = queueRect.top - 10;
      }

      btn.style.left = centerX - 20 + "px";
      btn.style.top = topY - 40 + "px";
      btn.style.bottom = "auto";
      btn.style.right = "auto";
    }
  }
  window.ChatGPTExt.positionScrollButton = positionButton;

  function updateButtonVisibility() {
    const btn = document.getElementById(BUTTON_ID);
    if (!btn) return;
    const container = findScrollableContainer();
    if (!container || isNearBottom(container)) {
      btn.classList.add("gsb-hidden");
    } else {
      btn.classList.remove("gsb-hidden");
      positionButton();
    }
  }

  function injectButton() {
    if (document.getElementById(BUTTON_ID)) return;

    const btn = document.createElement("button");
    btn.id = BUTTON_ID;
    btn.title = "Scroll to bottom";
    btn.setAttribute("aria-label", "Scroll to bottom of chat");

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "20");
    svg.setAttribute("height", "20");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2.5");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    const polyline = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "polyline"
    );
    polyline.setAttribute("points", "6 9 12 15 18 9");
    svg.appendChild(polyline);
    btn.appendChild(svg);

    btn.addEventListener("click", scrollToBottom);
    document.body.appendChild(btn);

    positionButton();
    window.addEventListener("resize", positionButton);

    let attachedContainer = null;

    function attachScrollListener() {
      const container = findScrollableContainer();
      if (container && container !== attachedContainer) {
        if (attachedContainer) {
          attachedContainer.removeEventListener(
            "scroll",
            updateButtonVisibility
          );
        }
        container.addEventListener("scroll", updateButtonVisibility, {
          passive: true,
        });
        attachedContainer = container;
      }
      updateButtonVisibility();
    }

    attachScrollListener();

    let mutationTimer = null;
    const observer = new MutationObserver(() => {
      if (mutationTimer) clearTimeout(mutationTimer);
      mutationTimer = setTimeout(() => {
        attachScrollListener();
      }, 500);
    });
    observer.observe(document.body, { childList: true, subtree: true });

    let checks = 0;
    const interval = setInterval(() => {
      attachScrollListener();
      checks++;
      if (checks >= 30) clearInterval(interval);
    }, 1000);
  }

  // =========================================================================
  // SPA navigation detection
  // =========================================================================
  let lastUrl = location.href;
  window.ChatGPTExt.getLastUrl = () => lastUrl;

  const urlObserver = new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      cachedContainer = null;

      setTimeout(() => {
        if (!document.getElementById(BUTTON_ID)) {
          injectButton();
        }
        updateButtonVisibility();

        // Notify other scripts
        for (const cb of navigateCallbacks) {
          try {
            cb();
          } catch (e) {
            console.error("[ChatGPTExt] Navigation callback error:", e);
          }
        }
      }, 1000);
    }
  });
  urlObserver.observe(document.body, { childList: true, subtree: true });

  // =========================================================================
  // Init
  // =========================================================================
  if (
    document.readyState === "complete" ||
    document.readyState === "interactive"
  ) {
    setTimeout(injectButton, 1000);
  } else {
    document.addEventListener("DOMContentLoaded", () => {
      setTimeout(injectButton, 1000);
    });
  }
})();
