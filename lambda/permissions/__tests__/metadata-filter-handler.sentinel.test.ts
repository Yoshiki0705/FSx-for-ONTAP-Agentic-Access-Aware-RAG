/**
 * The Lambda filter path (`handler` in metadata-filter-handler.ts) must never return a document
 * body to a user who holds none of the document's SIDs.
 *
 * The handler had no test of its own, and `sid-filter.test.ts` on the web-app side checks a
 * re-declared copy. Here the real handler runs against a document whose body is a unique
 * sentinel; for an unauthorized user the sentinel must be absent from the whole response.
 * Documented in issue #238, item 4.
 */
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBClient, GetItemCommand, PutItemCommand } from '@aws-sdk/client-dynamodb';
import { marshall } from '@aws-sdk/util-dynamodb';
import { handler } from '../metadata-filter-handler';

const SENTINEL = 'SENTINEL-SECRET-BODY-7f3a9c1e';
const SECRET_SID = 'S-1-5-21-111-222-333-512';
const OTHER_SID = 'S-1-5-21-111-222-333-1001';

const ddb = mockClient(DynamoDBClient);

/** user-access rows by userId; cache rows by cacheKey. */
let users: Record<string, Record<string, unknown>> = {};
let cache: Record<string, Record<string, unknown>> = {};
let failUserRead = false;

beforeEach(() => {
  ddb.reset();
  users = {};
  cache = {};
  failUserRead = false;
  ddb.on(GetItemCommand).callsFake((input) => {
    const key = input.Key as Record<string, { S: string }>;
    if (input.TableName === 'user-access') {
      if (failUserRead) throw new Error('simulated DynamoDB failure');
      const rec = users[key.userId.S];
      return rec ? { Item: marshall(rec) } : {};
    }
    const row = cache[key.cacheKey.S];
    return row ? { Item: marshall(row) } : {};
  });
  ddb.on(PutItemCommand).resolves({});
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

function doc(sids: unknown, name = 'secret.txt') {
  return {
    content: SENTINEL,
    s3Uri: `s3://ap-alias/restricted/${name}`,
    score: 0.9,
    metadata: sids === undefined ? {} : { allowed_group_sids: sids },
  };
}

describe('Lambda filter handler never returns a body the user may not read', () => {
  it('withholds the sentinel from a user who holds none of the document SIDs', async () => {
    users.alice = { userId: 'alice', userSID: OTHER_SID, groupSIDs: ['S-1-1-0'] };
    const r = await handler({ userId: 'alice', retrievalResults: [doc([SECRET_SID])] });
    expect(r.allowed).toHaveLength(0);
    expect(r.deniedDocuments).toBe(1);
    expect(JSON.stringify(r)).not.toContain(SENTINEL);
  });

  it('returns the sentinel to a user who holds one of the SIDs', async () => {
    users.bob = { userId: 'bob', userSID: OTHER_SID, groupSIDs: [SECRET_SID] };
    const r = await handler({ userId: 'bob', retrievalResults: [doc([SECRET_SID])] });
    expect(r.allowed).toHaveLength(1);
    expect(r.allowed[0].content).toBe(SENTINEL);
  });

  it('follows a group being added and then removed', async () => {
    const ask = () => handler({ userId: 'carol', retrievalResults: [doc([SECRET_SID])] });
    users.carol = { userId: 'carol', userSID: OTHER_SID, groupSIDs: [] };
    expect(JSON.stringify(await ask())).not.toContain(SENTINEL);
    users.carol = { userId: 'carol', userSID: OTHER_SID, groupSIDs: [SECRET_SID] };
    expect(JSON.stringify(await ask())).toContain(SENTINEL);
    users.carol = { userId: 'carol', userSID: OTHER_SID, groupSIDs: [] };
    expect(JSON.stringify(await ask())).not.toContain(SENTINEL);
  });

  it('handles the quoted SIDs that S3 Vectors returns', async () => {
    users.bob = { userId: 'bob', userSID: OTHER_SID, groupSIDs: [SECRET_SID] };
    users.alice = { userId: 'alice', userSID: OTHER_SID, groupSIDs: [] };
    const quoted = doc([`"${SECRET_SID}"`]);
    expect(JSON.stringify(await handler({ userId: 'bob', retrievalResults: [quoted] }))).toContain(SENTINEL);
    expect(JSON.stringify(await handler({ userId: 'alice', retrievalResults: [quoted] }))).not.toContain(SENTINEL);
  });

  it('denies everything when the user has no record (Fail-Closed)', async () => {
    const r = await handler({ userId: 'nobody', retrievalResults: [doc([SECRET_SID]), doc(['S-1-1-0'], 'b.txt')] });
    expect(r.filterMethod).toBe('DENY_ALL_FALLBACK');
    expect(r.allowed).toHaveLength(0);
    expect(JSON.stringify(r)).not.toContain(SENTINEL);
  });

  it('denies everything when the user has no SID, UID or GID', async () => {
    users.empty = { userId: 'empty' };
    const r = await handler({ userId: 'empty', retrievalResults: [doc(['S-1-1-0'])] });
    expect(r.filterMethod).toBe('DENY_ALL_FALLBACK');
    expect(JSON.stringify(r)).not.toContain(SENTINEL);
  });

  it('denies everything when the user-access read fails (Fail-Closed)', async () => {
    failUserRead = true;
    const r = await handler({ userId: 'alice', retrievalResults: [doc(['S-1-1-0'])] });
    expect(r.allowed).toHaveLength(0);
    expect(JSON.stringify(r)).not.toContain(SENTINEL);
  });

  it('denies a document with no usable SID metadata', async () => {
    users.alice = { userId: 'alice', userSID: OTHER_SID, groupSIDs: ['S-1-1-0'] };
    for (const d of [doc(undefined), doc([]), doc('')]) {
      const r = await handler({ userId: 'alice', retrievalResults: [d] });
      expect(r.allowed).toHaveLength(0);
      expect(JSON.stringify(r)).not.toContain(SENTINEL);
    }
  });

  it('ignores an expired cache entry that still says "allowed"', async () => {
    users.alice = { userId: 'alice', userSID: OTHER_SID, groupSIDs: [] };
    cache['alice:secret.txt'] = {
      cacheKey: 'alice:secret.txt', allowed: true, ttl: Math.floor(Date.now() / 1000) - 60,
    };
    const r = await handler({ userId: 'alice', retrievalResults: [doc([SECRET_SID])] });
    expect(JSON.stringify(r)).not.toContain(SENTINEL);
  });

  it('writes a cache entry that expires in 5 minutes', async () => {
    users.alice = { userId: 'alice', userSID: OTHER_SID, groupSIDs: [] };
    const before = Math.floor(Date.now() / 1000);
    await handler({ userId: 'alice', retrievalResults: [doc([SECRET_SID])] });
    const puts = ddb.commandCalls(PutItemCommand);
    expect(puts).toHaveLength(1);
    const item = puts[0].args[0].input.Item as Record<string, { N?: string; BOOL?: boolean }>;
    expect(item.allowed.BOOL).toBe(false);
    expect(Number(item.ttl.N) - before).toBeGreaterThanOrEqual(299);
    expect(Number(item.ttl.N) - before).toBeLessThanOrEqual(302);
  });
});
