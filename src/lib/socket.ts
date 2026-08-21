/**
 * The live wire to the server.
 *
 * One socket per signed-in session, shared by every page. When the phone app
 * approves a milestone or sends a message, the events below are what make this
 * browser redraw without anybody hitting refresh.
 */
import { io, type Socket } from "socket.io-client";
import { API_ORIGIN } from "./config";

export type ServerEvent =
  | "task:new"
  | "task:update"
  | "task:removed"
  | "application:new"
  | "application:update"
  | "conversation:new"
  | "message:new"
  | "typing"
  | "verification:submitted"
  | "verification:decided"
  | "report:new"
  | "user:update"
  | "account:banned"
  | "presence:moved";

let socket: Socket | null = null;

export function connectSocket(token: string): Socket {
  if (socket?.connected && socket.auth && (socket.auth as { token?: string }).token === token) {
    return socket;
  }
  socket?.disconnect();

  socket = io(API_ORIGIN, {
    auth: { token },
    transports: ["websocket", "polling"],
    reconnectionDelay: 800,
    reconnectionDelayMax: 4000,
  });

  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}

export const getSocket = () => socket;

/** Subscribe and get an unsubscribe back — safe to call from an effect. */
export function on<T = unknown>(event: ServerEvent | "connect" | "disconnect", handler: (payload: T) => void) {
  socket?.on(event, handler as (...args: unknown[]) => void);
  return () => {
    socket?.off(event, handler as (...args: unknown[]) => void);
  };
}

export const emit = (event: string, payload?: unknown) => socket?.emit(event, payload);
