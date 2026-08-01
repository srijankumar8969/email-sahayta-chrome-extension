# AI Reply for Gmail

Chrome extension that reads a Gmail thread and drafts a reply using Claude.

## Setup

### 1. Backend
```bash
cd backend
pip install -r requirements.txt
export ANTHROPIC_API_KEY=sk-ant-...
export DATABASE_URL=postgresql://user:pass@localhost:5432/ai_reply
uvicorn main:app --reload --port 8000
```
Deploy this somewhere reachable (Render, Railway, Fly.io, EC2) — `localhost` won't
work once the extension is loaded, since it runs from the browser, not your machine.

### 2. Google Cloud OAuth setup
1. Create a project at console.cloud.google.com
2. Enable the Gmail API
3. Create an OAuth 2.0 Client ID of type "Chrome Extension"
4. Add scopes `gmail.readonly` and `gmail.compose`
5. Copy the client ID into `extension/manifest.json` under `oauth2.client_id`
   (you'll need your extension's ID first — load it unpacked once to get it,
   then come back and fill this in)

### 3. Extension
1. Edit `extension/background.js` — set `BACKEND_URL` to your deployed backend
2. Go to `chrome://extensions`, enable Developer mode
3. Click "Load unpacked", select the `extension/` folder
4. Open Gmail, open a thread, click "AI reply"

## Notes
- Drafts are created via the Gmail API, never auto-sent — always a human-in-the-loop step
- The backend never receives Gmail credentials, only extracted thread text
- `style_profile` in `UserPrefs` is a placeholder for a v2 feature: summarize the
  user's Sent folder once and feed it into the system prompt so replies match their voice
