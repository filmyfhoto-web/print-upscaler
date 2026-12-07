import { activeEditor, useApp } from './store/app';
import * as cmd from './commands';
import type { Tool } from './editor/EditorController';

const TOOL_KEYS: Record<string, Tool> = { v: 'select', h: 'hand', t: 'text', r: 'rect', e: 'ellipse', y: 'triangle', l: 'line' };

function typing(e: Event): boolean {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  if (t.isContentEditable) return true;
  const tag = t.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') return !['checkbox', 'radio', 'range', 'button'].includes((t as HTMLInputElement).type);
  return tag === 'SELECT';
}

function editingText(): boolean {
  const ed = activeEditor();
  const a = ed?.canvas?.getActiveObject() as { isEditing?: boolean } | undefined;
  return !!a?.isEditing;
}

/** คีย์ลัดทั้งหมด (ใช้ทั้งเว็บและเดสก์ท็อป) */
export function installShortcuts(): () => void {
  const onKey = (e: KeyboardEvent) => {
    const s = useApp.getState();
    const ed = activeEditor();
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();

    if (mod && k === 'n' && !e.shiftKey) return e.preventDefault(), cmd.newDocument();
    if (mod && k === 'o') return e.preventDefault(), void cmd.openFile();
    if (mod && k === 's') return e.preventDefault(), void cmd.save(e.shiftKey);
    if (mod && k === 'e') return e.preventDefault(), cmd.exportDialog();
    if (s.dialog || typing(e) || editingText() || !ed) {
      if (e.key === 'Escape' && editingText()) (ed?.canvas?.getActiveObject() as { exitEditing?: () => void })?.exitEditing?.();
      return;
    }

    if (ed.cropping) {
      if (e.key === 'Enter') return e.preventDefault(), ed.finishCrop(true);
      if (e.key === 'Escape') return e.preventDefault(), ed.finishCrop(false);
    }
    if (mod && k === 'z') return e.preventDefault(), void (e.shiftKey ? ed.redo() : ed.undo());
    if (mod && k === 'y') return e.preventDefault(), void ed.redo();
    if (mod && k === 'a') return e.preventDefault(), ed.selectAll();
    if (mod && k === 'd') return e.preventDefault(), void ed.duplicate();
    if (mod && k === 'g') return e.preventDefault(), e.shiftKey ? ed.ungroup() : ed.group();
    if (mod && k === 'l') return e.preventDefault(), ed.toggleLock();
    if (mod && k === 'h') return e.preventDefault(), ed.toggleVisible();
    if (mod && (k === '=' || k === '+')) return e.preventDefault(), ed.zoomIn();
    if (mod && k === '-') return e.preventDefault(), ed.zoomOut();
    if (mod && k === '0') return e.preventDefault(), ed.fit();
    if (mod && k === '1') return e.preventDefault(), ed.setZoomPercent(100);
    if (mod && k === "'") return e.preventDefault(), ed.setView({ showGrid: !ed.showGrid });
    if (mod && k === ';') return e.preventDefault(), ed.setView({ showGuides: !ed.showGuides });
    if (mod && e.key === ']') return e.preventDefault(), ed.zOrder(e.shiftKey ? 'front' : 'forward');
    if (mod && e.key === '[') return e.preventDefault(), ed.zOrder(e.shiftKey ? 'back' : 'backward');
    if (e.key === 'Delete' || e.key === 'Backspace') return e.preventDefault(), ed.deleteSelected();
    if (e.key === 'Escape') {
      ed.canvas?.discardActiveObject();
      ed.canvas?.requestRenderAll();
      ed.setTool('select');
      return;
    }
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const st = e.shiftKey ? 10 : 1;
      ed.nudge(e.key === 'ArrowLeft' ? -st : e.key === 'ArrowRight' ? st : 0, e.key === 'ArrowUp' ? -st : e.key === 'ArrowDown' ? st : 0);
      return;
    }
    if (e.key === ' ' && !e.repeat) {
      e.preventDefault();
      ed.setSpaceDown(true);
      return;
    }
    if (!mod && !e.altKey && TOOL_KEYS[k]) return ed.setTool(TOOL_KEYS[k]!);
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === ' ') activeEditor()?.setSpaceDown(false);
  };
  const onCopy = (e: ClipboardEvent) => {
    const ed = activeEditor();
    if (!ed || typing(e) || editingText() || useApp.getState().dialog) return;
    if (ed.copy()) {
      e.preventDefault();
      e.clipboardData?.setData('text/plain', `${cmd.CLIP_MARK}${Date.now()}`);
    }
  };
  const onCut = (e: ClipboardEvent) => {
    const ed = activeEditor();
    if (!ed || typing(e) || editingText() || useApp.getState().dialog) return;
    if (ed.cut()) {
      e.preventDefault();
      e.clipboardData?.setData('text/plain', `${cmd.CLIP_MARK}${Date.now()}`);
    }
  };
  const onPaste = (e: ClipboardEvent) => {
    if (!activeEditor() || typing(e) || editingText() || useApp.getState().dialog) return;
    e.preventDefault();
    void cmd.pasteFromSystem(e);
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('copy', onCopy);
  window.addEventListener('cut', onCut);
  window.addEventListener('paste', onPaste);
  return () => {
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('copy', onCopy);
    window.removeEventListener('cut', onCut);
    window.removeEventListener('paste', onPaste);
  };
}
