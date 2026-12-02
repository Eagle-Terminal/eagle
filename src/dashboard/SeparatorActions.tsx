import { ActionMenu } from '../ActionMenu.tsx';
import type { MenuAnchor } from '../ActionMenu.tsx';

export type SeparatorOrientation = 'horizontal' | 'vertical';

export function SeparatorActions({ anchor, point, label, orientation, canRotate = () => true, onRotate, onDelete, onClose }: MenuAnchor<HTMLElement> & {
  label: string; orientation: SeparatorOrientation; canRotate?: (next: SeparatorOrientation) => boolean; onRotate: (next: SeparatorOrientation) => void; onDelete: () => void; onClose: () => void;
}) {
  return <ActionMenu anchor={anchor} point={point} alignEnd label={label} onClose={onClose}>
    {(['horizontal', 'vertical'] as const).map(direction => <button key={direction} type="button" role="menuitemradio"
      tabIndex={-1} disabled={orientation !== direction && !canRotate(direction)} aria-checked={orientation === direction} onClick={() => {
        if (direction !== orientation) onRotate(direction);
        onClose();
        anchor.focus({ preventScroll: true });
      }}>
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
        <path d={direction === 'horizontal' ? 'M2 8h12' : 'M8 2v12'} />
      </svg>{direction === 'horizontal' ? 'Horizontal' : 'Vertical'}
    </button>)}
    <button type="button" role="menuitem" tabIndex={-1} className="menu-delete" onClick={() => {
      onDelete();
      onClose();
    }}><svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d="M3 5h12M6 5V3h6v2M4 5l1 10h8l1-10M7 8v4m4-4v4" /></svg>
      Delete separator
    </button>
  </ActionMenu>;
}
