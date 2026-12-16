import { describe, expect, it } from 'vitest';
import { definePort, PortRegistry } from './ports.js';

// The composition root wires "ports": interfaces owned by a lower module and implemented by a higher
// one, so lower modules never import higher ones (docs/spec-review.md section 3).

interface Handler {
  readonly name: string;
}
const handlerPort = definePort<Handler>('CandidateReferenceHandler');
const otherPort = definePort<{ ping(): string }>('VisitStateReader');

describe('PortRegistry', () => {
  it('returns every registered implementation in registration order', () => {
    const registry = new PortRegistry();
    registry.register(handlerPort, { name: 'INT' });
    registry.register(handlerPort, { name: 'VIS' });
    expect(registry.all(handlerPort).map((h) => h.name)).toEqual(['INT', 'VIS']);
  });

  it('returns an empty list for a port nobody implements', () => {
    expect(new PortRegistry().all(otherPort)).toEqual([]);
  });

  it('refuses to start when a required port has too few implementations', () => {
    const registry = new PortRegistry();
    registry.register(handlerPort, { name: 'INT' });
    expect(() =>
      registry.assertComplete([
        { port: handlerPort, minimum: 2 },
        { port: otherPort, minimum: 1 },
      ]),
    ).toThrowError(/CandidateReferenceHandler.*needs 2.*has 1.*VisitStateReader.*needs 1.*has 0/s);
  });

  it('accepts a complete wiring', () => {
    const registry = new PortRegistry();
    registry.register(handlerPort, { name: 'INT' });
    registry.register(handlerPort, { name: 'VIS' });
    registry.register(otherPort, { ping: () => 'pong' });
    expect(() =>
      registry.assertComplete([
        { port: handlerPort, minimum: 2 },
        { port: otherPort, minimum: 1 },
      ]),
    ).not.toThrow();
  });

  it('rejects registering the same implementation object twice', () => {
    const registry = new PortRegistry();
    const impl = { name: 'INT' };
    registry.register(handlerPort, impl);
    expect(() => registry.register(handlerPort, impl)).toThrowError(/already registered/);
  });
});
