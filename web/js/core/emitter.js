// A tiny synchronous event emitter.

export class Emitter {
  #handlers = new Set();

  /** Adds `handler` and returns its unsubscribe function. */
  on(handler) {
    this.#handlers.add(handler);
    return () => this.#handlers.delete(handler);
  }

  emit(...args) {
    // An earlier listener can unmount the screen owning a later one.
    for (const handler of [...this.#handlers]) if (this.#handlers.has(handler)) handler(...args);
  }
}
