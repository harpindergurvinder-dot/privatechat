const socket = io();

const $ = (id) => document.getElementById(id);
const els = {
  setup: $("setup"),
  chat: $("chat"),
  creatorName: $("creatorName"),
  guestName: $("guestName"),
  createBtn: $("createBtn"),
  createInfo: $("createInfo"),
  joinBtn: $("joinBtn"),
  roomIdInput: $("roomIdInput"),
  codeInput: $("codeInput"),
  roomLabel: $("roomLabel"),
  roomIdLabel: $("roomIdLabel"),
  roleLabel: $("roleLabel"),
  copyLinkBtn: $("copyLinkBtn"),
  endBtn: $("endBtn"),
  leaveBtn: $("leaveBtn"),
  messages: $("messages"),
  msgInput: $("msgInput"),
  sendBtn: $("sendBtn"),
  fileInput: $("fileInput"),
};

function appendSystem(text) {
  const div = document.createElement("div");
  div.className = "msg system";
  div.textContent = text;
  els.messages.appendChild(div);
  els.messages.scrollTop = els.messages.scrollHeight;
}

function appendMessage({ from, text, ts }) {
  const div = document.createElement("div");
  div.className = "msg";
  const meta = document.createElement("div");
  meta.className = "meta";
  const time = new Date(ts || Date.now()).toLocaleTimeString();
  meta.textContent = `${from} · ${time}`;
  const body = document.createElement("div");
  body.textContent = text;
  div.appendChild(meta);
  div.appendChild(body);
  els.messages.appendChild(div);
  els.messages.scrollTop = els.messages.scrollHeight;
}

function appendImage({ from, dataUrl, ts }) {
  const div = document.createElement("div");
  div.className = "msg";
  const meta = document.createElement("div");
  meta.className = "meta";
  const time = new Date(ts || Date.now()).toLocaleTimeString();
  meta.textContent = `${from} · ${time}`;
  const img = document.createElement(
    dataUrl.startsWith("data:video") ? "video" : "img"
  );
  if (img.tagName === "VIDEO") {
    img.src = dataUrl;
    img.controls = true;
    img.width = 280;
  } else {
    img.src = dataUrl;
    img.alt = "shared image";
    img.loading = "lazy";
    img.style.maxWidth = "280px";
    img.style.borderRadius = "8px";
  }
  div.appendChild(meta);
  div.appendChild(img);
  els.messages.appendChild(div);
  els.messages.scrollTop = els.messages.scrollHeight;
}

function showChat(roomId, role) {
  els.setup.classList.add("hidden");
  els.chat.classList.remove("hidden");
  els.roomIdLabel.textContent = roomId;
  els.roleLabel.textContent = role;
}

// Auto-fill room from link (?r=)
const urlParams = new URLSearchParams(location.search);
const prefillRoom = urlParams.get("r");
if (prefillRoom) {
  els.roomIdInput.value = prefillRoom;
}

els.createBtn.onclick = async () => {
  els.createInfo.textContent = "Creating...";
  const res = await fetch("/api/create-room");
  const json = await res.json();
  const { roomId, code, joinUrl } = json;
  els.createInfo.innerHTML = `
    <div>Room ID: <b>${roomId}</b></div>
    <div>Join code: <b>${code}</b></div>
    <div>Invite link: <input readonly value="${joinUrl}" style="width:100%"/></div>
    <div class="muted">Share the link + code with your friend.</div>
  `;
  // Attach creator to room
  socket.emit("createRoomAttach", { roomId, displayName: els.creatorName.value || "Owner" });
  showChat(roomId, "You are the Creator");
};

els.joinBtn.onclick = () => {
  const roomId = els.roomIdInput.value.trim();
  const code = els.codeInput.value.trim();
  if (!roomId || !code) return alert("Enter Room ID and Code.");
  socket.emit("joinRoom", {
    roomId,
    code,
    displayName: els.guestName.value || "Guest"
  });
  showChat(roomId, "You are a Guest");
};

els.copyLinkBtn.onclick = async () => {
  const roomId = els.roomIdLabel.textContent;
  const url = `${location.origin}/?r=${roomId}`;
  await navigator.clipboard.writeText(url);
  alert("Invite link copied!");
};

els.endBtn.onclick = () => {
  if (confirm("End and delete this room for everyone?")) {
    socket.emit("endRoom");
  }
};

els.leaveBtn.onclick = () => {
  socket.emit("leaveRoom");
  location.href = "/";
};

els.sendBtn.onclick = () => {
  const text = els.msgInput.value.trim();
  if (!text) return;
  socket.emit("sendMessage", { text });
  els.msgInput.value = "";
};

els.msgInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") els.sendBtn.click();
});

els.fileInput.onchange = async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  if (file.size > 8_000_000) {
    alert("File too big (max ~8 MB).");
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    socket.emit("sendDataUrl", { dataUrl: reader.result });
  };
  reader.readAsDataURL(file);
  e.target.value = "";
};

socket.on("system", (t) => appendSystem(t));
socket.on("message", (m) => appendMessage(m));
socket.on("image", (m) => appendImage(m));
socket.on("roomEnded", () => {
  appendSystem("Room ended. Returning to home...");
  setTimeout(() => (location.href = "/"), 1500);
});
socket.on("errorMsg", (t) => alert(t));
socket.on("info", (t) => appendSystem(t));