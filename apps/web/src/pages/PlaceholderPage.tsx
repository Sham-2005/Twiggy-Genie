import { Link } from 'react-router-dom';
import { ArrowLeft, Compass, Layers } from 'lucide-react';
import { Badge, Button, EmptyState } from '../components/ui/primitives';

export function PlaceholderPage({
  title,
  description,
  routePath,
  stage = 'Phase 8.2+',
}: {
  title: string;
  description: string;
  routePath: string;
  stage?: string;
}) {
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <Badge variant="primary">{stage}</Badge>
            <code className="rounded-md bg-surface-muted px-2 py-0.5 font-mono text-xs text-ink-muted">
              {routePath}
            </code>
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-ink">{title}</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-ink-muted">{description}</p>
        </div>
      </div>

      <EmptyState
        icon={<Layers className="h-6 w-6 text-primary" aria-hidden="true" />}
        title="Route foundation ready"
        description="This view is intentionally stubbed during Phase 8.1 (Foundation & Design System). Backend APIs, typed client wrappers, auth guards, and reusable UI components are wired and ready for Phase 8.2 implementation."
        action={
          <Link to="/discover">
            <Button
              variant="secondary"
              leftIcon={<Compass className="h-4 w-4" aria-hidden="true" />}
            >
              Explore Foundation Routes
            </Button>
          </Link>
        }
      />
    </section>
  );
}

export function NotFoundPage() {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-lg items-center justify-center p-6">
      <EmptyState
        title="Page not found"
        description="The page you requested does not exist or has moved."
        action={
          <Link to="/">
            <Button leftIcon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}>
              Back to Home
            </Button>
          </Link>
        }
      />
    </main>
  );
}
