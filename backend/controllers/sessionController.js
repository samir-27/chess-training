import { createAnonymousSession } from '../services/sessionToken.js';

export async function createSession(_req, res) {
  const { session, token } = await createAnonymousSession();
  return res.status(201).json({
    token,
    session: {
      id: String(session._id),
      expiresAt: session.expiresAt
    }
  });
}
