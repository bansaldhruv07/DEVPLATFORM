import mongoose from 'mongoose';
import { z } from 'zod';
import { badRequest, notFound } from './errors';

/** Validate untrusted input against a schema, turning failures into a 400. */
export const parse = <T extends z.ZodType>(schema: T, input: unknown): z.infer<T> => {
  const result = schema.safeParse(input ?? {});

  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue.path.join('.');
    throw badRequest(field ? `${field}: ${issue.message}` : issue.message);
  }

  return result.data;
};

/** An id that is not a valid ObjectId cannot exist, so it is simply "not found". */
export const objectId = (value: unknown): string => {
  if (typeof value !== 'string' || !mongoose.isValidObjectId(value)) {
    throw notFound();
  }
  return value;
};
