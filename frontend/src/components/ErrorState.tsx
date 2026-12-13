import { WarningIcon } from './icons';

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
}: ErrorStateProps): JSX.Element {
  return (
    <div role="alert" className="rounded-control border border-alertBorder bg-alertBg p-4 text-alertText">
      <div className="flex items-start gap-3">
        <WarningIcon size={18} />
        <div className="flex-1">
          <p className="font-medium">{title}</p>
          <p className="mt-1 text-sm">{message}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex items-center rounded-md border border-alertBorder bg-white px-3 py-1.5 text-sm font-medium text-alertText hover:bg-alertBg"
            >
              Try again
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
