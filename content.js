// content.js — runs inside mail.google.com
// Injects an "AI reply" button next to the toolbar of an open thread,
// and renders generated variants in a small picker the user can insert.

const BUTTON_ID = "ai-reply-btn";
const PANEL_ID = "ai-reply-panel";

function getThreadIdFromUrl() {
  // Gmail thread URLs look like #inbox/FMfcgz... — the last segment is the thread id.
  const match = window.location.hash.match(/([A-Za-z0-9]{16,})$/);
  return match ? match[1] : null;
}

function findToolbar() {
  // Gmail's toolbar above an open message. Selector may need adjustment
  // as Gmail ships markup changes — inspect via devtools if this breaks.
  return document.querySelector('[gh="mtb"]');
}

function injectButton() {
  const toolbar = findToolbar();
  if (!toolbar || document.getElementById(BUTTON_ID)) return;

  const btn = document.createElement("button");
  btn.id = BUTTON_ID;
  btn.textContent = "AI reply";
  btn.className = "ai-reply-button";
  btn.addEventListener("click", onGenerateClick);
  toolbar.appendChild(btn);
}

function showLoading() {
  removePanel();
  const panel = document.createElement("div");
  panel.id = PANEL_ID;
  panel.className = "ai-reply-panel";
  panel.textContent = "Generating replies…";
  document.body.appendChild(panel);
}

function removePanel() {
  document.getElementById(PANEL_ID)?.remove();
}

function showVariants(variants, threadMeta, threadId) {
  removePanel();
  const panel = document.createElement("div");
  panel.id = PANEL_ID;
  panel.className = "ai-reply-panel";

  const title = document.createElement("div");
  title.className = "ai-reply-panel-title";
  title.textContent = "Choose a reply";
  panel.appendChild(title);

  variants.forEach((v) => {
    const card = document.createElement("div");
    card.className = "ai-reply-card";

    const label = document.createElement("div");
    label.className = "ai-reply-label";
    label.textContent = v.label;

    const body = document.createElement("div");
    body.className = "ai-reply-body";
    body.textContent = v.body;

    const insertBtn = document.createElement("button");
    insertBtn.textContent = "Use this";
    insertBtn.addEventListener("click", () => insertIntoCompose(v.body, threadMeta, threadId));

    card.append(label, body, insertBtn);
    panel.appendChild(card);
  });

  const closeBtn = document.createElement("button");
  closeBtn.textContent = "Close";
  closeBtn.className = "ai-reply-close";
  closeBtn.addEventListener("click", removePanel);
  panel.appendChild(closeBtn);

  document.body.appendChild(panel);
}

function onGenerateClick() {
  const threadId = getThreadIdFromUrl();
  if (!threadId) return;

  showLoading();
  chrome.runtime.sendMessage({ type: "GENERATE_REPLY", threadId }, (res) => {
    if (!res?.ok) {
      showError(res?.error || "Something went wrong");
      return;
    }
    showVariants(res.variants, res.lastMessage, threadId);
  });
}

function showError(message) {
  removePanel();
  const panel = document.createElement("div");
  panel.id = PANEL_ID;
  panel.className = "ai-reply-panel ai-reply-error";
  panel.textContent = `Error: ${message}`;
  document.body.appendChild(panel);
}

// Two insertion strategies are offered:
// (A) write straight into Gmail's open compose box (fast, editable before sending)
// (B) create a Gmail draft via the API (works even if compose isn't open)
// This uses (A) by default since the user already clicked reply.
function insertIntoCompose(text, threadMeta, threadId) {
  const composeBox = document.querySelector('div[aria-label="Message Body"][contenteditable="true"]');
  if (composeBox) {
    composeBox.focus();
    document.execCommand("insertText", false, text);
    removePanel();
    return;
  }

  // Fallback: no open compose box — create a draft via Gmail API instead.
  chrome.runtime.sendMessage(
    {
      type: "INSERT_DRAFT",
      threadId,
      to: threadMeta?.from || "",
      subject: threadMeta?.subject || "",
      body: text,
    },
    (res) => {
      if (res?.ok) removePanel();
      else showError(res?.error || "Could not create draft");
    }
  );
}

// Gmail is a single-page app — re-check for the toolbar as the DOM mutates.
const observer = new MutationObserver(() => injectButton());
observer.observe(document.body, { childList: true, subtree: true });
injectButton();
