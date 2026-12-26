import type { Response } from "express";

type Subscriber = {
  id: string;
  res: Response;
};

class EventHub {
  private orderSubs = new Map<string, Set<Subscriber>>();
  private groupSubs = new Map<string, Set<Subscriber>>();

  subscribeOrder(orderId: string, id: string, res: Response): () => void {
    let set = this.orderSubs.get(orderId);
    if (!set) {
      set = new Set();
      this.orderSubs.set(orderId, set);
    }
    const sub = { id, res };
    set.add(sub);
    return () => {
      set?.delete(sub);
      if (set && set.size === 0) this.orderSubs.delete(orderId);
    };
  }

  emitOrder(orderId: string, event: string, payload: unknown): void {
    const set = this.orderSubs.get(orderId);
    if (!set) return;
    const chunk = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const sub of set) {
      try {
        sub.res.write(chunk);
      } catch {
        // Ignore broken sockets; cleanup fires on 'close'
      }
    }
  }

  subscribeGroup(shareCode: string, id: string, res: Response): () => void {
    let set = this.groupSubs.get(shareCode);
    if (!set) {
      set = new Set();
      this.groupSubs.set(shareCode, set);
    }
    const sub = { id, res };
    set.add(sub);
    return () => {
      set?.delete(sub);
      if (set && set.size === 0) this.groupSubs.delete(shareCode);
    };
  }

  emitGroup(shareCode: string, event: string, payload: unknown): void {
    const set = this.groupSubs.get(shareCode);
    if (!set) return;
    const chunk = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const sub of set) {
      try {
        sub.res.write(chunk);
      } catch {
        // Ignore broken sockets
      }
    }
  }
}

export const eventHub = new EventHub();
