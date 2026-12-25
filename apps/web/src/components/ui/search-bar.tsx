import { Search, X } from 'lucide-react';
import { cn } from '../../lib/cn';

export function SearchBar({
  value,
  onChange,
  onSubmit,
  placeholder = 'Search dishes, restaurants, or ask Genie…',
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.(value);
      }}
      className={cn('relative flex w-full items-center', className)}
    >
      <Search
        className="pointer-events-none absolute left-3.5 h-4 w-4 text-ink-subtle"
        aria-hidden="true"
      />
      <input
        type="search"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-11 w-full rounded-xl border border-border bg-surface pr-10 pl-10 text-sm text-ink placeholder:text-ink-subtle transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
      />
      {value.length > 0 ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onChange('');
          }}
          className="absolute right-3 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-ink-subtle hover:bg-surface-muted hover:text-ink"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </form>
  );
}
