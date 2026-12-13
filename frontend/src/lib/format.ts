const USD = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

export function formatUsd(cents: number): string {
  return USD.format(cents / 100);
}

export function tierDisplayName(name: string): string {
  switch (name) {
    case 'VIP':
      return 'VIP';
    case 'FRONT_ROW':
      return 'Front Row';
    case 'GA':
      return 'General Admission';
    default:
      return name;
  }
}
