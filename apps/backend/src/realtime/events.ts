/** Server-to-client messages. Services publish through this, never through Socket.IO directly. */
export interface Realtime {
  /** Send to everyone viewing a board, optionally skipping the client that caused the change. */
  toBoard(boardId: string, event: string, payload: unknown, exceptSocketId?: string): void;
  toUser(userId: string, event: string, payload: unknown): void;
  disconnectUser(userId: string): void;
  /** Take one person out of a board's live room, after their access changes. */
  removeFromBoard(boardId: string, userId: string): void;
  /** Tell everyone viewing a board that it is gone. */
  closeBoard(boardId: string): void;
}

export const silentRealtime: Realtime = {
  toBoard: () => {},
  toUser: () => {},
  disconnectUser: () => {},
  removeFromBoard: () => {},
  closeBoard: () => {},
};
