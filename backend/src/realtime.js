/**
 * Live sync between every client on the network.
 *
 * The web app in a browser and the Expo app on a phone are the same citizen
 * here: both hold a session token, both join a private room named after their
 * user id, and both receive the same events. That is what makes "whatever
 * happens in the app updates in the web app too" true rather than aspirational.
 */
import { Server } from "socket.io";
import { userForToken } from "./auth.js";

let io = null;

export function attachRealtime(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: true, credentials: true },
    // Phones drop off Wi-Fi constantly; a longer window avoids churn.
    pingTimeout: 30000,
  });

  io.use((socket, next) => {
    const bearer = socket.handshake.auth?.token ?? socket.handshake.query?.token;
    const user = userForToken(bearer);
    if (!user) return next(new Error("unauthorised"));
    socket.data.userId = user.id;
    next();
  });

  io.on("connection", (socket) => {
    const { userId } = socket.data;
    socket.join(`user:${userId}`);
    socket.join("everyone");

    socket.on("conversation:join", (conversationId) => {
      if (typeof conversationId === "string") socket.join(`conv:${conversationId}`);
    });
    socket.on("conversation:leave", (conversationId) => {
      if (typeof conversationId === "string") socket.leave(`conv:${conversationId}`);
    });
    socket.on("typing", ({ conversationId, typing }) => {
      if (typeof conversationId !== "string") return;
      socket.to(`conv:${conversationId}`).emit("typing", { conversationId, userId, typing: !!typing });
    });
  });

  return io;
}

/** Push to one person, wherever they are signed in (phone and browser at once). */
export function toUser(userId, event, payload) {
  io?.to(`user:${userId}`).emit(event, payload);
}

export function toUsers(userIds, event, payload) {
  for (const userId of new Set(userIds.filter(Boolean))) toUser(userId, event, payload);
}

export function toConversation(conversationId, event, payload) {
  io?.to(`conv:${conversationId}`).emit(event, payload);
}

/** Everyone online — used for new tasks, which clients then filter by radius. */
export function toEveryone(event, payload) {
  io?.to("everyone").emit(event, payload);
}

export const onlineCount = () => io?.engine?.clientsCount ?? 0;
