import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { QuantitySelector } from './QuantitySelector';

function Harness({ max, start = 0 }: { max: number; start?: number }): JSX.Element {
  const [v, setV] = useState(start);
  return <QuantitySelector tierLabel="VIP" value={v} max={max} onChange={setV} />;
}

describe('QuantitySelector caps', () => {
  it('+ stops at max; − stops at 0; both disabled at their bounds', async () => {
    const user = userEvent.setup();
    render(<Harness max={3} />);

    const minus = screen.getByRole('button', { name: /remove one vip/i });
    const plus = screen.getByRole('button', { name: /add one vip/i });

    expect(minus).toBeDisabled();

    await user.click(plus);
    await user.click(plus);
    await user.click(plus);
    expect(screen.getByLabelText(/vip quantity: 3/i)).toHaveTextContent('3');
    expect(plus).toBeDisabled();

    await user.click(plus);
    expect(screen.getByLabelText(/vip quantity: 3/i)).toHaveTextContent('3');

    await user.click(minus);
    await user.click(minus);
    await user.click(minus);
    expect(screen.getByLabelText(/vip quantity: 0/i)).toHaveTextContent('0');
    expect(minus).toBeDisabled();
  });

  it('respects a max of 0 (sold out) by disabling + from the start', () => {
    render(<Harness max={0} />);
    const plus = screen.getByRole('button', { name: /add one vip/i });
    expect(plus).toBeDisabled();
  });
});
