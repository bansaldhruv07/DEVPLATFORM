import mongoose from 'mongoose';
import logger from './logger';

export const connectDatabase = async (uri: string, dbName?: string): Promise<void> => {
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));

  await mongoose.connect(uri, {
    ...(dbName ? { dbName } : {}),
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 8000,
    socketTimeoutMS: 45000,
  });

  logger.info('MongoDB connected', { database: mongoose.connection.name });
};

export const isDatabaseConnected = (): boolean => mongoose.connection.readyState === 1;
