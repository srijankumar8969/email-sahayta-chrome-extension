const toneEl = document.getElementById("tone");
const sigEl = document.getElementById("signature");
const statusEl = document.getElementById("status");

chrome.storage.sync.get(["tone", "signature"], (data) => {
  if (data.tone) toneEl.value = data.tone;
  if (data.signature) sigEl.value = data.signature;
});

document.getElementById("save").addEventListener("click", () => {
  chrome.storage.sync.set(
    { tone: toneEl.value, signature: sigEl.value },
    () => {
      statusEl.textContent = "Saved";
      setTimeout(() => (statusEl.textContent = ""), 1500);
    }
  );
});
