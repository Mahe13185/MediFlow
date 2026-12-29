import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusBadge } from '@/components/shared/status-badge';

describe('StatusBadge', () => {
  it('renders readable healthcare status labels', () => {
    render(
      <div>
        <StatusBadge status="confirmed" />
        <StatusBadge status="cancelled" />
        <StatusBadge status="rescheduled" />
      </div>,
    );

    expect(screen.getByText('Confirmed')).toBeInTheDocument();
    expect(screen.getByText('Cancelled')).toBeInTheDocument();
    expect(screen.getByText('Rescheduled')).toBeInTheDocument();
  });
});
