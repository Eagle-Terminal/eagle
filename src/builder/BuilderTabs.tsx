import { useLayoutEffect, useRef, useState } from 'react';
import { ActionMenu, contextMenuHandlers, type MenuAnchor } from '../ActionMenu.tsx';
import { Icon } from './BuilderToolbar.tsx';
import { WatchActionIcon } from '../dashboard/WatchActionIcon.tsx';
import { extensions, type OpenScript } from './scripts.ts';
import './builder-tabs.css';

type Props = {
  files: OpenScript[];
  active: string;
  onSelect: (file: OpenScript) => void;
  onClose: (files: OpenScript[]) => void;
  onReorder: (files: OpenScript[]) => void;
  onAction: (action: 'rename' | 'duplicate' | 'pin', file: OpenScript) => void;
  onReopen: () => void;
  canReopen: boolean;
};

export function BuilderTabs({ files, active, onSelect, onClose, onReorder, onAction, onReopen, canReopen }: Props) {
  const strip = useRef<HTMLDivElement>(null);
  const selected = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<MenuAnchor & { id: string }>();
  const [heldWidth, setHeldWidth] = useState<number>();
  const [drag, setDrag] = useState<{ id: string; slot?: number }>();
  const current = files.findIndex(file => file.id === active);
  const target = files.find(file => file.id === menu?.id);
  const others = target ? files.filter(file => file !== target && !file.pinned) : [];
  const right = target ? files.slice(files.indexOf(target) + 1).filter(file => !file.pinned) : [];

  useLayoutEffect(() => {
    if (heldWidth) return;
    const reveal = () => {
      const row = strip.current;
      const tab = selected.current;
      if (!row || !tab || row.scrollWidth <= row.clientWidth) return;
      const bounds = row.getBoundingClientRect();
      const rect = tab.getBoundingClientRect();
      const scale = bounds.width / row.clientWidth || 1;
      if (rect.left < bounds.left) row.scrollLeft -= (bounds.left - rect.left) / scale;
      else if (rect.right > bounds.right) row.scrollLeft += (rect.right - bounds.right) / scale;
    };
    reveal();
    if (!window.ResizeObserver) return;
    const observer = new ResizeObserver(reveal);
    observer.observe(strip.current!);
    return () => observer.disconnect();
  }, [active, current, files.length, heldWidth]);

  function close(file: OpenScript, tab: HTMLElement, mouse: boolean) {
    // Keep the following close buttons under the pointer for repeated clicks.
    const hold = mouse && !file.pinned && file !== files.at(-1) && file.source === file.baseline;
    setHeldWidth(hold ? parseFloat(getComputedStyle(tab).width) || undefined : undefined);
    onClose([file]);
  }

  function dropSlot(event: React.DragEvent<HTMLDivElement>, index: number) {
    const from = files.findIndex(file => file.id === drag?.id);
    if (from < 0 || !!files[from].pinned !== !!files[index].pinned) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const box = event.currentTarget.getBoundingClientRect();
    const dx = event.clientX - (box.left + box.width / 2);
    const after = Math.abs(dx) <= 1 ? index > from : dx > 0;
    const slot = index + Number(after);
    return slot === from || slot === from + 1 ? undefined : slot;
  }

  function choose(action: () => void) {
    menu?.anchor.focus({ preventScroll: true });
    setMenu(undefined);
    action();
  }

  return <>
    <div className="eb-tabs" ref={strip} onMouseLeave={() => setHeldWidth(undefined)}
      onDragLeave={event => {
        if (drag && !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
          setDrag({ id: drag.id });
        }
      }}>
      {files.map((file, index) => {
        const name = file.name + '.' + extensions[file.type];
        const isCurrent = active === file.id;
        const marker = drag?.slot === index ? 'before' :
          drag?.slot === files.length && index === files.length - 1 ? 'after' : undefined;
        return <div key={file.id} className="eb-tab" ref={isCurrent ? selected : undefined}
          data-active={isCurrent} data-pinned={!!file.pinned} data-drop={marker}
          style={!file.pinned && heldWidth ? { width: heldWidth } : undefined}
          {...contextMenuHandlers<HTMLDivElement>(({ anchor, point }) => {
            setHeldWidth(undefined);
            setMenu({ id: file.id, anchor: anchor.querySelector('button')!, point });
          })}
          onMouseDown={event => { if (event.button === 1) event.preventDefault(); }}
          onAuxClick={event => {
            if (event.button !== 1) return;
            event.preventDefault();
            close(file, event.currentTarget, true);
          }}
          draggable onDragStart={event => {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('application/x-eagle-builder-tab', file.id);
            setHeldWidth(undefined);
            setDrag({ id: file.id });
          }}
          onDragOver={event => {
            if (!drag) return;
            const slot = dropSlot(event, index);
            if (slot !== drag.slot) setDrag({ id: drag.id, slot });
          }}
          onDragEnd={() => setDrag(undefined)}
          onDrop={event => {
            if (!drag) return;
            const slot = dropSlot(event, index);
            setDrag(undefined);
            if (slot === undefined) return;
            const from = files.findIndex(item => item.id === drag.id);
            const next = files.slice();
            const [moving] = next.splice(from, 1);
            next.splice(slot > from ? slot - 1 : slot, 0, moving);
            onReorder(next);
          }}>
          <button type="button" aria-pressed={isCurrent} title={name} aria-label={name}
            onClick={() => { setHeldWidth(undefined); if (!isCurrent) onSelect(file); }}>
            <Icon name={file.pinned ? 'pin' : 'code'} size={file.pinned ? 13 : 15}/>
            <span>{name}</span>
            {file.baseline !== file.source && <i aria-label="Unsaved edits" />}
          </button>
          <button type="button" aria-label={'Close ' + name} title={'Close ' + name}
            onClick={event => close(file, event.currentTarget.parentElement!, event.detail > 0)}>
            <Icon name="close" size={13}/>
          </button>
        </div>;
      })}
    </div>
    {menu && target && <ActionMenu {...menu} label="Tab options" dismissOnAnchor onClose={() => setMenu(undefined)}>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(() => onAction('rename', target))}><WatchActionIcon kind="edit"/>Rename</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(() => onAction('duplicate', target))}><WatchActionIcon kind="duplicate"/>Duplicate</button>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(() => onAction('pin', target))}><Icon name="pin" size={12}/>{target.pinned ? 'Unpin tab' : 'Pin tab'}</button>
      <div className="action-menu-divider" role="separator"/>
      <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(() => onClose([target]))}><Icon name="close" size={12}/>Close</button>
      <button type="button" role="menuitem" tabIndex={-1} disabled={!others.length} onClick={() => choose(() => onClose(others))}><Icon name="closeOthers" size={12}/>Close other tabs</button>
      <button type="button" role="menuitem" tabIndex={-1} disabled={!right.length} onClick={() => choose(() => onClose(right))}><Icon name="closeRight" size={12}/>Close tabs to the right</button>
      <button type="button" role="menuitem" tabIndex={-1} disabled={!canReopen} onClick={() => choose(onReopen)}><Icon name="undo" size={12}/>Reopen closed tab</button>
    </ActionMenu>}
  </>;
}
