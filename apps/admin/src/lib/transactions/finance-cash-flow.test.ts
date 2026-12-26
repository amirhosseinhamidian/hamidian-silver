import { describe, expect, it } from 'vitest';
import { flowSummary, type FlowReport } from './finance-cash-flow';

describe('finance cash-flow summary', () => {
  it('counts review separately and uses exact cash in and out by day and method', () => {
    const rows: FlowReport[] = [
      {
        day: '2026-06-03',
        method: 'GATEWAY',
        incomingToman: '100000',
        outgoingToman: '2500',
        reviewCount: 0,
      },
      {
        day: '2026-06-03',
        method: 'CARD',
        incomingToman: '25000',
        outgoingToman: '0',
        reviewCount: 2,
      },
      {
        day: '2026-06-04',
        method: 'BANK',
        incomingToman: '0',
        outgoingToman: '15000',
        reviewCount: 0,
      },
      {
        day: '2026-06-05',
        method: 'UNKNOWN',
        incomingToman: '0',
        outgoingToman: '0',
        reviewCount: 1,
      },
    ];
    const result = flowSummary(rows);
    expect(result).toMatchObject({
      incoming: BigInt(125000),
      outgoing: BigInt(17500),
      net: BigInt(107500),
      review: 3,
    });
    expect([...result.days.keys()]).toEqual(['2026-06-03', '2026-06-04']);
    expect([...result.methods]).toEqual([
      ['GATEWAY', BigInt(100000)],
      ['CARD', BigInt(25000)],
    ]);
  });
});
