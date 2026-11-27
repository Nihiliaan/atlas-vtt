import { describe, expect, it, vi } from 'vitest';
import { LANDED_CAPABILITIES } from '../../src/api/capabilities';
import { tableLogApi } from '../../src/api/tableLog';
import { DisposerSet } from '../../src/api/disposers';
import type { ViewTracker } from '../../src/api/viewTracker';

describe('tableLog API', () => {
  it('registers tableLog in LANDED_CAPABILITIES', () => {
    expect(LANDED_CAPABILITIES).toContain('tableLog');
  });

  it('creates a GM host and client state that synchronize chat and rolls', async () => {
    const disposers = new DisposerSet();
    const sent: Array<{ body: unknown; to?: string }> = [];
    const changed = vi.fn();
    const api = tableLogApi({} as never, { disposers }, { view: () => null } as unknown as ViewTracker);

    const host = api.createHost({
      send: (body, to) => sent.push({ body, ...(to !== undefined ? { to } : {}) }),
      nameOf: (id) => (id === 'p1' ? 'Alice' : null),
      changed,
    });
    const client = api.createClientState(() => 'p1');

    host.joined({ id: 'p1', name: 'Alice' });
    const refusal = await host.say({ text: 'Hello table!' });
    expect(refusal).toBeNull();
    expect(changed).toHaveBeenCalled();

    const broadcast = sent.find((m) => typeof m.body === 'object' && m.body !== null && (m.body as { t?: string }).t === 'log-entry');
    expect(broadcast).toBeDefined();
    client.receive(broadcast!.body);
    expect(client.snapshot().entries.some((e) => e.kind === 'chat' && e.text === 'Hello table!')).toBe(true);

    disposers.disposeAll();
  });
});
