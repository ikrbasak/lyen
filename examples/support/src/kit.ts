import { createKit } from '@lyen/core';

export type Order = { readonly id: string; readonly user: string; readonly total: number };

export type Deps = {
  orders: Map<string, Order>;
  bank: { refund(order: string, total: number): Promise<void> };
  session: { user: string };
};

export const { agent, start, tool } = createKit<Deps>();
