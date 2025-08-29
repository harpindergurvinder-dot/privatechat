import express from "express";
import http from "http";
import { Server } from "socket.io";
import cors from "cors";
import { nanoid } from "nanoid";
import helmet from "helmet";

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
  },
  maxHttpBufferSize: 1e7 // ~10MB per message (for small images/gifs)
});

app.use(helmet({
  contentSecurityPolicy: false,
}));
app.use(cors());
app.use(express.static("public"));

// In-memory room store (ephemeral)
const rooms = new Map();
// Structure: roomId -> { code, ownerId, createdAt, members: Set<socketId> }

function makeCode() {
  return ("" + Math.floor(100000 + Math.random() * 900000)); // 6-digit
}

// Health check
app.get("/health", (req, res) => res.json({ ok: true }));

// Create room endpoint (returns link + code)
app.get("/api/create-room", (req, res) => {
  const roomId = nanoid(8);
  const code = makeCode();
  rooms.set(roomId, {
    code,
    ownerId: null, // will be set when the creator connects via socket
    createdAt: Date.now(),
    members: new Set()
  });
  res.json({ roomId, code, joinUrl: `${req.protocol}://${req.get("host")}/?r=${roomId}` });
});

io.on("connection", (socket) => {
  socket.data.displayName = "Anon";
  socket.data.roomId = null;
  socket.data.isOwner = false;

  socket.on("createRoomAttach", ({ roomId, displayName }) => {
    const room = rooms.get(roomId);
    if (!room) {
      socket.emit("errorMsg", "Room does not exist. Create again.");
      return;
    }
    room.ownerId = socket.id;
    socket.data.isOwner = true;
    socket.data.displayName = displayName?.slice(0,32) || "Owner";
    socket.join(roomId);
    room.members.add(socket.id);
    io.to(roomId).emit("system", `${socket.data.displayName} created the room.`);
  });

  socket.on("joinRoom", ({ roomId, code, displayName }) => {
    const room = rooms.get(roomId);
    if (!room) {
      socket.emit("errorMsg", "Room not found or already ended.");
      return;
    }
    if (room.code !== code) {
      socket.emit("errorMsg", "Invalid code.");
      return;
    }
    socket.data.roomId = roomId;
    socket.data.displayName = displayName?.slice(0,32) || "Guest";
    socket.join(roomId);
    room.members.add(socket.id);
    io.to(roomId).emit("system", `${socket.data.displayName} joined.`);
  });

  socket.on("sendMessage", ({ text, kind="text" }) => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    if (typeof text !== "string") return;
    if (text.length > 10000000) return; // guard
    io.to(roomId).emit("message", {
      from: socket.data.displayName,
      kind,
      text,
      ts: Date.now()
    });
  });

  // Image/file as data URL (kept ephemeral)
  socket.on("sendDataUrl", ({ dataUrl }) => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    if (typeof dataUrl !== "string" || dataUrl.length > 10_000_000) return;
    io.to(roomId).emit("image", {
      from: socket.data.displayName,
      dataUrl,
      ts: Date.now()
    });
  });

  socket.on("endRoom", () => {
    const roomId = socket.data.roomId || [...rooms.entries()].find(([rid, r]) => r.ownerId === socket.id)?.[0];
    if (!roomId) return;
    const room = rooms.get(roomId);
    if (!room) return;
    if (room.ownerId !== socket.id) {
      socket.emit("errorMsg", "Only the room creator can end the room.");
      return;
    }
    io.to(roomId).emit("roomEnded");
    // Disconnect all members from room
    for (const sid of room.members) {
      const s = io.sockets.sockets.get(sid);
      if (s) {
        s.leave(roomId);
        s.data.roomId = null;
        s.emit("info", "Room ended by creator.");
      }
    }
    rooms.delete(roomId); // wipe from memory
  });

  socket.on("leaveRoom", () => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const room = rooms.get(roomId);
    socket.leave(roomId);
    if (room) {
      room.members.delete(socket.id);
      io.to(roomId).emit("system", `${socket.data.displayName} left.`);
      // If owner leaves but doesn't explicitly end, keep room alive for the other user.
      if (room.members.size === 0) {
        rooms.delete(roomId); // auto-clean when empty
      }
    }
    socket.data.roomId = null;
  });

  socket.on("disconnect", () => {
    const roomId = socket.data.roomId;
    if (!roomId) return;
    const room = rooms.get(roomId);
    if (!room) return;
    room.members.delete(socket.id);
    io.to(roomId).emit("system", `${socket.data.displayName} disconnected.`);
    if (room.members.size === 0) rooms.delete(roomId);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server listening on :${PORT}`);
});