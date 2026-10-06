import { describe, it, expect } from 'vitest';
import {
  createSession,
  getSession,
  expireSession,
  findSessionByHostToken,
  claimSession,
  approveSession,
  denySession,
} from './sessions';

describe('Signaling sessions module', () => {
  it('creates and manages session lifecycles', () => {
    const session = createSession('fake_hash_12345', 'MacBook Pro');

    expect(session.id).toBeDefined();
    expect(session.hostToken).toBeDefined();
    expect(session.state).toBe('created');
    expect(session.hostDeviceName).toBe('MacBook Pro');

    // Retrieve by ID
    const retrieved = getSession(session.id);
    expect(retrieved).toBe(session);

    // Retrieve by host token
    expect(findSessionByHostToken(session.hostToken)).toBe(session);
    expect(findSessionByHostToken('wrong_token')).toBeUndefined();

    // Claim
    claimSession(session, 'Pixel 9');
    expect(session.state).toBe('claimed');
    expect(session.guestDeviceName).toBe('Pixel 9');

    // Approve
    approveSession(session);
    expect(session.state).toBe('approved');

    // Deny
    denySession(session);
    expect(session.state).toBe('denied');

    // Expire session
    expireSession(session.id);
    expect(getSession(session.id)).toBeUndefined();
  });
});
