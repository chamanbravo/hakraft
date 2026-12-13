interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  name: string;
  legend: string;
  value: T;
  options: ReadonlyArray<SegmentOption<T>>;
  onChange: (next: T) => void;
  disabled?: boolean;
}

export function SegmentedControl<T extends string>({
  legend,
  value,
  options,
  onChange,
  disabled = false,
}: SegmentedControlProps<T>): JSX.Element {
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="mb-2 text-[12px] font-semibold uppercase tracking-tagwide text-muted">
        {legend}
      </legend>
      <div
        role="group"
        aria-label={legend}
        className="inline-flex w-full rounded-control bg-tagMutedBg p-1"
      >
        {options.map((opt) => {
          const selected = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={selected}
              disabled={disabled}
              onClick={() => onChange(opt.value)}
              className={[
                'flex-1 rounded-[8px] px-3 py-2 text-sm font-medium transition-colors',
                selected
                  ? 'bg-white text-ink shadow-[0_1px_2px_rgba(16,15,20,0.08)]'
                  : 'text-muted hover:text-ink',
                disabled && 'opacity-60',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
