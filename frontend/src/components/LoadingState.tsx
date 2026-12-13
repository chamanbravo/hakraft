import { SpinnerIcon } from './icons';

interface LoadingStateProps {
  label?: string;
}

export function LoadingState({ label = 'Loading…' }: LoadingStateProps): JSX.Element {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-2 py-12 text-muted"
    >
      <SpinnerIcon size={18} />
      <span>{label}</span>
    </div>
  );
}
