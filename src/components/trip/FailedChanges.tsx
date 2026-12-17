import { failureText, type TrackedChange } from '../../lib/changes';

interface Props {
  failed: TrackedChange[];
  onRetry: (failed: TrackedChange) => void;
  onDiscard: (failed: TrackedChange) => void;
}

/** Changes the server didn't accept. They stay here, with what was typed, until retried or discarded. */
export default function FailedChanges({ failed, onRetry, onDiscard }: Props) {
  if (!failed.length) return null;
  return (
    <ul className="failed" aria-label="Changes that weren't saved">
      {failed.map((f) => (
        <li key={f.mutationId}>
          <span className="failed-text">
            <b>{failureText(f.change)}.</b> {f.error}
          </span>
          <button type="button" className="btn ghost small" onClick={() => onRetry(f)}>
            Try again
          </button>
          <button type="button" className="link-btn" onClick={() => onDiscard(f)}>
            Discard
          </button>
        </li>
      ))}
    </ul>
  );
}
