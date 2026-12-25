/** Presence over a real Socket.IO connection, against a test database. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { io as connect, Socket } from 'socket.io-client';
import type { Server } from 'socket.io';
import { loadEnv } from '../src/config/env';
import { User } from '../src/models/User';
import { createSocketServer } from '../src/realtime/socket';
import { createBoard } from '../src/services/boards';
import { createTokens } from '../src/services/tokens';

const MONGO = (process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/devplatform_test') + '_socket';

const tokens = createTokens(
  loadEnv({ MONGODB_URI: MONGO, JWT_ACCESS_SECRET: 'a', JWT_REFRESH_SECRET: 'b' })
);

let http: HttpServer;
let io: Server;
let url: string;
const clients: Socket[] = [];

before(async () => {
  assert.match(new URL(MONGO).pathname, /test/, 'Refusing to run against a non-test database');
  await mongoose.connect(MONGO, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.dropDatabase();
  http = createServer();
  ({ io } = createSocketServer(http, ['http://localhost:3000'], tokens));
  await new Promise<void>((resolve) => http.listen(0, resolve));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});

after(async () => {
  clients.forEach((c) => c.disconnect());
  await new Promise((resolve) => io.close(resolve));
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

const makeUser = (name: string) =>
  User.create({ name, email: `${name.toLowerCase()}@example.com`, password: 'password-123' });

const open = async (userId: string) => {
  const token = tokens.signAccess({ userId, email: 'x@example.com', isDemo: false });
  const socket = connect(url, { auth: { token }, transports: ['websocket'] });
  clients.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.on('connect', resolve);
    socket.on('connect_error', reject);
  });
  return socket;
};

interface Presence {
  boardId: string;
  people: Array<{ name: string }>;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 400));

describe('board presence', () => {
  it('rejects connections without a valid token', async () => {
    const socket = connect(url, { auth: { token: 'nonsense' }, transports: ['websocket'] });
    clients.push(socket);
    const error = await new Promise<Error>((resolve) => socket.on('connect_error', resolve));
    assert.equal(error.message, 'unauthorized');
  });

  it('ends in the last requested room when joins arrive back to back', async () => {
    const [ada, grace] = [await makeUser('Ada'), await makeUser('Grace')];
    const own = await createBoard(grace.id, 'Own');
    const shared = await createBoard(ada.id, 'Shared');
    await shared.updateOne({ $addToSet: { memberIds: grace._id } });

    const watcher = await open(ada.id);
    let latest: Presence | undefined;
    watcher.on('board:presence', (p: Presence) => (latest = p));
    watcher.emit('board:join', { boardId: shared.id });
    await settle();

    const guest = await open(grace.id);
    for (let i = 0; i < 5; i++) {
      guest.emit('board:join', { boardId: own.id });
      guest.emit('board:leave');
      guest.emit('board:join', { boardId: shared.id });
    }
    await settle();
    await settle();

    assert.deepEqual(latest?.people.map((p) => p.name).sort(), ['Ada', 'Grace']);
  });

  it('does not let a non-member into a room', async () => {
    const [owner, intruder] = [await makeUser('Owner'), await makeUser('Intruder')];
    const board = await createBoard(owner.id, 'Private');
    const socket = await open(intruder.id);
    let heard = false;
    socket.on('board:presence', () => (heard = true));
    socket.emit('board:join', { boardId: board.id });
    await settle();
    assert.equal(heard, false);
  });
});
