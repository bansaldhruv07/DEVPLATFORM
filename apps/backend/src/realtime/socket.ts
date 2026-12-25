import type { Server as HttpServer } from 'node:http';
import { Server, Socket } from 'socket.io';
import { z } from 'zod';
import logger from '../config/logger';
import { Board } from '../models/Board';
import { User } from '../models/User';
import type { Tokens } from '../services/tokens';
import type { Realtime } from './events';

const boardRoom = (id: string) => `board:${id}`;
const userRoom = (id: string) => `user:${id}`;

const idSchema = z.string().regex(/^[a-f0-9]{24}$/i);

interface SocketData {
  userId: string;
  name: string;
  boardId?: string;
  /** Viewers may watch a board but not signal changes to it. */
  canEdit?: boolean;
}

/**
 * Socket.IO carries presence and pushes changes the server has already saved.
 * Clients cannot broadcast task changes themselves, so they cannot forge them.
 */
export const createSocketServer = (
  httpServer: HttpServer,
  origins: string[],
  tokens: Tokens
): { io: Server; realtime: Realtime } => {
  const io = new Server(httpServer, { cors: { origin: origins, credentials: true } });

  io.use(async (socket, next) => {
    try {
      const { userId } = tokens.verifyAccess(String(socket.handshake.auth.token ?? ''));
      const user = await User.findById(userId).select('name');
      if (!user) throw new Error('Unknown user');
      socket.data = { userId, name: user.name } satisfies SocketData;
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  const publishPresence = async (boardId: string) => {
    const sockets = await io.in(boardRoom(boardId)).fetchSockets();
    // One entry per person, even if they have several tabs open.
    const people = new Map(
      sockets.map((s) => [(s.data as SocketData).userId, (s.data as SocketData).name])
    );
    io.to(boardRoom(boardId)).emit('board:presence', {
      boardId,
      people: [...people].map(([userId, name]) => ({ userId, name })),
    });
  };

  const leaveBoard = async (socket: Socket) => {
    const { boardId } = socket.data as SocketData;
    if (!boardId) return;
    socket.data.boardId = undefined;
    await socket.leave(boardRoom(boardId));
    await publishPresence(boardId);
  };

  io.on('connection', (socket) => {
    const data = socket.data as SocketData;
    void socket.join(userRoom(data.userId));

    // Joining waits on the database, so room changes are run strictly one after
    // another. Otherwise a slow earlier join could finish last and win.
    let roomChanges = Promise.resolve();
    const inOrder = (change: () => Promise<void>) => {
      roomChanges = roomChanges.then(change).catch((error: Error) => {
        logger.warn('Board room change failed', { error: error.message });
      });
    };

    socket.on('board:join', (payload: unknown) =>
      inOrder(async () => {
        const boardId = idSchema.parse((payload as { boardId?: unknown })?.boardId);
        const board = await Board.findOne({ _id: boardId, memberIds: data.userId }).select(
          'viewerIds'
        );
        if (!board || !socket.connected) return;

        await leaveBoard(socket);
        data.boardId = boardId;
        data.canEdit = !board.viewerIds.some((id) => String(id) === data.userId);
        await socket.join(boardRoom(boardId));
        await publishPresence(boardId);
      })
    );

    socket.on('board:leave', () => inOrder(() => leaveBoard(socket)));

    // "Someone is moving this card" is momentary UI state, relayed only within the room.
    socket.on('task:dragging', (payload: unknown) => {
      const taskId = idSchema.nullable().safeParse((payload as { taskId?: unknown })?.taskId);
      if (!data.boardId || !data.canEdit || !taskId.success) return;
      socket.to(boardRoom(data.boardId)).emit('task:dragging', {
        taskId: taskId.data,
        userId: data.userId,
        name: data.name,
      });
    });

    socket.on('disconnect', () => {
      if (data.boardId) void publishPresence(data.boardId);
    });
  });

  const realtime: Realtime = {
    toBoard: (boardId, event, payload, exceptSocketId) => {
      const target = io.to(boardRoom(boardId));
      (exceptSocketId ? target.except(exceptSocketId) : target).emit(event, payload);
    },
    toUser: (userId, event, payload) => {
      io.to(userRoom(userId)).emit(event, payload);
    },
    disconnectUser: (userId) => {
      io.in(userRoom(userId)).disconnectSockets(true);
    },
    removeFromBoard: (boardId, userId) => {
      io.to(userRoom(userId)).emit('board:access_changed', { boardId });
      // Single-instance: the sockets are local, so their state can be reset here.
      for (const socket of io.sockets.sockets.values()) {
        const data = socket.data as SocketData;
        if (data.userId === userId && data.boardId === boardId) void leaveBoard(socket);
      }
    },
    closeBoard: (boardId) => {
      io.to(boardRoom(boardId)).emit('board:removed', { boardId });
      io.in(boardRoom(boardId)).socketsLeave(boardRoom(boardId));
    },
  };

  return { io, realtime };
};
