import { createHmac, timingSafeEqual } from 'node:crypto';

function getSecret() {
  const secret = process.env.GENERATION_TICKET_SECRET;
  if (!secret || secret.length < 32) throw new Error('GENERATION_TICKET_SECRET must contain at least 32 characters.');
  return secret;
}

export function createGenerationTicket({ generationId, userId }) {
  const payload = { generation_id: generationId, user_id: userId, expires_at: Math.floor(Date.now() / 1000) + 1800 };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', getSecret()).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifyGenerationTicket(ticket) {
  if (typeof ticket !== 'string' || ticket.length > 2048) return null;
  const parts = ticket.split('.');
  if (parts.length !== 2) return null;
  const [encoded, suppliedSignature] = parts;
  const expected = createHmac('sha256', getSecret()).update(encoded).digest();
  let actual;
  try { actual = Buffer.from(suppliedSignature, 'base64url'); } catch { return null; }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload.generation_id || !payload.user_id) return null;
    if (!Number.isInteger(payload.expires_at) || payload.expires_at < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}
