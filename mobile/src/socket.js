/**
 * The phone's live wire to the laptop.
 *
 * Identical event names to the web client, which is the point: a milestone
 * approved in a browser reaches this app the same instant, and vice versa.
 */
import { io } from "socket.io-client";
import { getOrigin } from "./api";

let socket = null;

export function connectSocket(token) {
  disconnectSocket();
  socket = io(getOrigin(), {
    auth: { token },
    transports: ["websocket"],
    reconnectionDelay: 800,
    reconnectionDelayMax: 5000,
  });
  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}

export function on(event, handler) {
  socket?.on(event, handler);
  return () => socket?.off(event, handler);
}

export const emit = (event, payload) => socket?.emit(event, payload);
export const getSocket = () => socket;
