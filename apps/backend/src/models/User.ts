import { Schema, model, InferSchemaType, HydratedDocument } from 'mongoose';
import bcrypt from 'bcryptjs';

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false }, // never returned by default
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 50 },
    /** Incremented on logout, which invalidates every refresh token issued before it. */
    tokenVersion: { type: Number, default: 0 },
    isDemo: { type: Boolean, default: false },
    /** True once the person has shown that the address is theirs. */
    emailVerified: { type: Boolean, default: false },
    /** False for accounts created through GitHub, which have no password of their own. */
    hasPassword: { type: Boolean, default: true },
    github: {
      id: { type: Number },
      login: { type: String },
      // Encrypted, and never loaded unless asked for.
      accessToken: { type: String, select: false },
      refreshToken: { type: String, select: false },
      expiresAt: { type: Date },
    },
    /** Kinds of notification the person has turned off. */
    mutedNotifications: [{ type: String }],
    /** Only set on demo accounts. MongoDB's TTL monitor deletes them after this time. */
    expiresAt: { type: Date },
  },
  { timestamps: true }
);

userSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
userSchema.index({ 'github.id': 1 }, { unique: true, sparse: true });

userSchema.pre('save', async function () {
  if (this.isModified('password')) {
    this.password = await bcrypt.hash(this.password, 10);
  }
});

export type UserDoc = HydratedDocument<InferSchemaType<typeof userSchema>>;

export const User = model('User', userSchema);
