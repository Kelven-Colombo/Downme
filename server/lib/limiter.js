// Tiny async semaphore: at most `max` holders at a time, others wait in order.
import { ProcessError } from './proc.js';

export class Limiter {
  constructor(max) {
    this.max = max;
    this.active = 0;
    this.waiting = [];
  }

  acquire(signal) {
    if (signal?.aborted) return Promise.reject(new ProcessError('Cancelado', { canceled: true }));
    if (this.active < this.max) {
      this.active++;
      return Promise.resolve(this.makeRelease());
    }
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject };
      const onAbort = () => {
        this.waiting = this.waiting.filter((e) => e !== entry);
        reject(new ProcessError('Cancelado', { canceled: true }));
      };
      entry.cleanup = () => signal?.removeEventListener('abort', onAbort);
      signal?.addEventListener('abort', onAbort, { once: true });
      this.waiting.push(entry);
    });
  }

  makeRelease() {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const next = this.waiting.shift();
      if (next) {
        next.cleanup?.();
        next.resolve(this.makeRelease());
      } else {
        this.active--;
      }
    };
  }
}
