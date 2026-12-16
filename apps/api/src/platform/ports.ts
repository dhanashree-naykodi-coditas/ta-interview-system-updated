/**
 * Ports: interfaces a lower-wave module defines and a higher-wave module implements, wired once in
 * the composition root. They let the lower module call "up" without importing the higher one, so
 * the module dependency graph stays acyclic (docs/spec-review.md section 3, ADR-0002).
 */

declare const portBrand: unique symbol;

/** A typed key for a port. The type parameter is the interface implementations must satisfy. */
export interface PortKey<T> {
  readonly name: string;
  readonly [portBrand]?: T;
}

export function definePort<T>(name: string): PortKey<T> {
  return { name };
}

export interface PortRequirement {
  readonly port: PortKey<unknown>;
  readonly minimum: number;
}

export class PortRegistry {
  private readonly implementations = new Map<string, unknown[]>();

  register<T>(port: PortKey<T>, implementation: T): void {
    const list = this.implementations.get(port.name) ?? [];
    if (list.includes(implementation)) {
      throw new Error(`Port ${port.name}: this implementation is already registered`);
    }
    list.push(implementation);
    this.implementations.set(port.name, list);
  }

  all<T>(port: PortKey<T>): readonly T[] {
    return (this.implementations.get(port.name) ?? []) as T[];
  }

  /** Called once at start-up: a port with too few implementations is a wiring bug, so refuse to start. */
  assertComplete(requirements: readonly PortRequirement[]): void {
    const problems = requirements
      .map(({ port, minimum }) => ({ name: port.name, minimum, has: this.all(port).length }))
      .filter(({ minimum, has }) => has < minimum)
      .map(({ name, minimum, has }) => `${name} needs ${minimum} implementation(s) but has ${has}`);
    if (problems.length > 0) {
      throw new Error(`Incomplete port wiring: ${problems.join('; ')}`);
    }
  }
}
