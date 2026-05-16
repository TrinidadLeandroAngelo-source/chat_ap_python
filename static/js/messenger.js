// ── State ─────────────────────────────────────────────────────────────────────
let activeUid  = null;
let activeName = "";
let pollTimer  = null;
let lastMsgId  = 0;

// ── DOM refs ──────────────────────────────────────────────────────────────────
const searchInput   = document.getElementById("searchInput");
const searchClear   = document.getElementById("searchClear");
const searchResults = document.getElementById("searchResults");
const convList      = document.getElementById("convList");
const chatEmpty     = document.getElementById("chatEmpty");
const chatView      = document.getElementById("chatView");
const chatAvatar    = document.getElementById("chatAvatar");
const chatName      = document.getElementById("chatName");
const chatMessages  = document.getElementById("chatMessages");
const msgLoading    = document.getElementById("msgLoading");
const msgInput      = document.getElementById("msgInput");
const sendBtn       = document.getElementById("sendBtn");
const fileInput     = document.getElementById("fileInput");
const filePreview   = document.getElementById("filePreview");
const filePreviewName = document.getElementById("filePreviewName");
const fileRemove    = document.getElementById("fileRemove");

// ── Search ────────────────────────────────────────────────────────────────────
searchInput.addEventListener("input", async () => {
  const q = searchInput.value.trim();
  searchClear.style.display = q ? "block" : "none";
  if (!q) { searchResults.innerHTML = ""; searchResults.style.display = "none"; return; }

  const res   = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
  const users = await res.json();

  if (!users.length) {
    searchResults.innerHTML = `<li class="sr-empty">No users found</li>`;
  } else {
    searchResults.innerHTML = users.map(u =>
      `<li class="sr-item" data-uid="${u.id}" data-name="${u.username}">
        <div class="avatar sr-avatar">${u.username[0].toUpperCase()}</div>
        <span>${u.username}</span>
       </li>`
    ).join("");
    searchResults.querySelectorAll(".sr-item").forEach(el => {
      el.addEventListener("click", () => {
        searchInput.value = "";
        searchClear.style.display = "none";
        searchResults.style.display = "none";
        openConversation(parseInt(el.dataset.uid), el.dataset.name);
      });
    });
  }
  searchResults.style.display = "block";
});

searchClear.addEventListener("click", () => {
  searchInput.value = "";
  searchClear.style.display = "none";
  searchResults.innerHTML = "";
  searchResults.style.display = "none";
});

document.addEventListener("click", e => {
  if (!searchInput.contains(e.target) && !searchResults.contains(e.target)) {
    searchResults.style.display = "none";
  }
});

// ── Click conversation in sidebar ─────────────────────────────────────────────
convList.addEventListener("click", e => {
  const item = e.target.closest(".conv-item");
  if (!item) return;
  openConversation(parseInt(item.dataset.uid), item.dataset.name);
});

// ── Open conversation ─────────────────────────────────────────────────────────
async function openConversation(uid, name) {
  activeUid  = uid;
  activeName = name;
  lastMsgId  = 0;

  // UI swap
  chatEmpty.style.display = "none";
  chatView.style.display  = "flex";

  // Header
  chatAvatar.textContent = name[0].toUpperCase();
  chatName.textContent   = name;

  // Mark sidebar item active
  document.querySelectorAll(".conv-item").forEach(el => {
    el.classList.toggle("active", parseInt(el.dataset.uid) === uid);
  });

  // Clear badge
  const item = document.querySelector(`.conv-item[data-uid="${uid}"]`);
  if (item) { const b = item.querySelector(".unread-badge"); if (b) b.remove(); }

  // Load messages
  msgLoading.style.display = "block";
  chatMessages.innerHTML   = "";
  chatMessages.appendChild(msgLoading);
  await loadMessages();

  // Start polling every 3 s
  clearInterval(pollTimer);
  pollTimer = setInterval(pollMessages, 3000);
}

// ── Load full conversation ────────────────────────────────────────────────────
async function loadMessages() {
  const res  = await fetch(`/api/conversation/${activeUid}`);
  const msgs = await res.json();
  msgLoading.style.display = "none";
  chatMessages.innerHTML   = "";

  if (!msgs.length) {
    chatMessages.innerHTML = `<div class="no-msgs">No messages yet. Say hi! 👋</div>`;
    return;
  }

  let lastDate = "";
  msgs.forEach(m => {
    const date = m.sent_at.slice(0,10);
    if (date !== lastDate) {
      chatMessages.appendChild(dateDivider(date));
      lastDate = date;
    }
    chatMessages.appendChild(buildBubble(m));
    if (m.id > lastMsgId) lastMsgId = m.id;
  });
  scrollBottom();
}

// ── Poll for new messages ─────────────────────────────────────────────────────
async function pollMessages() {
  if (!activeUid) return;
  const res  = await fetch(`/api/conversation/${activeUid}`);
  const msgs = await res.json();
  msgs.forEach(m => {
    if (m.id > lastMsgId) {
      chatMessages.appendChild(buildBubble(m));
      lastMsgId = m.id;
      scrollBottom();
    }
  });
}

// ── Build message bubble ──────────────────────────────────────────────────────
function buildBubble(m) {
  const wrap = document.createElement("div");
  wrap.className = `bubble-wrap ${m.mine ? "mine" : "theirs"}`;

  let inner = "";

  // Text body
  if (m.body) {
    inner += `<div class="bubble-text">${escHtml(m.body)}</div>`;
  }

  // File attachment
  if (m.file_name) {
    const ext  = m.file_name.split(".").pop().toLowerCase();
    const isImg = ["png","jpg","jpeg","gif","webp"].includes(ext);

    if (isImg && m.file_url) {
      inner += `
        <div class="bubble-img-wrap">
          <img src="${m.file_url}" class="bubble-img" alt="${escHtml(m.file_name)}" loading="lazy"/>
          <a href="${m.file_url}" download class="img-download-btn" title="Download">
            <svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          </a>
        </div>`;
    } else {
      inner += `
        <div class="bubble-file">
          <div class="file-icon">${fileIcon(ext)}</div>
          <div class="file-meta">
            <div class="file-fname">${escHtml(m.file_name)}</div>
            ${m.file_size ? `<div class="file-fsize">${m.file_size}</div>` : ""}
          </div>
          ${m.file_url
            ? `<a href="${m.file_url}" download class="download-btn">
                <svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                Download
               </a>`
            : ""}
        </div>`;
    }
  }

  // Timestamp
  inner += `<div class="bubble-time">${m.sent_at.slice(11,16)}</div>`;

  wrap.innerHTML = `<div class="bubble">${inner}</div>`;
  return wrap;
}

function dateDivider(dateStr) {
  const d   = new Date(dateStr);
  const now = new Date();
  const diff = Math.floor((now - d) / 86400000);
  let label = diff === 0 ? "Today"
            : diff === 1 ? "Yesterday"
            : d.toLocaleDateString(undefined, {month:"long", day:"numeric", year:"numeric"});
  const el = document.createElement("div");
  el.className = "date-divider";
  el.textContent = label;
  return el;
}

function fileIcon(ext) {
  const map = {
    pdf:"📄", doc:"📝", docx:"📝", xls:"📊", xlsx:"📊",
    ppt:"📊", pptx:"📊", zip:"🗜️", mp4:"🎬", mp3:"🎵",
    txt:"📃", csv:"📊", gif:"🖼️"
  };
  return map[ext] || "📎";
}

function escHtml(s) {
  return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\n/g,"<br>");
}

function scrollBottom() {
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

// ── File attachment ───────────────────────────────────────────────────────────
fileInput.addEventListener("change", () => {
  const f = fileInput.files[0];
  if (!f) { filePreview.style.display = "none"; return; }
  filePreviewName.textContent = `📎 ${f.name} (${(f.size/1024).toFixed(1)} KB)`;
  filePreview.style.display = "flex";
});

fileRemove.addEventListener("click", () => {
  fileInput.value = "";
  filePreview.style.display = "none";
});

// ── Auto-grow textarea ────────────────────────────────────────────────────────
msgInput.addEventListener("input", () => {
  msgInput.style.height = "auto";
  msgInput.style.height = Math.min(msgInput.scrollHeight, 120) + "px";
});

// ── Send on Enter (Shift+Enter = newline) ─────────────────────────────────────
msgInput.addEventListener("keydown", e => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
});

sendBtn.addEventListener("click", sendMessage);

// ── Send message ──────────────────────────────────────────────────────────────
async function sendMessage() {
  const body = msgInput.value.trim();
  const file = fileInput.files[0];
  if (!activeUid || (!body && !file)) return;

  // Disable UI while sending
  sendBtn.disabled = true;

  const fd = new FormData();
  fd.append("recipient_id", activeUid);
  fd.append("body", body);
  if (file) fd.append("file", file);

  // Optimistic bubble
  const tempId = "temp_" + Date.now();
  const tempMsg = {
    id: tempId, mine: true, body,
    file_name: file ? file.name : null,
    file_size: file ? `${(file.size/1024).toFixed(1)} KB` : null,
    file_url: null,
    sent_at: new Date().toISOString().replace("T"," ").slice(0,19)
  };
  chatMessages.appendChild(buildBubble(tempMsg));
  scrollBottom();

  // Clear input
  msgInput.value = "";
  msgInput.style.height = "auto";
  fileInput.value = "";
  filePreview.style.display = "none";

  const res  = await fetch("/api/send", { method:"POST", body: fd });
  const data = await res.json();

  sendBtn.disabled = false;
  if (data.ok && data.id > lastMsgId) {
    lastMsgId = data.id;
    // Update sidebar preview
    updateSidebarPreview(activeUid, activeName, body || (file ? file.name : ""), data.sent_at);
  }
}

// ── Update sidebar after sending ──────────────────────────────────────────────
function updateSidebarPreview(uid, name, preview, time) {
  let item = document.querySelector(`.conv-item[data-uid="${uid}"]`);
  if (!item) {
    // New conversation — prepend to list
    const empty = convList.querySelector(".conv-empty");
    if (empty) empty.remove();

    item = document.createElement("li");
    item.className   = "conv-item";
    item.dataset.uid  = uid;
    item.dataset.name = name;
    item.innerHTML = `
      <div class="avatar conv-avatar">${name[0].toUpperCase()}</div>
      <div class="conv-info">
        <div class="conv-name-row">
          <span class="conv-name">${escHtml(name)}</span>
          <span class="conv-time"></span>
        </div>
        <div class="conv-preview"></div>
      </div>`;
    item.addEventListener("click", () => openConversation(uid, name));
    convList.prepend(item);
  }
  item.querySelector(".conv-time").textContent    = time ? time.slice(11,16) : "";
  item.querySelector(".conv-preview").textContent = preview.length > 36 ? preview.slice(0,36)+"…" : preview;
  convList.prepend(item);  // move to top
}