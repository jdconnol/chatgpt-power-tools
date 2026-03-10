(function () {
  "use strict";

  const SIDEBAR_ID = "chatgpt-nav-sidebar";
  const TOGGLE_ID = "chatgpt-nav-toggle";

  let sidebarCollapsed = false;
  let autoHidden = false; // true when auto-hidden due to lack of space
  let activeIndex = -1;

  // Lock flags to prevent scroll feedback loops
  let sidebarDriving = false;
  let mainDriving = false;
  let lockTimer = null;

  // =========================================================================
  // Detect ChatGPT's sidebar width and position our navigator dynamically
  // =========================================================================
  function getChatGPTSidebarWidth() {
    const nav = document.querySelector("nav");
    if (nav) {
      const rect = nav.getBoundingClientRect();
      // ChatGPT sidebar is 260px when open, 0 when collapsed
      if (rect.width > 10) return rect.right;
    }
    return 0; // ChatGPT sidebar is collapsed or not present
  }

  function positionSidebar() {
    const sidebar = document.getElementById(SIDEBAR_ID);
    const toggle = document.getElementById(TOGGLE_ID);
    if (!sidebar) return;

    const chatgptSidebarWidth = getChatGPTSidebarWidth();
    const navWidth = 200;
    const remainingSpace = window.innerWidth - chatgptSidebarWidth - navWidth;

    // Auto-hide when ChatGPT's sidebar is expanded — our fixed-position
    // navigator would overlay the main chat content which starts right after
    // ChatGPT's sidebar. Also hide if remaining content area < 600px.
    const shouldAutoHide = chatgptSidebarWidth > 100 || remainingSpace < 600;

    if (shouldAutoHide) {
      autoHidden = true;
      sidebar.classList.add("gn-collapsed");
      if (toggle) {
        toggle.style.left = chatgptSidebarWidth + "px";
        toggle.classList.add("gn-toggle-collapsed");
        updateToggleIcon(toggle);
      }
      return;
    }

    // Restore if was auto-hidden and space is now available
    if (autoHidden && !sidebarCollapsed) {
      autoHidden = false;
      sidebar.classList.remove("gn-collapsed");
      if (toggle) toggle.classList.remove("gn-toggle-collapsed");
    }

    sidebar.style.left = chatgptSidebarWidth + "px";
    sidebar.style.width = navWidth + "px";

    if (toggle) {
      toggle.style.left = (sidebarCollapsed ? chatgptSidebarWidth : chatgptSidebarWidth + navWidth) + "px";
      updateToggleIcon(toggle);
    }
  }

  // Watch ChatGPT's sidebar for resize (expand/collapse animation)
  let sidenavObserver = null;
  function watchChatGPTSidebar() {
    if (sidenavObserver) return;
    const nav = document.querySelector("nav");
    if (!nav) return;

    sidenavObserver = new ResizeObserver(() => {
      positionSidebar();
    });
    sidenavObserver.observe(nav);
  }

  // =========================================================================
  // Extract user prompts from the conversation
  // =========================================================================
  function extractPrompts() {
    const prompts = [];

    // ChatGPT marks user messages with data-message-author-role="user"
    const elements = document.querySelectorAll(
      '[data-message-author-role="user"]'
    );

    elements.forEach((el, i) => {
      // Get the text content from the message
      let text = (el.textContent || "").trim();

      // Skip empty / whitespace-only
      if (!text) return;

      // Find the parent conversation-turn article for better scroll targeting
      const turn = el.closest('article[data-testid^="conversation-turn"]') || el;

      prompts.push({ index: i, text: text, element: turn });
    });

    return prompts;
  }

  // =========================================================================
  // Scroll the main chat so a specific prompt is in view
  // =========================================================================
  function scrollMainToPrompt(promptEl) {
    const container = window.ChatGPTExt.findScrollableContainer
      ? window.ChatGPTExt.findScrollableContainer()
      : null;

    if (!container || !promptEl) return;

    // Set lock to prevent reactive sync from firing
    mainDriving = true;
    clearTimeout(lockTimer);

    const containerRect = container.getBoundingClientRect();
    const elRect = promptEl.getBoundingClientRect();
    const scrollOffset =
      elRect.top - containerRect.top + container.scrollTop - 20;

    container.scrollTo({ top: scrollOffset, behavior: "smooth" });

    // Release lock after scroll animation
    lockTimer = setTimeout(() => {
      mainDriving = false;
    }, 800);
  }

  // =========================================================================
  // Determine which prompt is currently in view in the main chat
  // =========================================================================
  function getCurrentPromptIndex(prompts) {
    const container = window.ChatGPTExt.findScrollableContainer
      ? window.ChatGPTExt.findScrollableContainer()
      : null;
    if (!container || prompts.length === 0) return 0;

    const containerRect = container.getBoundingClientRect();
    const viewportMid = containerRect.top + containerRect.height * 0.3;

    let closest = 0;
    let closestDist = Infinity;

    prompts.forEach((p, i) => {
      const rect = p.element.getBoundingClientRect();
      const dist = Math.abs(rect.top - viewportMid);
      if (dist < closestDist) {
        closestDist = dist;
        closest = i;
      }
    });

    return closest;
  }

  // =========================================================================
  // Build / rebuild the sidebar
  // =========================================================================
  function buildSidebar() {
    let sidebar = document.getElementById(SIDEBAR_ID);

    if (!sidebar) {
      sidebar = document.createElement("div");
      sidebar.id = SIDEBAR_ID;
      document.body.appendChild(sidebar);

      // Create toggle button
      const toggle = document.createElement("button");
      toggle.id = TOGGLE_ID;
      toggle.title = "Toggle conversation navigator";
      toggle.setAttribute("aria-label", "Toggle conversation navigator");
      toggle.addEventListener("click", () => {
        sidebarCollapsed = !sidebarCollapsed;
        sidebar.classList.toggle("gn-collapsed", sidebarCollapsed);
        toggle.classList.toggle("gn-toggle-collapsed", sidebarCollapsed);
        updateToggleIcon(toggle);
        positionSidebar();
      });
      updateToggleIcon(toggle);
      document.body.appendChild(toggle);
    }

    const prompts = extractPrompts();

    // Clear existing items
    const existing = sidebar.querySelector(".gn-list");
    if (existing) existing.remove();

    // Header
    if (!sidebar.querySelector(".gn-header")) {
      const header = document.createElement("div");
      header.className = "gn-header";

      const title = document.createElement("span");
      title.className = "gn-title";
      title.textContent = "Prompts";
      header.appendChild(title);

      const count = document.createElement("span");
      count.className = "gn-count";
      count.textContent = String(prompts.length);
      header.appendChild(count);

      sidebar.appendChild(header);
    } else {
      const count = sidebar.querySelector(".gn-count");
      if (count) count.textContent = String(prompts.length);
    }

    // Prompt list
    const list = document.createElement("div");
    list.className = "gn-list";

    prompts.forEach((p, i) => {
      const item = document.createElement("div");
      item.className = "gn-item";
      if (i === activeIndex) item.classList.add("gn-active");
      item.dataset.index = String(i);

      const truncated =
        p.text.length > 55 ? p.text.substring(0, 55) + "\u2026" : p.text;
      item.textContent = truncated;
      item.title = p.text;

      // Click-to-jump
      item.addEventListener("click", () => {
        setActiveIndex(i, prompts);
        scrollMainToPrompt(p.element);
      });

      list.appendChild(item);
    });

    sidebar.appendChild(list);

    // Set initial active to the last prompt on first build
    if (activeIndex === -1 && prompts.length > 0) {
      setActiveIndex(prompts.length - 1, prompts);
    }

    // Position dynamically and setup scroll sync
    positionSidebar();
    watchChatGPTSidebar();
    // Re-position after DOM settles (sidebar may not be laid out yet)
    requestAnimationFrame(positionSidebar);
    setTimeout(positionSidebar, 300);
    setTimeout(positionSidebar, 1000);
    window.addEventListener("resize", positionSidebar);
    setupScrollSync(prompts, list);

    return prompts;
  }

  // =========================================================================
  // Active state management
  // =========================================================================
  function setActiveIndex(index, prompts) {
    activeIndex = index;
    const sidebar = document.getElementById(SIDEBAR_ID);
    if (!sidebar) return;

    const items = sidebar.querySelectorAll(".gn-item");
    items.forEach((el, i) => {
      el.classList.toggle("gn-active", i === index);
    });

    // Auto-scroll sidebar to keep active item visible
    const activeItem = items[index];
    if (activeItem) {
      const list = sidebar.querySelector(".gn-list");
      if (list) {
        const listRect = list.getBoundingClientRect();
        const itemRect = activeItem.getBoundingClientRect();
        if (
          itemRect.top < listRect.top ||
          itemRect.bottom > listRect.bottom
        ) {
          activeItem.scrollIntoView({ block: "center", behavior: "smooth" });
        }
      }
    }
  }

  // =========================================================================
  // Scroll synchronization (with feedback loop prevention)
  // =========================================================================
  function setupScrollSync(prompts, listEl) {
    const container = window.ChatGPTExt.findScrollableContainer
      ? window.ChatGPTExt.findScrollableContainer()
      : null;

    if (!container) return;

    // Reactive sync: main conversation scroll -> highlight sidebar item
    container.addEventListener(
      "scroll",
      throttle(() => {
        if (mainDriving || sidebarDriving) return;
        const idx = getCurrentPromptIndex(prompts);
        if (idx !== activeIndex) {
          setActiveIndex(idx, prompts);
        }
      }, 100),
      { passive: true }
    );

    // Scroll-driven nav: sidebar scroll -> drive main conversation
    listEl.addEventListener(
      "scroll",
      throttle(() => {
        if (sidebarDriving === false && mainDriving) return;

        // Don't auto-drive from sidebar scroll when mainDriving
        if (mainDriving) return;

        sidebarDriving = true;
        clearTimeout(lockTimer);

        // Find which sidebar item is near the center of the list viewport
        const listRect = listEl.getBoundingClientRect();
        const listCenter = listRect.top + listRect.height / 2;
        const items = listEl.querySelectorAll(".gn-item");
        let closestIdx = 0;
        let closestDist = Infinity;

        items.forEach((item, i) => {
          const itemRect = item.getBoundingClientRect();
          const itemCenter = itemRect.top + itemRect.height / 2;
          const dist = Math.abs(itemCenter - listCenter);
          if (dist < closestDist) {
            closestDist = dist;
            closestIdx = i;
          }
        });

        if (closestIdx !== activeIndex && prompts[closestIdx]) {
          activeIndex = closestIdx;
          items.forEach((el, i) =>
            el.classList.toggle("gn-active", i === closestIdx)
          );
          scrollMainToPrompt(prompts[closestIdx].element);
        }

        lockTimer = setTimeout(() => {
          sidebarDriving = false;
        }, 600);
      }, 150),
      { passive: true }
    );
  }

  // =========================================================================
  // Toggle icon
  // =========================================================================
  function updateToggleIcon(toggle) {
    while (toggle.firstChild) toggle.removeChild(toggle.firstChild);

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");

    if (sidebarCollapsed) {
      // Menu icon (expand)
      [
        { y1: "4", y2: "4" },
        { y1: "12", y2: "12" },
        { y1: "20", y2: "20" },
      ].forEach(({ y1, y2 }) => {
        const line = document.createElementNS(
          "http://www.w3.org/2000/svg",
          "line"
        );
        line.setAttribute("x1", "3");
        line.setAttribute("y1", y1);
        line.setAttribute("x2", "21");
        line.setAttribute("y2", y2);
        svg.appendChild(line);
      });
    } else {
      // Chevron-left icon (collapse)
      const poly = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "polyline"
      );
      poly.setAttribute("points", "15 18 9 12 15 6");
      svg.appendChild(poly);
    }

    toggle.appendChild(svg);
  }

  // =========================================================================
  // Utilities
  // =========================================================================
  function throttle(fn, wait) {
    let last = 0;
    return function (...args) {
      const now = Date.now();
      if (now - last >= wait) {
        last = now;
        fn.apply(this, args);
      }
    };
  }

  // =========================================================================
  // Real-time updates — watch for new prompts
  // =========================================================================
  function setupLiveUpdates() {
    let updateTimer = null;
    let lastPromptCount = 0;

    const observer = new MutationObserver(() => {
      if (updateTimer) clearTimeout(updateTimer);
      updateTimer = setTimeout(() => {
        const prompts = extractPrompts();
        if (prompts.length !== lastPromptCount) {
          lastPromptCount = prompts.length;
          buildSidebar();
        }
      }, 500);
    });

    observer.observe(document.body, { childList: true, subtree: true });
    return observer;
  }

  // =========================================================================
  // Initialization
  // =========================================================================
  function init() {
    buildSidebar();
    setupLiveUpdates();
  }

  // Re-init on SPA navigation
  if (window.ChatGPTExt && window.ChatGPTExt.onNavigate) {
    window.ChatGPTExt.onNavigate(() => {
      activeIndex = -1;
      // Remove old sidebar content and rebuild
      const sidebar = document.getElementById(SIDEBAR_ID);
      if (sidebar) {
        const list = sidebar.querySelector(".gn-list");
        if (list) list.remove();
        const header = sidebar.querySelector(".gn-header");
        if (header) header.remove();
      }
      setTimeout(init, 1200);
    });
  }

  if (
    document.readyState === "complete" ||
    document.readyState === "interactive"
  ) {
    setTimeout(init, 1500);
  } else {
    document.addEventListener("DOMContentLoaded", () =>
      setTimeout(init, 1500)
    );
  }
})();
