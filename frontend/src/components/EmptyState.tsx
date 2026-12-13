interface EmptyStateProps {
  title: string;
  message?: string;
}

export function EmptyState({ title, message }: EmptyStateProps): JSX.Element {
  return (
    <div className="rounded-control border border-dashed border-controlBorder bg-card p-8 text-center">
      <p className="font-medium text-ink">{title}</p>
      {message && <p className="mt-1 text-sm text-muted">{message}</p>}
    </div>
  );
}
