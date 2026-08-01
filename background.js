// background.js — MV3 service worker
// Responsibilities: OAuth token management, talking to the Gmail API,
// and forwarding thread text to our backend for reply generation.

const BACKEND_URL = "https://your-backend.example.com"; // TODO: set your deployed backend

// --- OAuth -------------------------------------------------------------

function getAuthToken(interactive = true) {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive }, (token) => {
      if (chrome.runtime.lastError || !token) {
        reject(chrome.runtime.lastError?.message || "No token returned");
        return;
      }
      resolve(token);
    });
  });
}

// Force-refresh: remove the cached (possibly expired) token, then re-fetch.
async function getFreshAuthToken() {
  try {
    const stale = await getAuthToken(false);
    await new Promise((res) => chrome.identity.removeCachedAuthToken({ token: stale }, res));
  } catch (_) {
    // no cached token yet, fine
  }
  return getAuthToken(true);
}

// --- Gmail API -----------------------------------------------------------

async function fetchThread(threadId, token) {
  const res = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/threads/${threadId}?format=full`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (res.status === 401) throw new Error("AUTH_EXPIRED");
  if (!res.ok) throw new Error(`Gmail API error: ${res.status}`);
  return res.json();
}

// Extract plain-text body + headers from Gmail's nested MIME payload.
function extractMessages(thread) {
  return thread.messages.map((msg) => {
    const headers = Object.fromEntries(
      msg.payload.headers.map((h) => [h.name.toLowerCase(), h.value])
    );
    const body = extractPlainText(msg.payload);
    return {
      from: headers.from || "",
      to: headers.to || "",
      subject: headers.subject || "",
      date: headers.date || "",
      body,
    };
  });
}

function extractPlainText(payload) {
  if (payload.mimeType === "text/plain" && payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  if (payload.parts) {
    for (const part of payload.parts) {
      const text = extractPlainText(part);
      if (text) return text;
    }
  }
  return "";
}

function decodeBase64Url(data) {
  const b64 = data.replace(/-/g, "+").replace(/_/g, "/");
  try {
    return decodeURIComponent(escape(atob(b64)));
  } catch {
    return atob(b64);
  }
}

// Create a draft reply in the same thread (does NOT send it).
async function createDraftReply({ threadId, to, subject, body, token }) {
  const raw = buildRawMessage({ to, subject, body });
  const res = await fetch(
    "https://gmail.googleapis.com/gmail/v1/users/me/drafts",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message: { raw, threadId } }),
    }
  );
  if (!res.ok) throw new Error(`Failed to create draft: ${res.status}`);
  return res.json();
}

function buildRawMessage({ to, subject, body }) {
  const mime = [
    `To: ${to}`,
    `Subject: ${subject.startsWith("Re:") ? subject : "Re: " + subject}`,
    "Content-Type: text/plain; charset=utf-8",
    "",
    body,
  ].join("\r\n");
  return btoa(unescape(encodeURIComponent(mime)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

// --- Backend --------------------------------------------------------------

async function generateReplies(messages, prefs) {
  const res = await fetch(`${BACKEND_URL}/generate-reply`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages, prefs }),
  });
  if (!res.ok) throw new Error(`Backend error: ${res.status}`);
  return res.json(); // { variants: [{ label, body }, ...] }
}

// --- Message router (content script <-> worker) ---------------------------

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === "GENERATE_REPLY") {
        const token = await getFreshAuthToken();
        const thread = await fetchThread(msg.threadId, token);
        const messages = extractMessages(thread);

        const prefs = await chrome.storage.sync.get(["tone", "signature"]);
        const { variants } = await generateReplies(messages, prefs);

        sendResponse({ ok: true, variants, lastMessage: messages.at(-1) });
      }

      if (msg.type === "INSERT_DRAFT") {
        const token = await getFreshAuthToken();
        const draft = await createDraftReply({
          threadId: msg.threadId,
          to: msg.to,
          subject: msg.subject,
          body: msg.body,
          token,
        });
        sendResponse({ ok: true, draft });
      }
    } catch (err) {
      sendResponse({ ok: false, error: String(err) });
    }
  })();
  return true; // keep the message channel open for the async response
});
