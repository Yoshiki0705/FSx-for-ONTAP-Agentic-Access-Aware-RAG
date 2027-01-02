/**
 * The shipped inline filter (`filterByPermissions` in lib/rag-pipeline/sid-filter.ts) must never
 * hand a document body to a user who does not hold one of the document's SIDs.
 *
 * `sid-filter.test.ts` checks a re-declared copy of `checkSIDAccess`, so it cannot fail when the
 * shipped code leaks. Here the real function runs against a document whose body is a unique
 * sentinel, and the sentinel must be absent everywhere in the output for an unauthorized user.
 * Documented in issue #238, item 4.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { marshall } from '@aws-sdk/util-dynamodb';

const SENTINEL = 'SENTINEL-SECRET-BODY-7f3a9c1e';
const SECRET_SID = 'S-1-5-21-111-222-333-512';
const OTHER_SID = 'S-1-5-21-111-222-333-1001';

// userId -> record stored in the user-access table; a missing key means "no record".
const userAccess = new Map<string, Record<string, unknown>>();
let failRead = false;

vi.mock('@aws-sdk/client-dynamodb', () => {
  class GetItemCommand {
    constructor(public input: { TableName: string; Key: { userId: { S: string } } }) {}
  }
  class DynamoDBClient {
    async send(cmd: GetItemCommand) {
      if (failRead) throw new Error('simulated DynamoDB failure');
      const rec = userAccess.get(cmd.input.Key.userId.S);
      return rec ? { Item: marshall(rec) } : {};
    }
  }
  return { DynamoDBClient, GetItemCommand };
});

function doc(sids: string[] | string | undefined) {
  return {
    content: SENTINEL,
    s3Uri: 's3://ap-alias/restricted/secret.txt',
    score: 0.9,
    metadata: sids === undefined ? {} : { allowed_group_sids: sids },
  };
}

async function run(userId: string, docs: ReturnType<typeof doc>[]) {
  const { filterByPermissions } = await import('@/lib/rag-pipeline/sid-filter');
  return filterByPermissions(userId, docs);
}

describe('filterByPermissions never returns a body the user may not read', () => {
  beforeEach(() => {
    userAccess.clear();
    failRead = false;
    process.env.USER_ACCESS_TABLE_NAME = 'user-access';
    delete process.env.PERMISSION_FILTER_LAMBDA_ARN;
  });

  it('withholds the sentinel from a user who holds none of the document SIDs', async () => {
    userAccess.set('alice', { userId: 'alice', userSID: OTHER_SID, groupSIDs: ['S-1-1-0'] });
    const r = await run('alice', [doc([SECRET_SID])]);
    expect(r.allowed).toHaveLength(0);
    expect(JSON.stringify(r)).not.toContain(SENTINEL);
  });

  it('returns the sentinel to a user who holds one of the SIDs', async () => {
    userAccess.set('bob', { userId: 'bob', userSID: OTHER_SID, groupSIDs: [SECRET_SID] });
    const r = await run('bob', [doc([SECRET_SID])]);
    expect(r.allowed).toHaveLength(1);
    expect(r.allowed[0].content).toBe(SENTINEL);
  });

  it('follows a group being added and then removed', async () => {
    userAccess.set('carol', { userId: 'carol', userSID: OTHER_SID, groupSIDs: [] });
    expect(JSON.stringify(await run('carol', [doc([SECRET_SID])]))).not.toContain(SENTINEL);
    userAccess.set('carol', { userId: 'carol', userSID: OTHER_SID, groupSIDs: [SECRET_SID] });
    expect(JSON.stringify(await run('carol', [doc([SECRET_SID])]))).toContain(SENTINEL);
    userAccess.set('carol', { userId: 'carol', userSID: OTHER_SID, groupSIDs: [] });
    expect(JSON.stringify(await run('carol', [doc([SECRET_SID])]))).not.toContain(SENTINEL);
  });

  it('denies everything when the user has no record (Fail-Closed)', async () => {
    const r = await run('nobody', [doc([SECRET_SID]), doc(['S-1-1-0'])]);
    expect(r.allowed).toHaveLength(0);
    expect(r.filterLog.filterMethod).toBe('DENY_ALL');
    expect(JSON.stringify(r)).not.toContain(SENTINEL);
  });

  it('denies everything when the user-access read fails (Fail-Closed)', async () => {
    failRead = true;
    const r = await run('alice', [doc(['S-1-1-0'])]);
    expect(r.allowed).toHaveLength(0);
    expect(JSON.stringify(r)).not.toContain(SENTINEL);
  });

  it('denies a document that has no usable SID metadata', async () => {
    userAccess.set('alice', { userId: 'alice', userSID: OTHER_SID, groupSIDs: ['S-1-1-0'] });
    for (const d of [doc(undefined), doc([]), doc('')]) {
      const r = await run('alice', [d]);
      expect(r.allowed).toHaveLength(0);
      expect(JSON.stringify(r)).not.toContain(SENTINEL);
    }
  });

  it('does not let a user match a SID that only appears inside another SID', async () => {
    userAccess.set('dave', { userId: 'dave', userSID: 'S-1-5-21-111-222-333-51', groupSIDs: [] });
    const r = await run('dave', [doc([SECRET_SID])]);
    expect(JSON.stringify(r)).not.toContain(SENTINEL);
  });
});
