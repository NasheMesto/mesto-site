// An outbox belongs to one attempt. Late replies cannot affect its replacement.
export function createDelivery({ send, expired, retry, recovered, now = Date.now }) {
  let state = null, busy = false;
  return {
    reset(token, seq = 0) { state = token ? { token, seq, queue: [], packet: null, failures: 0, nextTry: 0 } : null; },
    enqueue(point) { state?.queue.push(point); },
    async drain(timeout = 15000) {
      const current = state, started = Date.now();
      while (state === current && current && (busy || current.packet || current.queue.length)) {
        if (Date.now() - started > timeout) throw new Error('save_pending');
        await this.flush();
        if (busy || current.packet || current.queue.length) await new Promise(resolve => setTimeout(resolve, 50));
      }
      if (state !== current) throw new Error('attempt_changed');
    },
    async flush() {
      if (busy || !state || now() < state.nextTry || (!state.packet && !state.queue.length)) return;
      const current = state;
      current.packet ||= { token: current.token, seq: current.seq + 1, points: current.queue.splice(0, 48) };
      busy = true;
      const failed = () => {
        current.failures++; current.nextTry = now() + Math.min(4000, 400 * 2 ** Math.min(4, current.failures - 1));
        retry?.();
      };
      try {
        const response = await send(current.packet);
        if (state !== current) return;
        if (response.ok) {
          current.seq = current.packet.seq; current.packet = null; current.failures = 0; current.nextTry = 0;
          recovered?.();
        } else if (response.status === 403) {
          state = null; expired?.(current.token);
        } else if (response.status === 409) {
          const data = await response.json();
          if (state !== current) return;
          if (Number.isSafeInteger(data.expected) && data.expected > 0) current.packet.seq = data.expected;
          failed();
        } else failed();
      } catch {
        if (state === current) failed();
      } finally { busy = false; }
    },
  };
}
