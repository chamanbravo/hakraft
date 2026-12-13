import { MinusIcon, PlusIcon } from './icons';

interface QuantitySelectorProps {
  value: number;
  min?: number;
  max: number;
  onChange: (next: number) => void;
  disabled?: boolean;
  tierLabel: string;
}

export function QuantitySelector({
  value,
  min = 0,
  max,
  onChange,
  disabled = false,
  tierLabel,
}: QuantitySelectorProps): JSX.Element {
  const clamp = (n: number): number => Math.max(min, Math.min(max, n));
  const decDisabled = disabled || value <= min;
  const incDisabled = disabled || value >= max;

  return (
    <div
      role="group"
      aria-label={`${tierLabel} quantity`}
      className="inline-flex items-stretch overflow-hidden rounded-control border border-controlBorder bg-white"
    >
      <StepperButton
        label={`Remove one ${tierLabel} ticket`}
        onClick={() => onChange(clamp(value - 1))}
        disabled={decDisabled}
      >
        <MinusIcon />
      </StepperButton>
      <span
        aria-live="polite"
        aria-atomic="true"
        aria-label={`${tierLabel} quantity: ${value}`}
        className="flex h-12 w-12 items-center justify-center border-x border-controlBorder text-base font-semibold tabular-nums text-ink"
      >
        {value}
      </span>
      <StepperButton
        label={`Add one ${tierLabel} ticket`}
        onClick={() => onChange(clamp(value + 1))}
        disabled={incDisabled}
      >
        <PlusIcon />
      </StepperButton>
    </div>
  );
}

function StepperButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={[
        'flex h-12 w-12 items-center justify-center text-ink',
        'hover:bg-tagMutedBg',
        'disabled:cursor-not-allowed disabled:bg-disabledFill disabled:text-disabledText disabled:hover:bg-disabledFill',
      ].join(' ')}
    >
      {children}
    </button>
  );
}
