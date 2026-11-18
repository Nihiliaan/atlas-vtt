import React, { useState } from 'react';
import { motion, useIsPresent } from 'framer-motion';
import { GripHorizontal } from 'lucide-react';
import type { PanelSpec, ViewContext } from '../../api/types/ui';
import { CloseButton } from '../packages/components/primitives/CloseButton';
import { useDialogWindowVariants } from '../packages/components/primitives/dialogMotion';
import { useDraggablePosition } from '../react/hooks/useDraggablePosition';
import { useExtensionMount } from './useExtensionMount';

const DRAG_MARGIN = 12; // as the stack's inset

interface ExtensionPanelFrameProps {
  owner: string;
  panel: PanelSpec;
  ctx: ViewContext;
  onClose: () => void;
}

/**
 * Atlas's panel around what an extension renders: a header with the title and `CloseButton`, and
 * the dialogs' motion. The header drags it; the position stays within the view while the panel is
 * open. The extension mounts into the body when the panel opens, and its disposer runs as soon as
 * the panel starts to close (not after the exit motion), when the view unmounts, or when the panel
 * is disposed.
 */
export function ExtensionPanelFrame({ owner, panel, ctx, onClose }: ExtensionPanelFrameProps): React.ReactElement | null {
  const variants = useDialogWindowVariants();
  const present = useIsPresent();
  const [failed, setFailed] = useState(false);
  const { position, panelRef, startDrag, isDragging } = useDraggablePosition(
    { x: DRAG_MARGIN, y: DRAG_MARGIN },
    { margin: DRAG_MARGIN },
  );
  // The context is read when the panel opens; a later render must not mount it again.
  const body = useExtensionMount({
    owner, what: `panel "${panel.id}"`, spec: panel, ctx, remountKey: '', active: present,
    onFailed: () => { setFailed(true); onClose(); },
  });

  if (failed) return null;
  return (
    <motion.section
      ref={panelRef}
      className={`atlas-extension-panel${isDragging ? ' is-dragging' : ''}`}
      style={{ left: position.x, top: position.y }}
      variants={variants}
      initial="hidden"
      animate="visible"
      exit="exit"
      aria-label={panel.title}
    >
      <header
        className="atlas-extension-panel__header"
        onPointerDown={(event) => startDrag(event)}
      >
        <GripHorizontal className="atlas-extension-panel__grip" />
        <h2 className="atlas-extension-panel__title">{panel.title}</h2>
        <CloseButton onClick={onClose} aria-label={`Close ${panel.title}`} />
      </header>
      <div ref={body} className="atlas-extension-panel__body" />
    </motion.section>
  );
}
