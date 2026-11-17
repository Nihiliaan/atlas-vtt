/**
 * The remote view's slim status bar: its owner's title, connection and message, and the owner's
 * action, then its choices. Drawn from the store's `remoteView.status`, so it is up before the
 * first feed arrives and never holds the owner's objects.
 */
import React from 'react';
import { useAtlasStore } from '../react/ViewStoreContext';
import { Button } from '../packages/components/primitives/button';

/** The remote view's slim status bar; null while the owner has shown nothing. */
export function RemoteStatusBar(): React.ReactElement | null {
  const status = useAtlasStore((state) => state.remoteView?.status ?? null);
  const fogTooLarge = useAtlasStore((state) => state.remoteView?.fogTooLarge ?? false);
  const actions = status?.actions ?? [];
  const empty = !status || (status.title === '' && status.connection === '' && !status.message && !status.action && actions.length === 0);
  if (!status || (empty && !fogTooLarge)) return null;
  const { action } = status;
  return (
    <div className="atlas-remote-status-bar" role="status" aria-live="polite">
      <span className={`atlas-remote-status-bar__dot atlas-remote-status-bar__dot--${status.tone}`} aria-hidden="true" />
      {status.title && <span className="atlas-remote-status-bar__title">{status.title}</span>}
      {status.connection && <span className="atlas-remote-status-bar__connection">{status.connection}</span>}
      {status.message && <span className="atlas-remote-status-bar__message">{status.message}</span>}
      {fogTooLarge && <span className="atlas-remote-status-bar__message atlas-remote-status-bar__message--fog">This scene has too much fog to show.</span>}
      {action && (
        <Button variant="default" size="sm" className="atlas-remote-status-bar__action" onClick={() => action.run()}>
          <span className="atlas-remote-status-bar__action-label">{action.label}</span>
        </Button>
      )}
      {actions.map((choice) => (
        <Button key={choice.id} variant="default" size="sm" className="atlas-remote-status-bar__action" onClick={() => choice.run()}>
          <span className="atlas-remote-status-bar__action-label">{choice.label}</span>
        </Button>
      ))}
    </div>
  );
}
