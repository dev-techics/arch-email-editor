/**
 * Arch Email Editor - Figma-Grade Visual Canvas & Pointer Engine
 *
 * Architecture & Email Rendering Fidelity:
 * Uses a same-origin HTMLIFrameElement (`iframe.contentDocument`) with a non-invasive
 * parent-document Figma HUD overlay (`overlayLayer`).
 * - 100% email client visual fidelity: table columns, responsive `@media` rules, VML, fonts, and colors.
 * - Safe HTML sanitization + template-tag tokenization (`{% ... %}` / `{{ ... }}`) + DOCTYPE preservation.
 * - Figma 60fps Custom Pointer-Event Drag Engine (`mousedown` -> `4px` threshold -> `mousemove` -> `mouseup`):
 *   - Dragging any Block, Column, or Row (or its Figma Frame Pill `⠿`) shows a 60fps Floating Ghost Card
 *     and a Figma Auto-Layout Insertion Line (`2px solid #0d99ff` with circular end-caps + target slot label).
 *   - Completely bypasses browser `contenteditable` native drop corruption so tables are NEVER dropped inside `<p>`/`<h1>`.
 * - Single-click enters inline editing for text; the parent move handle remains separate from text selection.
 */

import { BlockType, EmailDocument, LayerNode, PrebuiltSection, RowLayoutType, SelectedElementInfo, ViewportMode } from '../types';
import { compileToEmailHtml } from '../compiler';
import {
  extractFrameMeta,
  FrameMeta,
  sanitizeDomTree,
  sanitizeEmailHtml,
  serializeCleanDocument,
  tokenizeTemplateTags
} from '../engine/sanitize';
import {
  buildLayerTree,
  classifyElementType,
  classifyUnitRole,
  cleanPastedContent,
  detectAxis,
  findEditableTextHost,
  findEnclosingColumn,
  findSingleCellDropSlot,
  getColumnSlotContainer,
  getContainerChain,
  getParentStructuralUnit,
  getUnitAncestry,
  isColumnElement,
  isButtonComponent,
  isImageComponent,
  isEditableTextHost,
  isOuterWrapperTable,
  isRowElement,
  resolveUnit
} from '../engine/units';
import {
  canMoveUnit,
  duplicateUnit,
  getMoveableSiblings,
  moveUnit,
  moveUnitToTarget,
  removeUnit,
  resolveCompatibleDropTarget,
  resolveEffectiveMoveUnit
} from '../engine/glue';
import {
  buildContextAwareBlockHtml,
  buildRowLayoutHtml,
  ButtonAdapter,
  ColumnLayoutAdapter,
  ensureEmptyColumnPlaceholders,
  findPrimaryContentContainer,
  ImageAdapter,
  resolveButtonAnatomy,
  TextAdapter,
  wrapContextAwareHtmlSnippet
} from '../engine/adapters';
import { validateEmailStructure } from '../engine/history';
import { CanvasCodeEditor } from './CanvasCodeEditor';
import { highlightSpellingErrors, clearSpellingHighlights, findSpellingErrorAt, addWordToWorkspace, ignoreSpellingWord } from '../engine/spellcheck';
import { SPECIAL_CHARACTERS, SPECIAL_CHAR_CATEGORIES } from './specialCharacters';

export interface CanvasEvents {
  onSelectBlock: (id: string | null) => void;
  onSelectElement: (info: SelectedElementInfo | null) => void;
  onContentChange: (html: string) => void;
  getHtml: () => string;
  applyHtml: (html: string) => void;
  onLayersChange?: (layers: LayerNode[], selectedUnit: HTMLElement | null) => void;
  onAddBlock?: (type: BlockType) => void;
  onReorderBlock?: (sourceId: string, targetIndex: number) => void;
  onMoveBlock?: (id: string, direction: 'up' | 'down') => void;
  onRemoveBlock?: (id: string) => void;
  onInsertBlockAt?: (type: BlockType, targetIndex: number) => void;
  onResolveSection?: (id: string) => PrebuiltSection | undefined;
  onResolveSectionHtml?: (section: PrebuiltSection) => Promise<string>;
  onUndo?: () => void;
  onRedo?: () => void;
  /** Toggles the right sidebar; returns whether it is now collapsed. */
  onToggleSidebar?: () => boolean;
  /** Opens the template-strings sidepanel in the right sidebar. */
  onOpenPlaceholders?: () => void;
  /** Opens the AI sidepanel in the right sidebar. */
  onOpenAi?: () => void;
  spellcheck?: boolean;
}

function isTextLeafElement(el: HTMLElement | null): boolean {
  if (!el || !el.tagName) return false;
  const tag = el.tagName.toLowerCase();
  return (
    /^(p|h[1-6]|blockquote|li)$/.test(tag) ||
    el.classList.contains('arch-editing-text')
  );
}

export class Canvas {
  private element: HTMLElement;
  private containerElement: HTMLElement;
  private floatingHistory: HTMLElement | null = null;
  private sidebarPosition: 'left' | 'right' = 'right';
  private iframe: HTMLIFrameElement;
  private overlayLayer: HTMLElement;
  private floatingToolbar: HTMLElement | null = null;
  private spellcheckPopover: HTMLElement | null = null;
  private linkPopover: HTMLElement | null = null;
  private activeLinkAnchor: HTMLAnchorElement | null = null;
  private codeEditor: CanvasCodeEditor | null = null;
  private codeEditorHost: HTMLElement | null = null;
  private bottomActions: HTMLElement | null = null;
  private textToolbar: HTMLElement | null = null;
  private dimensionsBadge: HTMLElement | null = null;
  private selectionOverlay: HTMLElement | null = null;
  private moveHandle: HTMLButtonElement | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private contentResizeObserver: ResizeObserver | null = null;
  private iframeMutationObserver: MutationObserver | null = null;
  private dropIndicatorEl: HTMLElement | null = null;
  private dragGhostEl: HTMLElement | null = null;
  private events: CanvasEvents;

  private selectedElement: HTMLElement | null = null;
  private activeMoveableUnit: HTMLElement | null = null;
  private hoveredUnit: HTMLElement | null = null;
  private lastRenderedHtml: string = '';
  private frameMeta: FrameMeta | undefined;
  private draggedUnit: HTMLElement | null = null;
  private hoveredDropTarget: HTMLElement | null = null;
  private hoveredDropPosition: 'before' | 'after' = 'after';
  private viewportMode: ViewportMode = 'desktop';
private zoomLevel: number = 1;
  private isEditingText: boolean = false;
  private isPenEditMode: boolean = false;
  private suppressNextClick: boolean = false;
  private iframeEventsAbortController: AbortController | null = null;

  // Custom 60fps Pointer Drag state
  private pointerDragCandidate: {
    unit: HTMLElement;
    startTarget: HTMLElement;
    startX: number;
    startY: number;
    active: boolean;
  } | null = null;
  private resizeHandles: HTMLElement[] = [];
  private pendingMove: { x: number; y: number } | null = null;
  private moveRaf = 0;
  private displaceKey = '';
  private dropMemoDragged: HTMLElement | null = null;
  private slotRectCache = new Map<HTMLElement, { rect: DOMRect; scrollX: number; scrollY: number }>();
  private activeElementResize: {
    kind: 'image' | 'button' | 'text';
    target: HTMLElement;
    unit: HTMLElement;
    startX: number;
    startY: number;
    startWidth: number;
    startHeight: number;
    maxWidth: number;
    dirX: number;
    dirY: number;
    mode: 'box' | 'font';
    startFontSize?: number;
    startPadY?: number;
  } | null = null;
  private columnResizeHandles: HTMLElement[] = [];
  private readOnly: boolean = false;
  private spellcheck: boolean = false;
  private spellcheckDebounce: any = null;
  private activeColumnResize: {
    handle: HTMLElement;
    row: HTMLElement;
    leftCol: HTMLElement;
    rightCol: HTMLElement;
    startX: number;
    leftStartWidth: number;
    rightStartWidth: number;
    pairTotalWidth: number;
    leftStartPct: number;
    rightStartPct: number;
    pairTotalPct: number;
  } | null = null;

  constructor(events: CanvasEvents) {
    this.events = events;
    this.spellcheck = Boolean(events.spellcheck);

    // Root canvas wrapper
    this.element = document.createElement('div');
    this.element.className = 'arch-editor__canvas';

    // Canvas container spanning 100% full width touching sidebars
    this.containerElement = document.createElement('div');
    this.containerElement.className = 'arch-canvas-container';
    this.containerElement.style.position = 'relative';

    // Same-origin isolated email preview iframe
    this.iframe = document.createElement('iframe');
    this.iframe.className = 'arch-canvas-iframe';
    this.iframe.setAttribute('title', 'Email Canvas Preview');
    if (this.spellcheck) this.iframe.setAttribute('spellcheck', 'true');

    // Non-invasive parent-document Figma HUD overlay layer (zero pollution inside iframe DOM)
    this.overlayLayer = document.createElement('div');
    this.overlayLayer.className = 'arch-canvas-overlay';

    // Floating vertical top-right Canvas Tools (Placeholders, History & Zoom)
    this.floatingHistory = document.createElement('div');
    this.floatingHistory.className = 'arch-canvas-floating-history';
    this.floatingHistory.style.position = 'absolute';
    this.floatingHistory.style.top = '10px';
    this.floatingHistory.style.bottom = 'auto';
    this.floatingHistory.style.right = '10px';
    this.floatingHistory.style.left = 'auto';
    this.floatingHistory.style.width = 'auto';
    this.floatingHistory.innerHTML = `
      <button class="arch-floating-history-btn arch-btn--sidebar-close" type="button" title="Close sidebar" aria-label="Close sidebar" aria-expanded="true">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect width="18" height="18" x="3" y="3" rx="2"/>
          <path d="M15 3v18"/>
        </svg>
      </button>
      <span class="arch-floating-history-divider"></span>
      <button class="arch-floating-history-btn arch-btn--code" type="button" title="Edit HTML source" aria-label="Edit HTML source">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="m16 18 6-6-6-6"/>
          <path d="m8 6-6 6 6 6"/>
        </svg>
      </button>
      <button class="arch-floating-history-btn arch-btn--pen" type="button" title="Free text edit mode (Pen)" aria-label="Free text edit mode" aria-pressed="false">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>
          <path d="m15 5 4 4"/>
        </svg>
      </button>
      <span class="arch-floating-history-divider"></span>
      <button class="arch-floating-history-btn arch-btn--placeholder" type="button" title="Placeholders ({})" aria-label="Template strings" aria-haspopup="menu" aria-expanded="false">
        <span style="font-family: monospace; font-size: 13px; font-weight: 700; line-height: 1;">{}</span>
      </button>
      <span class="arch-floating-history-divider"></span>
      <button class="arch-floating-history-btn arch-btn--undo" type="button" title="Undo (Ctrl+Z)" disabled>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M9 14 4 9l5-5"/>
          <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"/>
        </svg>
      </button>
      <button class="arch-floating-history-btn arch-btn--redo" type="button" title="Redo (Ctrl+Y)" disabled>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="m15 14 5-5-5-5"/>
          <path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5v0A5.5 5.5 0 0 0 9.5 20H13"/>
        </svg>
      </button>
      <span class="arch-floating-history-divider"></span>
      <button class="arch-floating-history-btn arch-btn--zoom-in" type="button" title="Zoom In">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="8"/>
          <line x1="21" y1="21" x2="16.65" y2="16.65"/>
          <line x1="11" y1="8" x2="11" y2="14"/>
          <line x1="8" y1="11" x2="14" y2="11"/>
        </svg>
      </button>
      <button class="arch-floating-history-btn arch-btn--zoom-out" type="button" title="Zoom Out">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="8"/>
          <line x1="21" y1="21" x2="16.65" y2="16.65"/>
          <line x1="8" y1="11" x2="14" y2="11"/>
        </svg>
      </button>
      <span class="arch-floating-history-divider"></span>
      <button class="arch-floating-history-btn arch-btn--spellcheck${this.spellcheck ? ' is-active' : ''}" type="button" title="${this.spellcheck ? 'Disable spellcheck' : 'Enable spellcheck'}" aria-label="${this.spellcheck ? 'Disable spellcheck' : 'Enable spellcheck'}" aria-pressed="${this.spellcheck}">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="m6 16 6-12 6 12"/>
          <path d="M8 12h8"/>
          <path d="M4 21c1.1 0 1.1-1 2.3-1s1.1 1 2.3 1c1.1 0 1.1-1 2.3-1 1.1 0 1.1 1 2.3 1 1.1 0 1.1-1 2.3-1 1.1 0 1.1 1 2.3 1 1.1 0 1.1-1 2.3-1"/>
        </svg>
      </button>
      <span class="arch-floating-history-divider"></span>
      <button class="arch-floating-history-btn arch-btn--ai" type="button" title="AI Assistant" aria-label="AI Assistant">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>
        </svg>
      </button>
    `;

    this.floatingHistory.querySelector('.arch-btn--undo')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.events.onUndo?.();
    });

    this.floatingHistory.querySelector('.arch-btn--redo')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.events.onRedo?.();
    });

    const sidebarToggle = this.floatingHistory.querySelector<HTMLButtonElement>('.arch-btn--sidebar-close');
    sidebarToggle?.addEventListener('click', (e) => {
      e.stopPropagation();
      const collapsed = this.events.onToggleSidebar?.();
      if (typeof collapsed === 'boolean') {
        sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
        const label = collapsed ? 'Open sidebar' : `Close ${this.sidebarPosition} sidebar`;
        sidebarToggle.title = label;
        sidebarToggle.setAttribute('aria-label', label);
      }
    });

    this.floatingHistory.querySelector<HTMLButtonElement>('.arch-btn--code')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.codeEditor) {
        this.exitCodeMode();
      } else {
        this.enterCodeMode();
      }
    });

    this.floatingHistory.querySelector<HTMLButtonElement>('.arch-btn--pen')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.togglePenEditMode();
    });

    this.containerElement.appendChild(this.iframe);
    this.containerElement.appendChild(this.overlayLayer);
    this.containerElement.appendChild(this.floatingHistory);
    this.element.appendChild(this.containerElement);

    const placeholderButton = this.floatingHistory.querySelector<HTMLButtonElement>('.arch-btn--placeholder');
    placeholderButton?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.events.onOpenPlaceholders?.();
    });

    this.floatingHistory.querySelector('.arch-btn--spellcheck')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setSpellcheck(!this.spellcheck);
    });

    this.floatingHistory.querySelector('.arch-btn--ai')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.events.onOpenAi?.();
    });

    // Zoom controls
    this.zoomLevel = 1;
    const zoomInBtn = this.floatingHistory.querySelector<HTMLButtonElement>('.arch-btn--zoom-in');
    const zoomOutBtn = this.floatingHistory.querySelector<HTMLButtonElement>('.arch-btn--zoom-out');
    zoomInBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setZoom(this.zoomLevel + 0.1);
    });
    zoomOutBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setZoom(this.zoomLevel - 0.1);
    });

    this.bindOuterEvents();
  }

  public setZoom(level: number): void {
    const clamped = Math.min(2, Math.max(0.5, Math.round(level * 10) / 10));
    this.zoomLevel = clamped;
    if (this.iframe) {
      // CSS `zoom` reflows the iframe so the canvas container can scroll
      (this.iframe.style as any).zoom = String(clamped);
      if (this.containerElement) {
        if (clamped === 1) {
          this.containerElement.classList.remove('is-zoomed');
        } else {
          this.containerElement.classList.add('is-zoomed');
        }
      }
    }
    const zoomInBtn = this.floatingHistory?.querySelector<HTMLButtonElement>('.arch-btn--zoom-in');
    const zoomOutBtn = this.floatingHistory?.querySelector<HTMLButtonElement>('.arch-btn--zoom-out');
    if (zoomInBtn) zoomInBtn.title = `Zoom In (${Math.round(clamped * 100)}%)`;
    if (zoomOutBtn) zoomOutBtn.title = `Zoom Out (${Math.round(clamped * 100)}%)`;
    this.syncHUDPosition();
  }

  /** Ctrl/Cmd + wheel zooms in 10% steps and blocks the browser's page zoom. */
  private handleZoomWheel(e: WheelEvent): void {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    this.setZoom(this.zoomLevel + (e.deltaY < 0 ? 0.1 : -0.1));
  }

  /** Undo/redo shortcuts, shared by the parent window and the canvas iframe. */
  private handleHistoryShortcut(e: KeyboardEvent, active: HTMLElement | null): void {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;

    const isEditingField =
      !!active &&
      (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
    if (isEditingField || this.isEditingText) return;

    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      e.preventDefault();
      this.events.onUndo?.();
    } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
      e.preventDefault();
      this.events.onRedo?.();
    }
  }

  public updateHistoryState(canUndo: boolean, canRedo: boolean): void {
    if (!this.floatingHistory) return;
    const undoBtn = this.floatingHistory.querySelector<HTMLButtonElement>('.arch-btn--undo');
    const redoBtn = this.floatingHistory.querySelector<HTMLButtonElement>('.arch-btn--redo');
    if (undoBtn) undoBtn.disabled = !canUndo;
    if (redoBtn) redoBtn.disabled = !canRedo;
  }

  public setReadOnly(readOnly: boolean): void {
    this.readOnly = readOnly;
    this.codeEditor?.setReadOnly(readOnly);
    this.floatingHistory?.classList.toggle('is-readonly', readOnly);
    if (readOnly) {
      this.clearSelection();
      this.exitTextEditMode();
      this.removeFloatingToolbar();
      if (this.floatingHistory) this.floatingHistory.style.display = '';
      const ifrDoc = this.iframe.contentDocument;
      if (ifrDoc) {
        ifrDoc.body.querySelectorAll('[contenteditable]').forEach((el) => {
          el.removeAttribute('contenteditable');
        });
      }

    } else {
      if (this.floatingHistory) this.floatingHistory.style.display = '';
      const ifrDoc = this.iframe.contentDocument;
      if (ifrDoc) {
        this.enableDirectEditing(ifrDoc);
      }
    }
  }

  /**
   * Toggles Free Text Edit Mode (Word / CKEditor mode).
   * When enabled, content dragging, row/column/section sorting, displacement, and container selection
   * are disabled. Clicking anywhere on text directly places the caret and allows typing freely.
   */
  public togglePenEditMode(enable?: boolean): boolean {
    const next = typeof enable === 'boolean' ? enable : !this.isPenEditMode;
    this.isPenEditMode = next;

    const penBtn = this.floatingHistory?.querySelector<HTMLButtonElement>('.arch-btn--pen');
    if (penBtn) {
      penBtn.classList.toggle('is-active', this.isPenEditMode);
      penBtn.setAttribute('aria-pressed', String(this.isPenEditMode));
      penBtn.title = this.isPenEditMode ? 'Exit free text edit mode (Pen active)' : 'Free text edit mode (Pen)';
    }

    const ifrDoc = this.iframe.contentDocument;

    if (this.isPenEditMode) {
      this.containerElement.classList.add('arch-pen-edit-mode');
      if (ifrDoc?.body) {
        ifrDoc.body.classList.add('arch-pen-edit-mode');
      }
      this.clearSelection();
      this.clearHoverElements();
      this.clearDropIndicators();
      this.removeFloatingToolbar();
      this.pointerDragCandidate = null;
      this.draggedUnit = null;

      if (ifrDoc) {
        this.enableDirectEditing(ifrDoc);
      }
    } else {
      this.containerElement.classList.remove('arch-pen-edit-mode');
      if (ifrDoc?.body) {
        ifrDoc.body.classList.remove('arch-pen-edit-mode');
      }
      this.exitTextEditMode();
      this.clearSelection();
    }

    return this.isPenEditMode;
  }

  public isPenModeActive(): boolean {
    return this.isPenEditMode;
  }

  public getSelectedElement(): HTMLElement | null {
    return this.selectedElement;
  }

  public getActiveMoveableUnit(): HTMLElement | null {
    return this.activeMoveableUnit;
  }

  private enterCodeMode(): void {
    this.codeEditorHost = document.createElement('div');
    this.codeEditorHost.className = 'arch-canvas-code-editor';
    this.containerElement.insertBefore(this.codeEditorHost, this.overlayLayer);
    this.codeEditor = new CanvasCodeEditor(this.codeEditorHost, this.events.getHtml(), this.readOnly);
    this.containerElement.classList.add('is-code-mode');

    const button = this.floatingHistory?.querySelector<HTMLButtonElement>('.arch-btn--code');
    if (button) {
      button.title = 'Return to email preview';
      button.setAttribute('aria-label', 'Return to email preview');
      button.classList.add('is-active');
    }

    this.codeEditor.focus();
  }

  private exitCodeMode(): void {
    if (!this.codeEditor) return;

    if (!this.readOnly) {
      this.events.applyHtml(this.codeEditor.getValue());
    }

    this.codeEditor.destroy();
    this.codeEditor = null;
    this.codeEditorHost?.remove();
    this.codeEditorHost = null;
    this.containerElement.classList.remove('is-code-mode');

    const button = this.floatingHistory?.querySelector<HTMLButtonElement>('.arch-btn--code');
    if (button) {
      button.title = 'Edit HTML source';
      button.setAttribute('aria-label', 'Edit HTML source');
      button.classList.remove('is-active');
      button.focus();
    }
  }

  public isReadOnly(): boolean {
    return this.readOnly;
  }

  public setSpellcheck(enabled: boolean): void {
    this.spellcheck = enabled;
    const spellBtn = this.floatingHistory?.querySelector<HTMLButtonElement>('.arch-btn--spellcheck');
    if (spellBtn) {
      spellBtn.classList.toggle('is-active', enabled);
      spellBtn.setAttribute('aria-pressed', String(enabled));
      const label = enabled ? 'Disable spellcheck' : 'Enable spellcheck';
      spellBtn.title = label;
      spellBtn.setAttribute('aria-label', label);
    }
    if (enabled) {
      this.iframe.setAttribute('spellcheck', 'true');
    } else {
      this.iframe.removeAttribute('spellcheck');
    }
    const doc = this.iframe.contentDocument;
    if (doc) {
      doc.documentElement?.setAttribute('spellcheck', enabled ? 'true' : 'false');
      if (enabled && !doc.documentElement?.getAttribute('lang')) {
        doc.documentElement?.setAttribute('lang', 'en');
      }
      if (doc.body) {
        doc.body.setAttribute('spellcheck', enabled ? 'true' : 'false');
        if (enabled && !doc.body.getAttribute('lang')) {
          doc.body.setAttribute('lang', 'en');
        }
        doc.body.querySelectorAll('[contenteditable]').forEach((el) => {
          el.setAttribute('spellcheck', enabled ? 'true' : 'false');
          if (enabled) el.setAttribute('lang', 'en');
        });
      }
    }
    if (enabled) {
      this.runSpellcheck();
    } else {
      clearSpellingHighlights(this.iframe.contentDocument);
      this.hideSpellcheckPopover();
    }
  }

  public isSpellcheckEnabled(): boolean {
    return this.spellcheck;
  }

  public runSpellcheck(): void {
    if (this.spellcheck) {
      highlightSpellingErrors(this.iframe.contentDocument);
    }
  }

  public hideSpellcheckPopover(): void {
    if (this.spellcheckPopover) {
      this.spellcheckPopover.remove();
      this.spellcheckPopover = null;
    }
  }

  public hideLinkPopover(): void {
    if (this.linkPopover) {
      this.linkPopover.remove();
      this.linkPopover = null;
    }
    this.activeLinkAnchor = null;
  }

  private repositionLinkPopover(anchorOrNode: Element): void {
    if (!this.linkPopover) return;
    const rect = anchorOrNode.getBoundingClientRect();
    const iframeRect = this.iframe.getBoundingClientRect();
    const containerRect = this.containerElement.getBoundingClientRect();
    const zoom = this.zoomLevel || 1;

    const textLeft = iframeRect.left - containerRect.left + (rect.left * zoom);
    const textBottom = iframeRect.top - containerRect.top + (rect.bottom * zoom) + 6;
    const popoverWidth = 275;
    const popoverHeight = 36;
    const maxLeft = Math.max(8, containerRect.width - popoverWidth - 8);
    const leftPos = Math.round(Math.max(8, Math.min(maxLeft, textLeft)));

    let topPos = Math.round(textBottom);
    if (topPos + popoverHeight > containerRect.height - 8) {
      const textTop = iframeRect.top - containerRect.top + (rect.top * zoom);
      if (textTop - popoverHeight - 6 >= 8) {
        topPos = Math.round(textTop - popoverHeight - 6);
      } else {
        topPos = Math.max(8, containerRect.height - popoverHeight - 8);
      }
    }

    this.linkPopover.style.top = `${topPos}px`;
    this.linkPopover.style.left = `${leftPos}px`;
  }

  public showLinkPopover(targetAnchorOrRange?: Element | Range | null): void {
    this.hideLinkPopover();
    this.hideSpellcheckPopover();

    const ifrDoc = this.iframe.contentDocument;
    if (!ifrDoc) return;

    let anchor: HTMLAnchorElement | null = null;
    let range: Range | null = null;

    if (targetAnchorOrRange) {
      if (typeof (targetAnchorOrRange as any).getBoundingClientRect === 'function' && 'startContainer' in targetAnchorOrRange) {
        range = targetAnchorOrRange as Range;
      } else if (targetAnchorOrRange && 'closest' in targetAnchorOrRange) {
        anchor = (targetAnchorOrRange.closest ? targetAnchorOrRange.closest('a') : null) as HTMLAnchorElement | null;
      }
    }

    if (!anchor && !range) {
      const sel = ifrDoc.getSelection();
      if (sel && sel.anchorNode) {
        anchor = ((sel.anchorNode.nodeType === Node.ELEMENT_NODE
          ? (sel.anchorNode as HTMLElement)
          : sel.anchorNode.parentElement)?.closest('a')) as HTMLAnchorElement | null;
      }
      if (!anchor && sel && sel.rangeCount > 0) {
        range = sel.getRangeAt(0);
      }
    }

    this.activeLinkAnchor = anchor;

    let currentHref = '';
    if (anchor) {
      currentHref = anchor.getAttribute('href') || '';
    }

    let rect: DOMRect | { left: number; right: number; top: number; bottom: number; width: number; height: number };
    try {
      if (anchor) {
        rect = anchor.getBoundingClientRect();
      } else if (range && typeof range.getBoundingClientRect === 'function') {
        const r = range.getBoundingClientRect();
        if (r && (r.width > 0 || r.height > 0)) {
          rect = r;
        } else {
          rect = (this.selectedElement || this.activeMoveableUnit)?.getBoundingClientRect?.() || { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
        }
      } else {
        rect = (this.selectedElement || this.activeMoveableUnit)?.getBoundingClientRect?.() || { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
      }
    } catch {
      rect = { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
    }

    const iframeRect = this.iframe.getBoundingClientRect();
    const containerRect = this.containerElement.getBoundingClientRect();
    const zoom = this.zoomLevel || 1;

    const popover = document.createElement('div');
    popover.className = 'arch-link-popover';

    const textLeft = iframeRect.left - containerRect.left + (rect.left * zoom);
    const textBottom = iframeRect.top - containerRect.top + (rect.bottom * zoom) + 6;
    const popoverWidth = 275;
    const popoverHeight = 36;
    const maxLeft = Math.max(8, containerRect.width - popoverWidth - 8);
    const leftPos = Math.round(Math.max(8, Math.min(maxLeft, textLeft)));

    let topPos = Math.round(textBottom);
    if (topPos + popoverHeight > containerRect.height - 8) {
      const textTop = iframeRect.top - containerRect.top + (rect.top * zoom);
      if (textTop - popoverHeight - 6 >= 8) {
        topPos = Math.round(textTop - popoverHeight - 6);
      } else {
        topPos = Math.max(8, containerRect.height - popoverHeight - 8);
      }
    }

    popover.style.top = `${topPos}px`;
    popover.style.left = `${leftPos}px`;
    popover.innerHTML = `
      <span class="arch-link-globe-icon" title="Link destination">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10"/>
          <line x1="2" y1="12" x2="22" y2="12"/>
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
        </svg>
      </span>
      <input type="text" class="arch-link-input" placeholder="https://example.com/" value="${currentHref || 'https://'}" spellcheck="false" autocomplete="off" />
      <button type="button" class="arch-link-action-btn arch-link-action-btn--apply" title="Apply Link">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <polyline points="20 6 9 17 4 12"/>
        </svg>
      </button>
      <div class="arch-link-more-wrap">
        <button type="button" class="arch-link-action-btn arch-link-action-btn--more" title="More options" aria-haspopup="true" aria-expanded="false">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <circle cx="12" cy="12" r="1.5"/>
            <circle cx="19" cy="12" r="1.5"/>
            <circle cx="5" cy="12" r="1.5"/>
          </svg>
        </button>
        <div class="arch-link-more-dropdown" style="display: none;">
          <button type="button" class="arch-link-dropdown-item arch-link-action-btn--copy" title="Copy URL">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect width="14" height="14" x="8" y="8" rx="2" ry="2"/>
              <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>
            </svg>
            <span>Copy link</span>
          </button>
          <button type="button" class="arch-link-dropdown-item arch-link-action-btn--open" title="Open Link in New Tab">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
              <polyline points="15 3 21 3 21 9"/>
              <line x1="10" y1="14" x2="21" y2="3"/>
            </svg>
            <span>Open in new tab</span>
          </button>
          <button type="button" class="arch-link-dropdown-item arch-link-action-btn--unlink" title="Remove Link">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 17H7A5 5 0 0 1 7 7h2"/>
              <path d="M15 7h2a5 5 0 1 1 0 10h-2"/>
              <line x1="2" x2="22" y1="2" y2="22"/>
            </svg>
            <span>Remove link</span>
          </button>
          <div class="arch-link-dropdown-divider"></div>
          <button type="button" class="arch-link-dropdown-item arch-link-action-btn--close" title="Close">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="18" y1="6" x2="6" y2="18"/>
              <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
            <span>Close</span>
          </button>
        </div>
      </div>
    `;

    const input = popover.querySelector<HTMLInputElement>('.arch-link-input')!;
    const applyBtn = popover.querySelector<HTMLButtonElement>('.arch-link-action-btn--apply')!;
    const moreBtn = popover.querySelector<HTMLButtonElement>('.arch-link-action-btn--more')!;
    const moreDropdown = popover.querySelector<HTMLElement>('.arch-link-more-dropdown')!;
    const copyBtn = popover.querySelector<HTMLButtonElement>('.arch-link-action-btn--copy')!;
    const openBtn = popover.querySelector<HTMLButtonElement>('.arch-link-action-btn--open')!;
    const unlinkBtn = popover.querySelector<HTMLButtonElement>('.arch-link-action-btn--unlink')!;
    const closeBtn = popover.querySelector<HTMLButtonElement>('.arch-link-action-btn--close')!;

    moreBtn?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const isVisible = moreDropdown?.style.display !== 'none';
      if (moreDropdown) {
        moreDropdown.style.display = isVisible ? 'none' : 'flex';
      }
      moreBtn.classList.toggle('is-active', !isVisible);
      moreBtn.setAttribute('aria-expanded', String(!isVisible));
    });

    moreDropdown?.addEventListener('mousedown', (ev) => ev.stopPropagation());
    moreDropdown?.addEventListener('click', (ev) => ev.stopPropagation());

    const doApply = () => {
      const rawUrl = input.value.trim();
      if (rawUrl && rawUrl !== 'https://') {
        let finalUrl = rawUrl;
        if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(finalUrl)) {
          finalUrl = 'https://' + finalUrl;
        }
        if (anchor) {
          anchor.setAttribute('href', finalUrl);
          this.onStructureChanged();
        } else {
          const editableHost = this.selectedElement?.closest('[contenteditable="true"]') as HTMLElement | null;
          if (editableHost) editableHost.focus();
          if (range) {
            try {
              const sel = ifrDoc.getSelection();
              if (sel) {
                sel.removeAllRanges();
                sel.addRange(range);
              }
            } catch {}
          }
          ifrDoc.execCommand('createLink', false, finalUrl);
          this.onStructureChanged();
        }
      } else if (!rawUrl && anchor) {
        const parent = anchor.parentNode;
        while (anchor.firstChild) {
          parent?.insertBefore(anchor.firstChild, anchor);
        }
        anchor.remove();
        this.onStructureChanged();
      }
      this.hideLinkPopover();
    };

    applyBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      doApply();
    });

    unlinkBtn?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (anchor) {
        const parent = anchor.parentNode;
        while (anchor.firstChild) {
          parent?.insertBefore(anchor.firstChild, anchor);
        }
        anchor.remove();
        this.onStructureChanged();
      } else {
        ifrDoc.execCommand('unlink', false);
        this.onStructureChanged();
      }
      this.hideLinkPopover();
    });

    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        doApply();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        this.hideLinkPopover();
      }
    });

    copyBtn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const val = input.value.trim();
      if (!val) return;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(val);
        }
        copyBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>';
        setTimeout(() => {
          copyBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';
        }, 1200);
      } catch {}
    });

    openBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const val = input.value.trim();
      if (val && val !== 'https://') {
        let finalUrl = val;
        if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(finalUrl)) {
          finalUrl = 'https://' + finalUrl;
        }
        window.open(finalUrl, '_blank', 'noopener,noreferrer');
      }
    });

    closeBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.hideLinkPopover();
    });

    popover.addEventListener('mousedown', (ev) => ev.stopPropagation());
    popover.addEventListener('click', (ev) => ev.stopPropagation());

    const onOutsideClick = (evt: MouseEvent) => {
      const t = evt.target as Node | null;
      if (t && !popover.contains(t) && !(this.textToolbar && this.textToolbar.contains(t))) {
        this.hideLinkPopover();
        document.removeEventListener('click', onOutsideClick);
        ifrDoc?.removeEventListener('click', onOutsideClick);
      }
    };
    setTimeout(() => {
      document.addEventListener('click', onOutsideClick);
      ifrDoc?.addEventListener('click', onOutsideClick);
    }, 0);

    this.overlayLayer.appendChild(popover);
    this.linkPopover = popover;
    setTimeout(() => {
      input.focus();
      if (currentHref) {
        input.select();
      } else {
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }, 0);
  }

  public showSpellcheckPopover(
    error: { word: string; suggestions: string[]; range: Range },
    doc: Document
  ): void {
    this.hideSpellcheckPopover();
    this.hideLinkPopover();
    if (!this.spellcheck || !error) return;

    let rect: any;
    try {
      if (typeof error.range?.getBoundingClientRect === 'function') {
        rect = error.range.getBoundingClientRect();
      } else {
        const parent = error.range?.startContainer?.parentElement;
        rect = parent?.getBoundingClientRect?.() || { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
      }
    } catch {
      rect = { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
    }

    const iframeRect = this.iframe.getBoundingClientRect();
    const containerRect = this.containerElement.getBoundingClientRect();

    const bar = document.createElement('div');
    bar.className = 'arch-spellcheck-bar arch-spellcheck-popover';

    const wordLeft = iframeRect.left - containerRect.left + rect.left;
    const wordBottom = iframeRect.top - containerRect.top + rect.bottom + 6;
    const maxLeft = Math.max(8, containerRect.width - 240);
    bar.style.top = `${Math.round(wordBottom)}px`;
    bar.style.left = `${Math.round(Math.max(8, Math.min(maxLeft, wordLeft)))}px`;

    const primarySuggestions = error.suggestions.slice(0, 2);
    const secondarySuggestions = error.suggestions.slice(2);

    const primaryButtonsHtml =
      primarySuggestions.length > 0
        ? primarySuggestions
            .map(
              (s) => `
          <button class="arch-spellcheck-word-btn arch-spellcheck-suggestion" type="button" data-replacement="${s}" title="Replace with '${s}'">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
            <span>${s}</span>
          </button>
        `
            )
            .join('')
        : `<span class="arch-spellcheck-no-sugg">No suggestions</span>`;

    bar.innerHTML = `
      ${primaryButtonsHtml}
      <span class="arch-spellcheck-divider"></span>
      <button class="arch-spellcheck-more-btn" type="button" title="More options" aria-haspopup="true" aria-expanded="false">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <circle cx="12" cy="12" r="1.5"/>
          <circle cx="19" cy="12" r="1.5"/>
          <circle cx="5" cy="12" r="1.5"/>
        </svg>
        <svg class="arch-spellcheck-chevron" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      <div class="arch-spellcheck-dropdown-menu" style="display: none;">
        ${
          secondarySuggestions.length > 0
            ? secondarySuggestions
                .map(
                  (s) => `
          <button class="arch-spellcheck-dropdown-item arch-spellcheck-suggestion" type="button" data-replacement="${s}">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
            <span>${s}</span>
          </button>
        `
                )
                .join('') + '<div class="arch-spellcheck-dropdown-divider"></div>'
            : ''
        }
        <button class="arch-spellcheck-dropdown-item arch-spellcheck-btn--workspace arch-spellcheck-btn--add" type="button">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1-2.5-2.5Z"/>
            <path d="M6 6h10"/>
            <path d="M6 10h10"/>
          </svg>
          <span>Add to workspace</span>

        </button>
        <button class="arch-spellcheck-dropdown-item arch-spellcheck-btn--ignore" type="button">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10"/>
            <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
          </svg>
          <span>Ignore</span>
        </button>
      </div>
    `;

    const moreBtn = bar.querySelector<HTMLButtonElement>('.arch-spellcheck-more-btn');
    const dropdownMenu = bar.querySelector<HTMLElement>('.arch-spellcheck-dropdown-menu');

    moreBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const isVisible = dropdownMenu?.style.display !== 'none';
      if (dropdownMenu) {
        dropdownMenu.style.display = isVisible ? 'none' : 'flex';
      }
      moreBtn.classList.toggle('is-active', !isVisible);
      moreBtn.setAttribute('aria-expanded', String(!isVisible));
    });

    bar.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    bar.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const suggBtn = target.closest<HTMLButtonElement>('.arch-spellcheck-suggestion');
      if (suggBtn) {
        const replacement = suggBtn.getAttribute('data-replacement');
        if (replacement) {
          try {
            error.range.deleteContents();
            const textNode = doc.createTextNode(replacement);
            error.range.insertNode(textNode);
            const cleanHtml = this.getCleanHTML();
            this.lastRenderedHtml = cleanHtml;
            this.events.onContentChange(cleanHtml);
            this.runSpellcheck();
          } catch {
            // ignore range error
          }
          this.hideSpellcheckPopover();
        }
        return;
      }

      if (target.closest('.arch-spellcheck-btn--workspace, .arch-spellcheck-btn--add')) {
        addWordToWorkspace(error.word);
        this.runSpellcheck();
        this.hideSpellcheckPopover();
        return;
      }

      if (target.closest('.arch-spellcheck-btn--ignore')) {
        ignoreSpellingWord(error.word);
        this.runSpellcheck();
        this.hideSpellcheckPopover();
        return;
      }
    });

    this.overlayLayer.appendChild(bar);
    this.spellcheckPopover = bar;
  }


  public getElement(): HTMLElement {
    return this.element;
  }

  /** Updates the sidebar toggle label to match the sidebar side. */
  public setSidebarPosition(position: 'left' | 'right'): void {
    this.sidebarPosition = position;
    const toggle = this.floatingHistory?.querySelector<HTMLButtonElement>('.arch-btn--sidebar-close');
    if (!toggle) return;
    const collapsed = toggle.getAttribute('aria-expanded') === 'false';
    const label = collapsed ? 'Open sidebar' : `Close ${position} sidebar`;
    toggle.title = label;
    toggle.setAttribute('aria-label', label);
  }

  public getIFrame(): HTMLIFrameElement {
    return this.iframe;
  }

  public getViewportMode(): ViewportMode {
    return this.viewportMode;
  }

  public getLayerTree(): LayerNode[] {
    const ifrDoc = this.iframe.contentDocument;
    if (!ifrDoc) return [];
    return buildLayerTree(ifrDoc);
  }

  /**
   * Switches the canvas preview width between Desktop (100%), Tablet (768px), and Mobile (375px).
   */
  public setViewportMode(mode: ViewportMode): void {
    this.viewportMode = mode;
    this.containerElement.dataset.viewport = mode;
    this.element.dataset.viewport = mode;
    this.containerElement.classList.remove('arch-viewport--desktop', 'arch-viewport--tablet', 'arch-viewport--mobile');
    this.containerElement.classList.add(`arch-viewport--${mode}`);

    if (mode === 'desktop') {
      this.iframe.style.setProperty('width', '100%', 'important');
      this.iframe.style.setProperty('max-width', '100%', 'important');
      this.iframe.style.setProperty('height', '100%', 'important');
      this.iframe.style.setProperty('margin', '0', 'important');
      this.iframe.style.setProperty('border-radius', '0', 'important');
      this.iframe.style.setProperty('box-shadow', 'none', 'important');
      this.iframe.style.setProperty('border', 'none', 'important');
    } else if (mode === 'tablet') {
      this.iframe.style.setProperty('width', '768px', 'important');
      this.iframe.style.setProperty('max-width', 'calc(100% - 48px)', 'important');
      this.iframe.style.setProperty('height', 'calc(100% - 48px)', 'important');
      this.iframe.style.setProperty('margin', '0 auto', 'important');
      this.iframe.style.setProperty('border-radius', '20px', 'important');
      this.iframe.style.setProperty('box-shadow', '0 20px 40px -10px rgba(15, 23, 42, 0.28), 0 0 0 5px #1e293b', 'important');
      this.iframe.style.setProperty('border', 'none', 'important');
    } else {
      this.iframe.style.setProperty('width', '375px', 'important');
      this.iframe.style.setProperty('max-width', 'calc(100% - 48px)', 'important');
      this.iframe.style.setProperty('height', 'calc(100% - 48px)', 'important');
      this.iframe.style.setProperty('margin', '0 auto', 'important');
      this.iframe.style.setProperty('border-radius', '24px', 'important');
      this.iframe.style.setProperty('box-shadow', '0 20px 40px -10px rgba(15, 23, 42, 0.28), 0 0 0 5px #1e293b', 'important');
      this.iframe.style.setProperty('border', 'none', 'important');
    }
    this.syncHUDPosition();
  }

  /**
   * Re-evaluates and aligns the parent overlay HUD (toolbar, dimensions pill, resize handles)
   * relative to the currently active or hovered unit.
   */
  public syncHUDPosition(): void {
    const ifrDoc = this.iframe.contentDocument;
    const selectedInDoc = ifrDoc?.querySelector<HTMLElement>('.arch-selected-element, .arch-editing-text');
    const target =
      (this.activeMoveableUnit && ifrDoc?.body?.contains(this.activeMoveableUnit) ? this.activeMoveableUnit : null) ||
      (selectedInDoc && ifrDoc?.body?.contains(selectedInDoc) ? selectedInDoc : null) ||
      (this.selectedElement && ifrDoc?.body?.contains(this.selectedElement) ? this.selectedElement : null) ||
      this.hoveredUnit;
    if (
      target &&
      (this.floatingToolbar ||
        this.bottomActions ||
        this.selectionOverlay ||
        this.resizeHandles.length > 0 ||
        this.columnResizeHandles.length > 0)
    ) {
      this.positionFloatingToolbar(target, this.floatingToolbar || undefined);
    }
    if (this.linkPopover && this.activeLinkAnchor && ifrDoc?.body?.contains(this.activeLinkAnchor)) {
      this.repositionLinkPopover(this.activeLinkAnchor);
    }
  }

  /**
   * Updates visibility of the floating text toolbar.
   * Only displays the formatting toolbar when the user has actively selected/highlighted text
   * inside the editable text host (like Notion / Medium / Word), or when interacting with a toolbar popover.
   */
  public syncTextToolbarVisibility(): void {
    if (!this.textToolbar) return;
    const ifrDoc = this.iframe.contentDocument;
    if (!ifrDoc || !this.isEditingText) {
      this.textToolbar.classList.remove('is-selection-active');
      return;
    }

    const host = this.selectedElement;
    if (!host) {
      this.textToolbar.classList.remove('is-selection-active');
      return;
    }

    // If a popover or picker inside the toolbar is currently open, keep toolbar visible
    const isPickerOpen = Boolean(
      this.textToolbar.querySelector(
        '.arch-tb-more-dropdown:not([style*="display: none"]), .arch-align-dropdown:not([style*="display: none"]), .arch-special-char-popover, .arch-emoji-popover'
      ) || (this.linkPopover && this.linkPopover.style.display !== 'none')
    );
    if (isPickerOpen) {
      this.textToolbar.classList.add('is-selection-active');
      return;
    }

    const sel = ifrDoc.getSelection();
    const hasSelection = Boolean(
      sel &&
      !sel.isCollapsed &&
      sel.rangeCount > 0 &&
      (sel.toString() || '').trim().length > 0 &&
      (host.contains(sel.anchorNode) ||
        host.contains(sel.focusNode) ||
        (this.activeMoveableUnit && this.activeMoveableUnit.contains(sel.anchorNode)) ||
        (this.isPenEditMode && ifrDoc.body.contains(sel.anchorNode)))
    );

    if (hasSelection) {
      this.textToolbar.classList.add('is-selection-active');
      this.syncHUDPosition();
    } else {
      this.textToolbar.classList.remove('is-selection-active');
    }
  }

  /**
   * Binds click, pointer-drag, and palette HTML5 drop events on the outer canvas container & overlay shield.
   */
  private bindOuterEvents(): void {
    const onScrollOrResize = () => this.syncHUDPosition();
    this.containerElement.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.syncHUDPosition());
      this.resizeObserver.observe(this.containerElement);
      this.resizeObserver.observe(this.iframe);
    }

    // Global Escape Key Drill-Up:
    // Allows pressing Escape from anywhere (e.g. while inspecting fields or clicking outer canvas)
    // to exit inline text editing or climb to parent container frame (Figma behavior).
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (this.isEditingText) {
          this.exitTextEditMode();
          return;
        }
        if (this.activeMoveableUnit) {
          this.selectParentUnit(this.activeMoveableUnit);
          return;
        }
      }

      this.handleHistoryShortcut(e, document.activeElement as HTMLElement | null);
    });

    // Ctrl/Cmd + wheel zooms the canvas, including when the pointer sits over the iframe.
    this.containerElement.addEventListener('wheel', (e) => this.handleZoomWheel(e), { passive: false });

    this.element.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (
        target === this.element ||
        target === this.containerElement ||
        target === this.overlayLayer
      ) {
        this.exitTextEditMode();
        this.clearSelection();
        this.events.onSelectElement(null);
        this.events.onSelectBlock(null);
        this.emitLayersUpdate();
      }
    });

    // Parent window pointermove/mouseup listeners for 60fps custom Figma Pointer Drag & Image Resize
    // Coalesce mousemove to at most one drag update per animation frame (no redundant work at 120Hz+ mice)
    window.addEventListener('mousemove', (e) => {
      if (this.activeColumnResize) {
        this.handleColumnResizeMove(e.clientX);
        return;
      }
      if (this.activeElementResize) {
        this.handleElementResizeMove(e.clientX, e.clientY);
        return;
      }
      if (!this.pointerDragCandidate) return;
      this.pendingMove = { x: e.clientX, y: e.clientY };
      if (this.moveRaf) return;
      this.moveRaf = requestAnimationFrame(() => {
        this.moveRaf = 0;
        const p = this.pendingMove;
        if (p && this.pointerDragCandidate) this.handlePointerDragMove(p.x, p.y);
      });
    });

    window.addEventListener('mouseup', () => {
      if (this.activeColumnResize) {
        this.finishColumnResize();
        return;
      }
      if (this.activeElementResize) {
        this.finishElementResize();
        return;
      }
      if (!this.pointerDragCandidate) return;
      this.finishPointerDrag();
    });

    // Parent Overlay HTML5 Drag-Capture Shield handlers (for dragging new items from the Assets Palette)
    this.containerElement.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = this.draggedUnit ? 'move' : 'copy';
      }
      this.updateDropTargetFromClientPoint(e.clientX, e.clientY);
    });

    this.containerElement.addEventListener('dragleave', (e) => {
      const related = e.relatedTarget as Node | null;
      if (!related || !this.containerElement.contains(related)) {
        this.containerElement.classList.remove('drag-over');
        this.clearDropIndicators();
      }
    });

    this.containerElement.addEventListener('drop', (e) => {
      e.preventDefault();
      this.containerElement.classList.remove('drag-over');
      this.overlayLayer.style.pointerEvents = 'none';
      const data = e.dataTransfer?.getData('text/plain') || '';
      this.executeDrop(data);
    });
  }

  /**
   * Handles 60fps pointer movement during a Figma Pointer Drag.
   */
  private handlePointerDragMove(clientX: number, clientY: number): void {
    const cand = this.pointerDragCandidate;
    if (!cand) return;

    const dx = clientX - cand.startX;
    const dy = clientY - cand.startY;
    if (!cand.active) {
      if (Math.hypot(dx, dy) < 5) return;

      // In Pen Edit Mode, or if the user is actively drag-selecting text, NEVER activate container pointer drag!
      if (this.isPenEditMode) {
        this.pointerDragCandidate = null;
        return;
      }
      const ifrDoc = this.iframe.contentDocument;
      const sel = ifrDoc?.getSelection();
      if (sel && !sel.isCollapsed && (sel.toString() || '').trim().length > 0) {
        this.pointerDragCandidate = null;
        return;
      }

      this.selectUnit(
        this.selectedElement && cand.unit.contains(this.selectedElement) ? this.selectedElement : cand.unit,
        cand.unit
      );
      this.removeFloatingToolbar();

      // Threshold exceeded -> activate Figma Pointer Drag!
      cand.active = true;
      this.draggedUnit = cand.unit;
      this.draggedUnit.classList.add('arch-dragging-source');

      // Clear any accidental text selection inside iframe so browser never drags text nodes
      ifrDoc?.getSelection()?.removeAllRanges();
      if (ifrDoc?.activeElement && ifrDoc.activeElement instanceof HTMLElement) {
        ifrDoc.activeElement.blur();
      }

      // Activate parent overlay shield and set grabbing cursor
      this.overlayLayer.style.pointerEvents = 'auto';
      this.overlayLayer.style.cursor = 'grabbing';
      this.containerElement.classList.add('arch-is-dragging');
      document.body.classList.add('arch-canvas-dragging');
      if (ifrDoc?.body) ifrDoc.body.style.cursor = 'grabbing';
    }

    this.updateDropTargetFromClientPoint(clientX, clientY);
  }

  /**
   * Commits or cancels an active Figma Pointer Drag on mouseup.
   */
  private finishPointerDrag(): void {
    const cand = this.pointerDragCandidate;
    this.pointerDragCandidate = null;
    this.pendingMove = null;

    if (!cand || !cand.active) {
      return;
    }

    this.suppressNextClick = cand.startTarget.ownerDocument === this.iframe.contentDocument;
    cand.unit.classList.remove('arch-dragging-source');
    this.overlayLayer.style.pointerEvents = 'none';
    this.removeDragGhost();

    this.executeDrop('arch-move-unit');
    if (this.activeMoveableUnit) {
      this.renderFloatingToolbar(this.activeMoveableUnit, this.selectedElement || this.activeMoveableUnit);
    }
  }

  private removeDragGhost(): void {
    if (this.dragGhostEl) {
      this.dragGhostEl.remove();
      this.dragGhostEl = null;
    }
    this.overlayLayer.style.cursor = '';
    this.containerElement.classList.remove('arch-is-dragging');
    document.body.classList.remove('arch-canvas-dragging');
    const ifrDoc = this.iframe.contentDocument;
    if (ifrDoc?.body) ifrDoc.body.style.cursor = '';
  }

  /**
   * Resizes the active element (image, button, text) live as the user drags an `.arch-resize-handle`.
   */
  private handleElementResizeMove(clientX: number, clientY: number): void {
    const state = this.activeElementResize;
    if (!state) return;

    const deltaX = (clientX - state.startX) * state.dirX;
    const deltaY = (clientY - state.startY) * state.dirY;

    if (!this.dimensionsBadge) {
      const dim = document.createElement('div');
      dim.className = 'arch-dimensions-pill';
      this.overlayLayer.appendChild(dim);
      this.dimensionsBadge = dim;
    }

    if (state.kind === 'image') {
      let nextWidth = state.dirX !== 0
        ? Math.round(Math.max(24, Math.min(state.maxWidth, state.startWidth + deltaX)))
        : Math.round(state.startWidth);
      let nextHeight = state.dirY !== 0
        ? Math.round(Math.max(20, state.startHeight + deltaY))
        : Math.round(state.startHeight);

      if (state.dirX !== 0 && state.dirY !== 0) {
        const widthScale = nextWidth / state.startWidth;
        const heightScale = nextHeight / state.startHeight;
        const scale = Math.abs(widthScale - 1) >= Math.abs(heightScale - 1) ? widthScale : heightScale;
        const boundedScale = Math.max(
          Math.max(24 / state.startWidth, 20 / state.startHeight),
          Math.min(state.maxWidth / state.startWidth, scale)
        );
        nextWidth = Math.round(state.startWidth * boundedScale);
        nextHeight = Math.round(state.startHeight * boundedScale);
      }

      ImageAdapter.setDimensions(state.target, nextWidth, nextHeight, state.unit);
      this.dimensionsBadge.textContent = `${nextWidth} × ${nextHeight}`;
    } else if (state.kind === 'button') {
      const nextWidth = Math.round(Math.max(40, Math.min(state.maxWidth, state.startWidth + deltaX)));
      ButtonAdapter.setWidth(state.target, `${nextWidth}px`, state.unit);
      if (state.dirY !== 0 && state.startPadY !== undefined) {
        const nextPadY = Math.round(Math.max(4, Math.min(48, state.startPadY + deltaY)));
        ButtonAdapter.setPaddingY(state.target, `${nextPadY}px`, state.unit);
      }
      const rect = state.target.getBoundingClientRect();
      this.dimensionsBadge.textContent = `${nextWidth} × ${Math.round(rect.height)}`;
    } else if (state.kind === 'text') {
      if (state.mode === 'font' && state.startFontSize !== undefined) {
        const combinedDelta = (deltaX + deltaY) / 2;
        const nextSize = Math.round(Math.max(10, Math.min(96, state.startFontSize + combinedDelta / 8)));
        TextAdapter.setFontSize(state.target, `${nextSize}px`, this.viewportMode, state.unit);
        const rect = state.target.getBoundingClientRect();
        this.dimensionsBadge.textContent = `Font: ${nextSize}px (${Math.round(rect.width)} × ${Math.round(rect.height)})`;
      } else {
        const nextWidth = Math.round(Math.max(60, Math.min(state.maxWidth, state.startWidth + deltaX)));
        TextAdapter.setWidth(state.target, `${nextWidth}px`, state.unit);
        this.dimensionsBadge.textContent = `Width: ${nextWidth}px`;
      }
    }

    this.positionFloatingToolbar(state.unit, this.floatingToolbar || undefined);

    const targetRect = state.target.getBoundingClientRect();
    const containerRect = this.containerElement.getBoundingClientRect();
    this.dimensionsBadge.style.left = `${targetRect.left - containerRect.left + targetRect.width / 2}px`;
    this.dimensionsBadge.style.top = `${Math.max(4, targetRect.top - containerRect.top - 24)}px`;
  }

  /**
   * Commits an interactive element resize operation and syncs the Inspector & history.
   */
  private finishElementResize(): void {
    const state = this.activeElementResize;
    if (!state) return;
    this.activeElementResize = null;
    this.suppressNextClick = true;
    this.overlayLayer.style.pointerEvents = 'none';

    if (this.dimensionsBadge) {
      this.dimensionsBadge.remove();
      this.dimensionsBadge = null;
    }
    if (this.selectionOverlay) {
      this.selectionOverlay.remove();
      this.selectionOverlay = null;
    }

    this.selectUnit(state.target, state.unit);
    this.adjustHeight();
    this.onStructureChanged();
  }

  /**
   * Resizes two adjacent columns live as the user drags a column boundary `.arch-col-resize-handle`.
   */
  private handleColumnResizeMove(clientX: number): void {
    const state = this.activeColumnResize;
    if (!state) return;

    const deltaX = clientX - state.startX;
    const minWidthPx = 35;

    let nextLeftWidth = state.leftStartWidth + deltaX;
    let nextRightWidth = state.rightStartWidth - deltaX;

    if (nextLeftWidth < minWidthPx) {
      nextLeftWidth = minWidthPx;
      nextRightWidth = state.pairTotalWidth - minWidthPx;
    } else if (nextRightWidth < minWidthPx) {
      nextRightWidth = minWidthPx;
      nextLeftWidth = state.pairTotalWidth - minWidthPx;
    }

    const ratio = nextLeftWidth / state.pairTotalWidth;
    const newLeftPct = Math.round(ratio * state.pairTotalPct * 10) / 10;
    const newRightPct = Math.round((state.pairTotalPct - newLeftPct) * 10) / 10;

    ColumnLayoutAdapter.setColumnPairWidths(state.leftCol, state.rightCol, newLeftPct, newRightPct);

    this.positionFloatingToolbar(state.row);

    if (!this.dimensionsBadge) {
      const dim = document.createElement('div');
      dim.className = 'arch-dimensions-pill';
      this.overlayLayer.appendChild(dim);
      this.dimensionsBadge = dim;
    }

    this.dimensionsBadge.textContent = `${Math.round(newLeftPct)}% | ${Math.round(newRightPct)}%`;
    const handleRect = state.handle.getBoundingClientRect();
    const containerRect = this.containerElement.getBoundingClientRect();
    this.dimensionsBadge.style.left = `${handleRect.left - containerRect.left + handleRect.width / 2}px`;
    this.dimensionsBadge.style.top = `${Math.max(4, handleRect.top - containerRect.top - 24)}px`;
  }

  /**
   * Commits an interactive column resize operation and syncs empty column placeholders & history.
   */
  private finishColumnResize(): void {
    const state = this.activeColumnResize;
    if (!state) return;

    state.handle.classList.remove('active');
    this.activeColumnResize = null;
    this.suppressNextClick = true;
    this.overlayLayer.style.pointerEvents = 'none';

    if (this.dimensionsBadge) {
      this.dimensionsBadge.remove();
      this.dimensionsBadge = null;
    }
    if (this.selectionOverlay) {
      this.selectionOverlay.remove();
      this.selectionOverlay = null;
    }

    const ifrDoc = this.iframe.contentDocument;
    if (ifrDoc) {
      ensureEmptyColumnPlaceholders(ifrDoc);
    }

    this.selectUnit(state.leftCol, state.row);
    this.adjustHeight();
    this.onStructureChanged();
  }

  /**
   * Resolves the drop target inside the iframe from parent-window `(clientX, clientY)` coordinates.
   */
  private updateDropTargetFromClientPoint(clientX: number, clientY: number): void {
    const ifrDoc = this.iframe.contentDocument;
    if (!ifrDoc || !ifrDoc.body) return;

    const iframeRect = this.iframe.getBoundingClientRect();
    const x = clientX - iframeRect.left;
    const y = clientY - iframeRect.top;

    if (x < 0 || y < 0 || x > iframeRect.width || y > iframeRect.height) return;

    const hitEl = ifrDoc.elementFromPoint(x, y) as HTMLElement | null;
    if (!hitEl) return;

    this.updateDropTargetForElement(hitEl, x, y);
  }

  /**
   * Updates the Figma Auto-Layout Insertion Line and Live Column Displacement Preview on the compatible target unit.
   */
  public updateDropTargetForElement(rawTarget: HTMLElement, iframeRelativeX: number, iframeRelativeY: number): void {
    const preserveSourceUnit = Boolean(this.draggedUnit);
    const effectiveDragged = this.draggedUnit;
    let targetUnit = effectiveDragged
      ? resolveCompatibleDropTarget(effectiveDragged, rawTarget, preserveSourceUnit)
      : this.findMoveableUnit(rawTarget);
    if (!effectiveDragged && targetUnit) {
      const singleCellSlot = findSingleCellDropSlot(rawTarget);
      if (singleCellSlot && !singleCellSlot.contains(targetUnit)) {
        targetUnit = singleCellSlot;
      }
    }

    const sourceCol = effectiveDragged
      ? (isColumnElement(effectiveDragged) ? effectiveDragged : findEnclosingColumn(effectiveDragged))
      : null;
    const isSiblingColSwap = Boolean(
      sourceCol &&
      targetUnit &&
      isColumnElement(targetUnit) &&
      sourceCol !== targetUnit &&
      sourceCol.parentElement === targetUnit.parentElement
    );
    const activeMoveUnit = isSiblingColSwap && sourceCol ? sourceCol : effectiveDragged;

    const isHorizontalDrag = activeMoveUnit ? detectAxis(activeMoveUnit) === 'horizontal' : false;

    // Oscillation-free untransformed slot hit-testing during horizontal drag:
    // (columns, menu links with display:inline-block, social icon strips, etc.)
    if (
      activeMoveUnit &&
      isHorizontalDrag &&
      activeMoveUnit.parentElement &&
      (activeMoveUnit.parentElement.contains(rawTarget) || rawTarget.contains(activeMoveUnit.parentElement))
    ) {
      const peers = getMoveableSiblings(activeMoveUnit);
      this.cacheSiblingSlots(peers);
      if (peers.length >= 2 && this.getSlotRect(peers[0]).width > 0) {
        const hitCol = peers.find((col) => {
          const r = this.getSlotRect(col);
          return iframeRelativeX >= r.left && iframeRelativeX <= r.right;
        });
        if (hitCol === activeMoveUnit) {
          this.clearDropIndicators(true);
          this.hoveredDropTarget = null;
          return;
        }
        if (hitCol) {
          targetUnit = hitCol;
        }
      }
    }

    // Same for vertical drag (rows / blocks): hit-test the pointer against each sibling's cached untransformed slot.
    if (activeMoveUnit && !isHorizontalDrag && activeMoveUnit.parentElement) {
      const peers = getMoveableSiblings(activeMoveUnit);
      this.cacheSiblingSlots(peers);
      const parentRect = activeMoveUnit.parentElement.getBoundingClientRect();
      if (
        peers.length >= 2 &&
        parentRect.width > 0 &&
        iframeRelativeX >= parentRect.left &&
        iframeRelativeX <= parentRect.right &&
        iframeRelativeY >= parentRect.top &&
        iframeRelativeY <= parentRect.bottom
      ) {
        const hit = peers.find((p) => {
          const r = this.getSlotRect(p);
          return iframeRelativeY >= r.top && iframeRelativeY <= r.bottom;
        });
        if (hit === activeMoveUnit) {
          this.clearDropIndicators(true);
          this.hoveredDropTarget = null;
          return;
        }
        if (hit) {
          const isTargetEmptySlot = Boolean(
            targetUnit &&
              (targetUnit.classList.contains('arch-empty-col-placeholder') ||
                isColumnElement(targetUnit) ||
                targetUnit.querySelector('.arch-empty-col-placeholder, [data-arch-placeholder]'))
          );
          const isRawTargetPlaceholder = Boolean(
            rawTarget.closest('.arch-empty-col-placeholder, [data-arch-placeholder]') ||
              findEnclosingColumn(rawTarget)?.querySelector('.arch-empty-col-placeholder')
          );
          const isHitEmptyRow = Boolean(
            hit.querySelector('.arch-empty-col-placeholder, [data-arch-placeholder]')
          );

          if (isTargetEmptySlot || isRawTargetPlaceholder || isHitEmptyRow) {
            // Keep `targetUnit` as resolved (the empty column slot) or find the column inside `hit`
            if (!targetUnit || targetUnit === hit || isRowElement(targetUnit)) {
              const cols = Array.from(hit.querySelectorAll<HTMLElement>('td.column, th.column, div.column'));
              if (cols.length > 0) {
                const matchingCol =
                  cols.find((c) => {
                    const r = this.getSlotRect(c);
                    return iframeRelativeX >= r.left && iframeRelativeX <= r.right;
                  }) || cols[0];
                targetUnit = matchingCol;
              }
            }
          } else {
            // Entry threshold on tall neighbors (`height >= 140px`): require crossing at least 15% (up to 24px)
            // past the shared edge before flipping the slot, preventing 1px boundary jumps.
            const r = this.getSlotRect(hit);
            const sIdx = peers.indexOf(activeMoveUnit);
            const hIdx = peers.indexOf(hit);
            if (hit !== this.hoveredDropTarget && r.height >= 140 && Math.abs(hIdx - sIdx) === 1) {
              const margin = Math.min(24, r.height * 0.15);
              const entered =
                hIdx > sIdx ? iframeRelativeY >= r.top + margin : iframeRelativeY <= r.bottom - margin;
              if (!entered) {
                return;
              }
            }
            targetUnit = hit;
          }
        } else if (this.hoveredDropTarget && peers.includes(this.hoveredDropTarget)) {
          return; // pointer in a gap between siblings: keep the current slot (no flicker)
        }
      }
    }

    if (
      !targetUnit ||
      targetUnit === this.draggedUnit ||
      targetUnit === activeMoveUnit ||
      targetUnit.tagName.toLowerCase() === 'body'
    ) {
      if (
        activeMoveUnit &&
        (targetUnit === this.draggedUnit || targetUnit === activeMoveUnit)
      ) {
        this.clearDropIndicators(true);
        this.hoveredDropTarget = null;
      }
      return;
    }

    let rect = this.getSlotRect(targetUnit);
    const placeholderEl = targetUnit.classList.contains('arch-empty-col-placeholder')
      ? targetUnit
      : targetUnit.querySelector<HTMLElement>('.arch-empty-col-placeholder, [data-arch-placeholder]');
    if (placeholderEl) {
      rect = this.getSlotRect(placeholderEl);
    }

    const isHorizontalInitial =
      Boolean(targetUnit && activeMoveUnit && detectAxis(targetUnit) === 'horizontal' && isHorizontalDrag);
    let isBefore = isHorizontalInitial
      ? iframeRelativeX < rect.left + rect.width / 2
      : iframeRelativeY < rect.top + rect.height / 2;

    // When moving an element from a sibling column (e.g. image) into another column (e.g. text),
    // automatically escalate to swapping the columns if the dropping position is after text!
    const targetCol = isColumnElement(targetUnit) ? targetUnit : findEnclosingColumn(targetUnit);
    const isSiblingCol = Boolean(
      sourceCol &&
      targetCol &&
      sourceCol !== targetCol &&
      (sourceCol.parentElement === targetCol.parentElement ||
        sourceCol.closest('table.row, section') === targetCol.closest('table.row, section'))
    );

    let effectiveActiveUnit = activeMoveUnit;
    let isHorizontal = isHorizontalInitial;

    const isImageDrag = Boolean(
      effectiveDragged && (
        isColumnElement(effectiveDragged) ||
        isImageComponent(effectiveDragged) ||
        Boolean(effectiveDragged.querySelector('img') && !effectiveDragged.querySelector('p, h1, h2, h3, h4, h5, h6'))
      )
    );

    if (isSiblingCol && sourceCol && targetCol && (isColumnElement(targetUnit) || (isImageDrag && !isBefore))) {
      targetUnit = targetCol;
      effectiveActiveUnit = sourceCol;
      isHorizontal = true;
      rect = this.getSlotRect(targetCol);
    }

    // If dragging onto a sibling in the same container (e.g. 2-column or 3-column horizontal reorder,
    // or adjacent row swap), always show the Figma insertion line on the directional target edge!
    if (effectiveActiveUnit && effectiveActiveUnit.parentElement === targetUnit.parentElement) {
      const peers = getMoveableSiblings(effectiveActiveUnit);
      const sIdx = peers.indexOf(effectiveActiveUnit);
      const tIdx = peers.indexOf(targetUnit);
      if (sIdx !== -1 && tIdx !== -1 && sIdx !== tIdx) {
        isBefore = sIdx > tIdx;
      }
    }

    const nextPosition = isBefore ? 'before' : 'after';

    // Perf: pointer moved but the drop slot is unchanged -> skip all DOM/layout work for this frame.
    if (
      this.hoveredDropTarget === targetUnit &&
      this.hoveredDropPosition === nextPosition &&
      this.dropMemoDragged === activeMoveUnit &&
      this.dropIndicatorEl
    ) {
      return;
    }
    this.dropMemoDragged = activeMoveUnit;

    this.clearDropIndicators(false, true);
    this.hoveredDropTarget = targetUnit;
    this.hoveredDropPosition = nextPosition;

    const isTargetEmptySlot = Boolean(
      targetUnit.classList.contains('arch-empty-col-placeholder') ||
        targetUnit.querySelector('.arch-empty-col-placeholder, [data-arch-placeholder]')
    );

    const isDisplacingSiblings = Boolean(
      !isTargetEmptySlot &&
      effectiveActiveUnit &&
        effectiveActiveUnit.parentElement === targetUnit.parentElement &&
        detectAxis(effectiveActiveUnit) === detectAxis(targetUnit)
    );

    if (isDisplacingSiblings && effectiveActiveUnit) {
      this.applySiblingDisplacementPreview(effectiveActiveUnit, targetUnit, this.hoveredDropPosition);
    } else {
      this.clearColumnDisplacementPreview(true);
      if (isBefore) {
        targetUnit.classList.add('arch-drop-line-top');
      } else {
        targetUnit.classList.add('arch-drop-line-bottom');
      }
    }

    const ifrDoc = this.iframe.contentDocument;
    if (ifrDoc) {
      ifrDoc.querySelectorAll('.arch-drop-hover').forEach((el) => el.classList.remove('arch-drop-hover'));
      if (targetUnit.classList.contains('arch-empty-col-placeholder')) {
        targetUnit.classList.add('arch-drop-hover');
      } else {
        const ph = targetUnit.querySelector<HTMLElement>('.arch-empty-col-placeholder');
        if (ph) ph.classList.add('arch-drop-hover');
      }
    }

    this.renderFigmaDropIndicator(targetUnit, rect, isBefore, isHorizontal);
  }

  /**
   * Snapshots the true untransformed `getBoundingClientRect()` of each sibling in `els`
   * before any CSS transition/transform is applied, preventing mid-transition `getBoundingClientRect()` drift.
   */
  private cacheSiblingSlots(els: HTMLElement[]): void {
    const win = this.iframe.contentWindow;
    const scrollX = win?.scrollX || 0;
    const scrollY = win?.scrollY || 0;
    for (const el of els) {
      if (this.slotRectCache.has(el)) continue;
      if (el.dataset.archDisplaceX || el.dataset.archDisplaceY) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) {
        this.slotRectCache.set(el, {
          rect: {
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
            x: r.left,
            y: r.top,
            toJSON: () => ({})
          } as DOMRect,
          scrollX,
          scrollY
        });
      }
    }
  }

  /**
   * Untransformed layout slot rect of `el`.
   * Uses `slotRectCache` so active 200ms CSS transitions never corrupt hit-testing or displacement distances.
   */
  private getSlotRect(el: HTMLElement): DOMRect {
    const cached = this.slotRectCache.get(el);
    if (cached) {
      const win = this.iframe.contentWindow;
      const dScrollX = (win?.scrollX || 0) - cached.scrollX;
      const dScrollY = (win?.scrollY || 0) - cached.scrollY;
      if (dScrollX === 0 && dScrollY === 0) {
        return cached.rect;
      }
      return {
        left: cached.rect.left - dScrollX,
        right: cached.rect.right - dScrollX,
        top: cached.rect.top - dScrollY,
        bottom: cached.rect.bottom - dScrollY,
        width: cached.rect.width,
        height: cached.rect.height,
        x: cached.rect.left - dScrollX,
        y: cached.rect.top - dScrollY,
        toJSON: () => ({})
      } as DOMRect;
    }

    const r = el.getBoundingClientRect();
    const dx = parseFloat(el.dataset.archDisplaceX || '0') || 0;
    const dy = parseFloat(el.dataset.archDisplaceY || '0') || 0;
    if (!dx && !dy && (r.width > 0 || r.height > 0)) {
      this.cacheSiblingSlots([el]);
      return r;
    }
    if ((!dx && !dy) || (r.width <= 0 && r.height <= 0)) return r;
    return {
      left: r.left - dx,
      right: r.right - dx,
      top: r.top - dy,
      bottom: r.bottom - dy,
      width: r.width,
      height: r.height
    } as DOMRect;
  }

  /**
   * Figma Auto-Layout style live displacement of same-parent siblings while dragging
   * (`transform: translate3d`, GPU-composited, 200ms ease):
   * - Columns move horizontally (axis `x`); Rows / Blocks move vertically (axis `y`).
   * - Uses cached untransformed slot endpoints so items of unequal heights/widths never drift or overshoot.
   */
  private applySiblingDisplacementPreview(
    dragged: HTMLElement,
    target: HTMLElement,
    position: 'before' | 'after'
  ): void {
    const axis: 'x' | 'y' = detectAxis(dragged) === 'horizontal' ? 'x' : 'y';
    const items = getMoveableSiblings(dragged);
    const dragIdx = items.indexOf(dragged);
    const targetIdx = items.indexOf(target);
    if (dragIdx === -1 || targetIdx === -1 || dragIdx === targetIdx) {
      this.clearColumnDisplacementPreview(true);
      return;
    }

    const insertBeforeIdx = position === 'before' ? targetIdx : targetIdx + 1;
    const destIdx =
      insertBeforeIdx === dragIdx || insertBeforeIdx === dragIdx + 1
        ? targetIdx
        : insertBeforeIdx > dragIdx
          ? insertBeforeIdx - 1
          : insertBeforeIdx;

    const key = `${axis}:${dragIdx}:${destIdx}`;
    if (this.displaceKey === key) return;
    this.displaceKey = key;

    // 1. Snapshot all sibling slots BEFORE touching any transform/dataset attributes
    this.cacheSiblingSlots(items);
    const slots = items.map((el) => this.getSlotRect(el));
    const hasGeometry = axis === 'x' ? slots[dragIdx].width > 0 : slots[dragIdx].height > 0;

    let bypassedDelta = 0;
    let draggedDelta = 0;

    if (hasGeometry) {
      const sizeOf = (s: DOMRect) => (axis === 'x' ? s.width : s.height);
      const startOf = (s: DOMRect) => (axis === 'x' ? s.left : s.top);
      const endOf = (s: DOMRect) => (axis === 'x' ? s.right : s.bottom);
      const dragSize = sizeOf(slots[dragIdx]);

      if (destIdx < dragIdx) {
        bypassedDelta = Math.round(dragSize);
        draggedDelta = Math.round(startOf(slots[destIdx]) - startOf(slots[dragIdx]));
      } else {
        bypassedDelta = Math.round(-dragSize);
        draggedDelta = Math.round((endOf(slots[destIdx]) - dragSize) - startOf(slots[dragIdx]));
      }
    } else {
      // Fallback for zero-layout environments (e.g. jsdom without mocked rects)
      const fallbackAdvance = (el: HTMLElement): number => {
        if (axis === 'x') {
          if (el.offsetWidth > 0) return el.offsetWidth;
          const wRaw = el.getAttribute('width') || el.style.width || '';
          const parsed = parseFloat(wRaw);
          if (!isNaN(parsed) && parsed > 0) {
            return wRaw.includes('%') ? Math.round(600 * (parsed / 100)) : Math.round(parsed);
          }
          return Math.round(600 / items.length);
        }
        return el.offsetHeight || 60;
      };
      const dragSize = fallbackAdvance(dragged);
      if (destIdx < dragIdx) {
        bypassedDelta = dragSize;
        draggedDelta = -items.slice(destIdx, dragIdx).reduce((s, c) => s + fallbackAdvance(c), 0);
      } else {
        bypassedDelta = -dragSize;
        draggedDelta = items.slice(dragIdx + 1, destIdx + 1).reduce((s, c) => s + fallbackAdvance(c), 0);
      }
    }

    items.forEach((el, i) => {
      el.classList.add('arch-col-displace-ready');
      let d = 0;
      if (destIdx < dragIdx) {
        if (i >= destIdx && i < dragIdx) d = bypassedDelta;
        else if (i === dragIdx) d = draggedDelta;
      } else if (i > dragIdx && i <= destIdx) {
        d = bypassedDelta;
      } else if (i === dragIdx) {
        d = draggedDelta;
      }

      delete el.dataset.archDisplaceX;
      delete el.dataset.archDisplaceY;
      if (d !== 0) {
        el.style.transform = axis === 'x' ? `translate3d(${d}px, 0, 0)` : `translate3d(0, ${d}px, 0)`;
        el.dataset[axis === 'x' ? 'archDisplaceX' : 'archDisplaceY'] = `${d}`;
        el.dataset.archDisplaced = axis === 'x' ? (d > 0 ? 'right' : 'left') : d > 0 ? 'down' : 'up';
      } else {
        el.style.removeProperty('transform');
        delete el.dataset.archDisplaced;
      }
    });
  }

  /**
   * Clears live displacement transforms.
   * - When `keepTransition = true` (e.g. pointer moved back to home slot), keeps `.arch-col-displace-ready`
   *   so items smoothly glide back to `0px`.
   * - When `keepTransition = false` (e.g. on drop commit), removes transition classes and inline transforms immediately.
   */
  private clearColumnDisplacementPreview(keepTransition = false): void {
    this.displaceKey = '';
    if (!keepTransition) {
      this.slotRectCache.clear();
    }
    const ifrDoc = this.iframe.contentDocument;
    if (!ifrDoc) return;
    ifrDoc
      .querySelectorAll<HTMLElement>('.arch-col-displace-ready, .arch-col-flip-invert, [data-arch-displaced]')
      .forEach((col) => {
        if (!keepTransition) {
          col.classList.remove('arch-col-displace-ready', 'arch-col-flip-invert');
        }
        col.style.removeProperty('transform');
        if (!col.getAttribute('style')?.trim()) {
          col.removeAttribute('style');
        }
        delete col.dataset.archDisplaceX;
        delete col.dataset.archDisplaceY;
        delete col.dataset.archDisplaced;
      });
  }

  /**
   * Renders the crisp Figma `#0d99ff` Auto-Layout Insertion Line with circular end-caps and slot pill in `overlayLayer`.
   */
  private renderFigmaDropIndicator(
    _targetUnit: HTMLElement,
    unitRect: DOMRect,
    isBefore: boolean,
    isHorizontal: boolean
  ): void {
    const iframeRect = this.iframe.getBoundingClientRect();
    const containerRect = this.containerElement.getBoundingClientRect();
    const offsetX = iframeRect.left - containerRect.left;
    const offsetY = iframeRect.top - containerRect.top;

    const ind = document.createElement('div');
    ind.className = `arch-figma-drop-indicator ${isHorizontal ? 'arch-figma-drop-indicator--vertical' : ''}`;

    ind.innerHTML = `<span class="arch-figma-drop-pill">Drop Here</span>`;

    const hasPlaceholder = Boolean(
      _targetUnit.classList.contains('arch-empty-col-placeholder') ||
        _targetUnit.querySelector('.arch-empty-col-placeholder, [data-arch-placeholder]')
    );

    if (hasPlaceholder) {
      const y = offsetY + unitRect.top + unitRect.height / 2;
      ind.style.left = `${offsetX + unitRect.left + 8}px`;
      ind.style.top = `${y}px`;
      ind.style.width = `${Math.max(40, unitRect.width - 16)}px`;
    } else if (isHorizontal) {
      const x = offsetX + (isBefore ? unitRect.left : unitRect.right);
      ind.style.left = `${x}px`;
      ind.style.top = `${offsetY + unitRect.top}px`;
      ind.style.height = `${Math.max(24, unitRect.height)}px`;
    } else {
      const y = offsetY + (isBefore ? unitRect.top : unitRect.bottom);
      ind.style.left = `${offsetX + unitRect.left}px`;
      ind.style.top = `${y}px`;
      ind.style.width = `${Math.max(40, unitRect.width)}px`;
    }

    this.overlayLayer.appendChild(ind);
    this.dropIndicatorEl = ind;
  }

  /**
   * Executes a drop operation (either moving `this.draggedUnit` or inserting a block/row from the Assets Palette).
   */
  public executeDrop(data: string): void {
    const targetUnit = this.hoveredDropTarget;
    const position = this.hoveredDropPosition;
    this.clearDropIndicators();
    this.hoveredDropTarget = null;

    // Case 1: Reordering an existing unit on canvas
    if (this.draggedUnit) {
      const source = this.draggedUnit;
      this.draggedUnit = null;
      source.classList.remove('arch-dragging-source');
      if (targetUnit && source !== targetUnit) {
        const sourceCol = isColumnElement(source) ? source : findEnclosingColumn(source);
        const targetCol = isColumnElement(targetUnit) ? targetUnit : findEnclosingColumn(targetUnit);
        const isSiblingCol = Boolean(
          sourceCol &&
          targetCol &&
          sourceCol !== targetCol &&
          (sourceCol.parentElement === targetCol.parentElement ||
            sourceCol.closest('table.row, section') === targetCol.closest('table.row, section'))
        );
        const isImageDrag = Boolean(
          source && (
            isColumnElement(source) ||
            isImageComponent(source) ||
            Boolean(source.querySelector('img') && !source.querySelector('p, h1, h2, h3, h4, h5, h6'))
          )
        );
        const shouldSwapCols = isSiblingCol && (isColumnElement(targetUnit) || (isImageDrag && position === 'after'));
        const moveSource = (shouldSwapCols && sourceCol) ? sourceCol : source;
        const moveTarget = (shouldSwapCols && targetCol) ? targetCol : targetUnit;
        const snapshotBefore = this.getCleanHTML();
        const moved = moveUnitToTarget(moveSource, moveTarget, position, true);
        if (moved) {
          const ifrDoc = this.iframe.contentDocument;
          if (ifrDoc && !validateEmailStructure(ifrDoc).valid) {
            this.update({ version: '1.0', settings: {} as any, blocks: [], rawHtml: snapshotBefore }, null, true);
            return;
          }
          const nextSelectable =
            this.selectedElement && moveSource.contains(this.selectedElement) ? this.selectedElement : moveSource;
          this.selectUnit(nextSelectable, moveSource);
          this.onStructureChanged();
        }
      } else {
        const nextSelectable =
          this.selectedElement && source.contains(this.selectedElement) ? this.selectedElement : source;
        this.selectUnit(nextSelectable, source);
      }
      return;
    }

    // Case 2: Dropping a multi-column Row Layout from the palette
    if (data.startsWith('arch-row:') || data.startsWith('row:')) {
      const layout = data.replace(/^(arch-)?row:/, '') as RowLayoutType;
      this.insertRowLayout(layout, targetUnit, position);
      return;
    }

    // Case 2b: Dropping a modular Section from the palette
    if (data.startsWith('arch-section:') || data.startsWith('section:')) {
      const sectionId = data.replace(/^(arch-)?section:/, '');
      const section = this.events.onResolveSection?.(sectionId);
      if (section) {
        if (section.html) {
          this.insertRowLayout(section.html, targetUnit, position);
          return;
        } else if (this.events.onResolveSectionHtml) {
          this.events.onResolveSectionHtml(section).then((html) => {
            if (html) {
              this.insertRowLayout(html, targetUnit, position);
            }
          });
          return;
        }
      }
    }

    // Case 3: Dropping a content block from the palette
    if (data && data !== 'arch-move-unit') {
      const blockType = (data.startsWith('arch-block:') ? 'button' : data) as BlockType;
      let targetIdx = -1;
      if (targetUnit && targetUnit.parentElement) {
        const peers = getMoveableSiblings(targetUnit);
        const refIdx = peers.indexOf(targetUnit);
        if (refIdx !== -1) {
          targetIdx = position === 'before' ? refIdx : refIdx + 1;
        }
      }
      this.insertBlock(blockType, targetUnit, position);
      if (this.events.onInsertBlockAt && targetIdx !== -1) {
        this.events.onInsertBlockAt(blockType, targetIdx);
      }
    }
  }

  /**
   * Renders or updates the email template inside the isolated canvas iframe.
   */
  public update(doc: EmailDocument, _selectedBlockId: string | null, forceRewrite = false): void {
    const hasBlocks = doc.blocks && doc.blocks.length > 0;
    const hasRawHtml = typeof doc.rawHtml === 'string' && doc.rawHtml.trim().length > 0;

    if (!hasBlocks && !hasRawHtml) {
      this.clearSelection();
      this.lastRenderedHtml = '';
      this.frameMeta = undefined;
      const ifrDoc = this.iframe.contentDocument;
      if (ifrDoc && ifrDoc.body) {
        ifrDoc.body.innerHTML = '';
      }
      this.containerElement.querySelector('.arch-canvas-empty')?.remove();
      this.iframe.style.display = 'none';
      this.overlayLayer.style.display = 'none';
      this.emitLayersUpdate();
      return;
    }

    this.containerElement.querySelector('.arch-canvas-empty')?.remove();
    this.iframe.style.display = '';
    this.overlayLayer.style.display = '';

    if (!this.containerElement.contains(this.iframe)) {
      this.containerElement.innerHTML = '';
      this.containerElement.appendChild(this.iframe);
      this.containerElement.appendChild(this.overlayLayer);
    }

    const htmlToRender =
      doc.rawHtml && doc.rawHtml.trim() ? doc.rawHtml : compileToEmailHtml(doc);

    if (!forceRewrite && this.lastRenderedHtml === htmlToRender && this.iframe.contentDocument?.body) {
      this.emitLayersUpdate();
      return;
    }
    this.lastRenderedHtml = htmlToRender;

    // 1. Extract frame metadata (DOCTYPE, leading comments, <html xmlns:v ...>)
    this.frameMeta = extractFrameMeta(htmlToRender);

    // 2. Sanitize dangerous scripts/handlers while preserving styles, VML, and MSO comments
    const safeHtml = sanitizeEmailHtml(htmlToRender);

    // 3. Tokenize block-level template tags ({% ... %}, {{#...}}) so table parsing never foster-parents them
    const tokenized = tokenizeTemplateTags(safeHtml, this.frameMeta.tokens);

    const ifrDoc = this.iframe.contentDocument;
    if (!ifrDoc) return;

    // NOTE: In real browsers (Chrome/Firefox/Safari), `ifrDoc.open()` wipes all event listeners
    // registered on `ifrDoc` and `contentWindow` while keeping the same `Document` reference!
    ifrDoc.open();
    ifrDoc.write(tokenized.html);
    ifrDoc.close();

    // 4. Defense-in-depth DOM sanitization pass
    sanitizeDomTree(ifrDoc);

    // 5. Inject lightweight Figma outline CSS into iframe head (stripped on export)
    this.injectEditorStyles(ifrDoc);

    // 6. Enable single-host direct typing on text leaves
    this.enableDirectEditing(ifrDoc);

    // 7. Always bind delegated iframe events after `ifrDoc.open()/write()/close()`
    this.bindIframeEvents(ifrDoc);
    if (this.spellcheck) this.runSpellcheck();

    this.adjustHeight();
    this.emitLayersUpdate();
  }

  /**
   * Injects crisp Figma `#0d99ff` frame & selection outlines into the iframe (stripped cleanly on export).
   */
  private injectEditorStyles(doc: Document): void {
    if (doc.getElementById('arch-canvas-editor-style')) return;

    const styleEl = doc.createElement('style');
    styleEl.id = 'arch-canvas-editor-style';
    styleEl.textContent = `
      /* Font weight fallbacks: supply genuine 300 (Light) and 600 (Semibold) for system web fonts */
      @font-face {
        font-family: 'Arial';
        font-style: normal;
        font-weight: 300;
        src: local('Segoe UI Light'), local('Roboto Light'), local('Helvetica Neue Light'), local('Arial-Light'), local('Arimo Light'), sans-serif;
      }
      @font-face {
        font-family: 'Arial';
        font-style: normal;
        font-weight: 600;
        src: local('Segoe UI Semibold'), local('Roboto Medium'), local('Helvetica Neue Medium'), local('Arial-SemiBold'), local('Arimo SemiBold'), sans-serif;
      }
      @font-face {
        font-family: 'Georgia';
        font-style: normal;
        font-weight: 300;
        src: local('Georgia Pro Light'), local('Segoe UI Light'), serif;
      }
      @font-face {
        font-family: 'Georgia';
        font-style: normal;
        font-weight: 600;
        src: local('Georgia Pro Semibold'), local('Segoe UI Semibold'), serif;
      }
      @font-face {
        font-family: 'Times New Roman';
        font-style: normal;
        font-weight: 300;
        src: local('Segoe UI Light'), local('Times New Roman Light'), serif;
      }
      @font-face {
        font-family: 'Times New Roman';
        font-style: normal;
        font-weight: 600;
        src: local('Segoe UI Semibold'), local('Times New Roman Bold'), serif;
      }

      /* Scrollbar fully removed: wheel/touch scrolling still works, but no classic or overlay
         scrollbar reserves space, so the template always gets the full iframe width. */
      html, body {
        overflow-y: auto !important;
        scrollbar-width: none !important;
        -ms-overflow-style: none !important;
      }
      ::-webkit-scrollbar {
        width: 0 !important;
        height: 0 !important;
      }

      *, *:focus, *:focus-visible, [contenteditable], [contenteditable="true"] {
        outline: none !important;
        -webkit-tap-highlight-color: transparent !important;
      }
      body:not(.arch-is-editing-text):not(.arch-pen-edit-mode) [contenteditable="true"]:not(.arch-editing-text) {
        cursor: default !important;
        user-select: none !important;
        -webkit-user-select: none !important;
        caret-color: transparent !important;
      }
      body:not(.arch-is-editing-text):not(.arch-pen-edit-mode) [contenteditable="true"]:not(.arch-editing-text) *:not(.arch-editing-text):not(.arch-editing-text *) {
        cursor: inherit;
        caret-color: transparent !important;
      }
      .arch-editing-text,
      [contenteditable="true"].arch-editing-text {
        cursor: text !important;
        user-select: text !important;
        -webkit-user-select: text !important;
        caret-color: #000000 !important;
        outline: 2px solid #7747ff !important;
        outline-offset: -2px;
        min-height: 1.2em !important;
        display: block;
      }
      td.arch-editing-text,
      th.arch-editing-text {
        display: table-cell !important;
      }
      body.arch-is-editing-text [contenteditable="true"],
      body.arch-is-editing-text p,
      body.arch-is-editing-text h1,
      body.arch-is-editing-text h2,
      body.arch-is-editing-text h3,
      body.arch-is-editing-text h4,
      body.arch-is-editing-text h5,
      body.arch-is-editing-text h6,
      body.arch-is-editing-text li,
      body.arch-is-editing-text blockquote,
      body.arch-is-editing-text td,
      body.arch-is-editing-text div,
      body.arch-pen-edit-mode [contenteditable="true"],
      body.arch-pen-edit-mode p,
      body.arch-pen-edit-mode h1,
      body.arch-pen-edit-mode h2,
      body.arch-pen-edit-mode h3,
      body.arch-pen-edit-mode h4,
      body.arch-pen-edit-mode h5,
      body.arch-pen-edit-mode h6,
      body.arch-pen-edit-mode li,
      body.arch-pen-edit-mode blockquote,
      body.arch-pen-edit-mode td,
      body.arch-pen-edit-mode div {
        user-select: text !important;
        -webkit-user-select: text !important;
        cursor: text !important;
      }
      p[contenteditable="true"]:empty,
      p:empty {
        min-height: 1.4em !important;
        display: block !important;
        width: 100% !important;
      }
      [contenteditable="true"]:empty:not(p):not(h1):not(h2):not(h3):not(h4):not(h5):not(h6) {
        min-height: 1.2em !important;
        display: inline-block;
        min-width: 20px;
      }
      body.arch-pen-edit-mode [contenteditable="true"] {
        cursor: text !important;
      }
      body.arch-pen-edit-mode .arch-editing-text {
        outline: none !important;
      }
      body.arch-is-editing-text ::selection,
      body.arch-pen-edit-mode ::selection {
        background-color: #7747ff !important;
        color: #ffffff !important;
      }
      body.arch-pen-edit-mode .arch-hover-element {
        outline: none !important;
      }
      body.arch-pen-edit-mode .arch-selected-element:not(.arch-editing-text) {
        outline: none !important;
      }
      body.arch-pen-edit-mode .arch-col-displace-ready {
        transition: none !important;
        transform: none !important;
      }
      .arch-editing-text *:not(.arch-selected-element),
      [contenteditable="true"].arch-editing-text *:not(.arch-selected-element) {
        outline: none !important;
        cursor: inherit;
      }
      a.arch-editing-text,
      span.arch-editing-text,
      .arch-editing-text[style*="display: inline-block"],
      .arch-editing-text[style*="display:inline-block"] {
        display: inline-flex !important;
        align-items: center !important;
        line-height: normal !important;
      }
      .arch-editing-text::selection,
      .arch-editing-text *::selection {
        background-color: #7747ff !important;
        color: #ffffff !important;
      }
      .arch-selected-element:not(.arch-has-hovered-child) {
        outline: 2px solid #7747ff !important;
        outline-offset: -2px !important;
      }
      .arch-editing-text.arch-selected-element {
        outline: none !important;
      }
      [contenteditable="true"].arch-selected-element {
        outline: none !important;
      }
      .arch-selected-element.arch-has-hovered-child {
        outline: none !important;
      }
      .arch-hover-element:not(.arch-selected-element) {
        outline: 1.5px solid rgba(119, 71, 255, 0.75) !important;
        outline-offset: -1.5px;
      }
      /* Smart single-outline enforcement: never show borders on parent and child simultaneously */
      .arch-selected-element .arch-selected-element,
      .arch-selected-element .arch-hover-element,
      .arch-hover-element .arch-hover-element,
      .arch-hover-element .arch-selected-element {
        outline: none !important;
      }
      body.arch-canvas-dragging,
      body.arch-canvas-dragging * {
        cursor: grabbing !important;
      }
      .arch-dragging-source {
        opacity: 0.35 !important;
        transition: opacity 0.12s ease !important;
      }
      .arch-col-displace-ready {
        transition: transform 200ms cubic-bezier(0.2, 0, 0, 1) !important;
        will-change: transform !important;
        position: relative !important;
      }
      .arch-col-flip-invert {
        transition: none !important;
        position: relative !important;
      }
      .arch-dragging-source.arch-col-displace-ready {
        opacity: 0.9 !important;
        z-index: 10 !important;
        pointer-events: none !important;
        box-shadow: 0 8px 20px rgba(119, 71, 255, 0.22) !important;
      }
      .arch-drop-line-top {
        box-shadow: inset 0 3px 0 0 #7747ff !important;
      }
      .arch-drop-line-bottom {
        box-shadow: inset 0 -3px 0 0 #7747ff !important;
      }
      table.row-content {
        height: 100% !important;
      }
      table.row-content > tbody,
      table.row-content > tbody > tr {
        height: 100% !important;
      }
      td.column,
      th.column {
        height: 100% !important;
        vertical-align: top !important;
        box-sizing: border-box !important;
      }
      .arch-empty-col-placeholder {
        container-type: inline-size;
        box-sizing: border-box !important;
        border: 1px dashed #cbd5e1 !important;
        background-color: #f8fafc !important;
        border-radius: 0 !important;
        padding: 20px 10px !important;
        text-align: center !important;
        cursor: pointer !important;
        user-select: none !important;
        -webkit-user-select: none !important;
        min-height: 80px !important;
        height: 100% !important;
        display: flex !important;
        flex-direction: column !important;
        align-items: center !important;
        justify-content: center !important;
        gap: 8px !important;
        margin: 0 !important;
        overflow: hidden !important;
        transition: border-color 0.15s ease, background-color 0.15s ease !important;
      }
      .arch-empty-col-placeholder span {
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif !important;
        font-size: 12px !important;
        font-weight: 500 !important;
        color: #64748b !important;
        line-height: 1.3 !important;
        white-space: nowrap !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        max-width: 100% !important;
        padding: 0 4px !important;
      }
      .arch-empty-col-placeholder.arch-empty-col-narrow,
      td[width*="25%"] .arch-empty-col-placeholder {
        padding: 20px 6px !important;
        min-height: 80px !important;
        gap: 0 !important;
      }
      .arch-empty-col-placeholder.arch-empty-col-narrow span,
      td[width*="25%"] .arch-empty-col-placeholder span {
        display: none !important;
      }
      @container (max-width: 170px) {
        .arch-empty-col-placeholder span {
          display: none !important;
        }
        .arch-empty-col-placeholder {
          padding: 20px 6px !important;
          min-height: 80px !important;
          gap: 0 !important;
        }
      }
      .arch-empty-col-placeholder:hover,
      .arch-empty-col-placeholder.arch-hover-element,
      .arch-empty-col-placeholder.arch-drop-hover {
        border-color: #7747ff !important;
        background-color: #f5f3ff !important;
      }
      .arch-empty-col-placeholder.arch-drop-hover svg,
      .arch-empty-col-placeholder:hover svg {
        stroke: #7747ff !important;
      }
      .arch-empty-col-placeholder.arch-drop-hover span,
      .arch-empty-col-placeholder:hover span {
        color: #7747ff !important;
      }
      @media only screen and (max-width: 620px) {
        .row-content { width: 100% !important; max-width: 100% !important; }
        .column { width: 100% !important; display: block !important; box-sizing: border-box !important; }
        .arch-hide-mobile, .desktop_hide { display: none !important; }
        .arch-hide-desktop, .mobile_hide { display: block !important; }
        table.row, table.row-content { width: 100% !important; }
      }
    `;
    (doc.head || doc.documentElement).appendChild(styleEl);
    if (!doc.getElementById('arch-spellcheck-style')) {
      const spStyle = doc.createElement('style');
      spStyle.id = 'arch-spellcheck-style';
      spStyle.textContent = '::highlight(arch-spellcheck){text-decoration:underline wavy #ef4444 !important;text-decoration-thickness:1.5px !important;text-underline-offset:3px !important;}';
      (doc.head || doc.documentElement).appendChild(spStyle);
    }
  }

  /**
   * Marks true text leaf hosts as `contenteditable="true"` (Fixes R14, R17, R18)
   * and sets `draggable="false"` on `<a>` and `<img>` elements so native browser link/image dragging
   * never blocks selecting text inside a Button or interferes with the Figma Pointer Drag engine.
   */
  public enableDirectEditing(doc: Document): void {
    if (!doc.body) return;
    if (this.readOnly) {
      doc.body.querySelectorAll('[contenteditable]').forEach((el) => {
        el.removeAttribute('contenteditable');
        el.removeAttribute('spellcheck');
      });
      return;
    }

    ensureEmptyColumnPlaceholders(doc);

    doc.body.querySelectorAll('[contenteditable]').forEach((el) => {
      el.removeAttribute('contenteditable');
      el.removeAttribute('spellcheck');
    });

    if (doc.documentElement) {
      doc.documentElement.setAttribute('spellcheck', this.spellcheck ? 'true' : 'false');
      if (this.spellcheck && !doc.documentElement.getAttribute('lang')) doc.documentElement.setAttribute('lang', 'en');
    }
    if (doc.body) {
      doc.body.setAttribute('spellcheck', this.spellcheck ? 'true' : 'false');
      if (this.spellcheck && !doc.body.getAttribute('lang')) doc.body.setAttribute('lang', 'en');
    }

    // Normalize empty <p> tags so they are clickable full-width blocks instead of 0px collapsed
    doc.body.querySelectorAll<HTMLElement>('p').forEach((p) => {
      if (!p.innerHTML.trim()) {
        p.innerHTML = '<br>';
      }
    });

    // Wrap loose non-empty text nodes inside block containers (td, div) into standard <p> elements
    const blockContainers = doc.body.querySelectorAll<HTMLElement>('td, div');
    blockContainers.forEach((container) => {
      if (container.querySelector('p, h1, h2, h3, h4, h5, h6, ul, ol, blockquote')) {
        const childNodes = Array.from(container.childNodes);
        for (const node of childNodes) {
          if (node.nodeType === 3 && node.textContent && node.textContent.trim().length > 0) {
            const p = doc.createElement('p');
            p.setAttribute('style', 'margin: 0; margin-bottom: 16px;');
            p.textContent = node.textContent;
            container.replaceChild(p, node);
          }
        }
      }
    });

    const candidates = doc.body.querySelectorAll<HTMLElement>(
      'h1, h2, h3, h4, h5, h6, p, li, blockquote, a, span, div, td, th'
    );
    candidates.forEach((el) => {
      if (isEditableTextHost(el)) {
        el.setAttribute('contenteditable', 'true');
        el.setAttribute('spellcheck', this.spellcheck ? 'true' : 'false');
        if (this.spellcheck) el.setAttribute('lang', 'en');
      }
    });

    doc.body.querySelectorAll<HTMLElement>('a, img').forEach((el) => {
      el.setAttribute('draggable', 'false');
    });
  }

  /**
   * Binds delegated click, double-click, pointer-drag, hover, input, keydown, and scroll listeners on `ifrDoc`.
   */
  private bindIframeEvents(doc: Document): void {
    if (this.iframeEventsAbortController) {
      this.iframeEventsAbortController.abort();
    }
    this.iframeEventsAbortController = new AbortController();
    const { signal } = this.iframeEventsAbortController;

    // Block all native link navigation and form submission inside the editor canvas (even on middle-click or after drag-release)
    const preventLinkNavigation = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('a, area')) {
        e.preventDefault();
      }
    };
    doc.addEventListener('click', preventLinkNavigation, { capture: true, signal });
    doc.addEventListener('auxclick', preventLinkNavigation, { capture: true, signal });
    doc.addEventListener('submit', (e) => e.preventDefault(), { capture: true, signal });

    doc.addEventListener('click', (e) => this.handleIframeClick(e), { signal });

    doc.addEventListener('dblclick', (e) => this.handleIframeDoubleClick(e), { signal });

    doc.addEventListener(
      'focusin',
      (e) => {
        if (!this.isEditingText) {
          const t = e.target as HTMLElement | null;
          if (t && (t.getAttribute('contenteditable') === 'true' || t.isContentEditable)) {
            t.blur();
          }
        }
      },
      { signal }
    );

    // Custom Figma Pointer Drag initiator inside the iframe
    doc.addEventListener(
      'mousedown',
      (e: MouseEvent) => {
        if (e.button !== 0) return;
        const target = e.target as HTMLElement | null;
        if (!target || target.tagName.toLowerCase() === 'body' || target.tagName.toLowerCase() === 'html') {
          return;
        }

        if (this.isPenEditMode) {
          // In Pen Edit Mode, NEVER initiate container pointer drag or section movement!
          // Allow normal native caret focus, drag-selection across paragraphs, and typing freely.
          this.pointerDragCandidate = null;
          const host =
            target.closest<HTMLElement>('[contenteditable="true"]') ||
            (isEditableTextHost(target) ? target : null) ||
            target.closest<HTMLElement>('p, h1, h2, h3, h4, h5, h6, li, blockquote, a, span') ||
            target.querySelector<HTMLElement>('[contenteditable="true"], p, h1, h2, h3, h4, h5, h6');
          if (host) {
            const editableHost =
              host.getAttribute('contenteditable') === 'true'
                ? host
                : host.closest<HTMLElement>('[contenteditable="true"]') || host;
            if (this.selectedElement !== editableHost || !this.isEditingText) {
              this.enterTextEditMode(editableHost, editableHost, {
                clientX: e.clientX,
                clientY: e.clientY
              });
            }
          }
          return;
        }

        if (this.isEditingText) {
          const isInsideActiveUnit = Boolean(
            (this.activeMoveableUnit && this.activeMoveableUnit.contains(target)) ||
            (this.selectedElement && (this.selectedElement.contains(target) || target.contains(this.selectedElement))) ||
            target.closest('.arch-editing-text')
          );
          const isTextTarget = Boolean(
            target.closest('[contenteditable="true"], p, h1, h2, h3, h4, h5, h6, li, blockquote, a, span') ||
            target.querySelector('[contenteditable="true"], p, h1, h2, h3, h4, h5, h6')
          );

          if (isInsideActiveUnit || isTextTarget) {
            // User is clicking at the edge of text (cell padding), on sibling paragraphs/headings,
            // or selecting text across multiple paragraphs within the block/cell:
            // NEVER exit text edit mode, NEVER prevent default, and NEVER create a section pointer drag candidate!
            const textHost =
              target.closest<HTMLElement>('[contenteditable="true"]') ||
              target.closest<HTMLElement>('p, h1, h2, h3, h4, h5, h6, li, blockquote') ||
              target.querySelector<HTMLElement>('[contenteditable="true"], p, h1, h2, h3, h4, h5, h6');
            if (textHost && textHost !== this.selectedElement) {
              const activeUnit = this.activeMoveableUnit || this.findMoveableUnit(textHost);
              this.enterTextEditMode(textHost, activeUnit, {
                clientX: e.clientX,
                clientY: e.clientY
              });
            }
            return;
          }

          // User clicked completely outside the text block into another unrelated component/section
          this.exitTextEditMode();
        }

        // Prevent browser from automatically focusing contenteditable and showing a blinking caret on single click
        e.preventDefault();

        const unit = this.resolveDragCandidateUnit(target);

        if (unit && unit !== doc.body) {
          const iframeRect = this.iframe.getBoundingClientRect();
          this.pointerDragCandidate = {
            unit,
            startTarget: target,
            startX: iframeRect.left + e.clientX,
            startY: iframeRect.top + e.clientY,
            active: false
          };
        }
      },
      { signal }
    );

    doc.addEventListener(
      'mousemove',
      (e: MouseEvent) => {
        const iframeRect = this.iframe.getBoundingClientRect();
        if (this.activeColumnResize) {
          this.handleColumnResizeMove(iframeRect.left + e.clientX);
          return;
        }
        if (this.activeElementResize) {
          this.handleElementResizeMove(iframeRect.left + e.clientX, iframeRect.top + e.clientY);
          return;
        }
        if (!this.pointerDragCandidate) return;
        this.handlePointerDragMove(iframeRect.left + e.clientX, iframeRect.top + e.clientY);
      },
      { signal }
    );

    doc.addEventListener(
      'mouseup',
      () => {
        if (this.activeColumnResize) {
          this.finishColumnResize();
          return;
        }
        if (this.activeElementResize) {
          this.finishElementResize();
          return;
        }
        if (this.pointerDragCandidate) this.finishPointerDrag();
        if (this.isEditingText) {
          setTimeout(() => this.syncTextToolbarVisibility(), 0);
        }
      },
      { signal }
    );

    doc.addEventListener(
      'mouseover',
      (e) => {
        if (this.draggedUnit || this.pointerDragCandidate?.active || this.isPenEditMode) return;
        const target = e.target as HTMLElement | null;
        if (!target || target.tagName.toLowerCase() === 'body' || target.tagName.toLowerCase() === 'html' || target === doc.body) {
          this.clearHoverElements(doc);
          return;
        }

        const unit = this.resolveHoverUnit(target);
        if (!unit || unit === doc.body || unit === doc.documentElement) {
          this.clearHoverElements(doc);
          return;
        }

        // SMART HANDLING: Prevent parent and child from both showing borders simultaneously
        // Case A: The unit itself is already selected -> clear hover outline (already has 2px selection outline)
        if (unit.classList.contains('arch-selected-element')) {
          this.clearHoverElements(doc);
          this.hoveredUnit = unit;
          return;
        }

        // Case B: The unit is an ancestor of the currently selected element -> do not hover parent over selected child
        if (this.activeMoveableUnit && unit.contains(this.activeMoveableUnit) && unit !== this.activeMoveableUnit) {
          this.clearHoverElements(doc);
          return;
        }

        // Clear previous hover outlines
        this.clearHoverElements(doc);

        // Case C: The unit is a child inside the currently selected container
        // Temporarily suspend parent container's outline so ONLY the hovered child shows border
        if (this.activeMoveableUnit && this.activeMoveableUnit.contains(unit) && unit !== this.activeMoveableUnit) {
          this.activeMoveableUnit.classList.add('arch-has-hovered-child');
        }

        unit.classList.add('arch-hover-element');
        this.hoveredUnit = unit;
      },
      { signal }
    );

    doc.addEventListener(
      'mouseleave',
      () => {
        this.clearHoverElements(doc);
      },
      { signal }
    );

    doc.addEventListener(
      'input',
      () => {
        const cleanHtml = this.getCleanHTML();
        this.lastRenderedHtml = cleanHtml;
        this.events.onContentChange(cleanHtml);
        this.emitLayersUpdate();
        this.syncHUDPosition();
        if (this.spellcheck) {
          clearTimeout(this.spellcheckDebounce);
          this.spellcheckDebounce = setTimeout(() => this.runSpellcheck(), 150);
        }
      },
      { signal }
    );

    doc.addEventListener(
      'keyup',
      () => {
        this.syncHUDPosition();
        if (this.isEditingText) {
          this.syncTextToolbarVisibility();
        }
        if (this.spellcheck) {
          clearTimeout(this.spellcheckDebounce);
          this.spellcheckDebounce = setTimeout(() => this.runSpellcheck(), 150);
        }
      },
      { signal }
    );

    doc.addEventListener(
      'selectionchange',
      () => {
        if (this.isEditingText) {
          this.syncTextToolbarVisibility();
        }
      },
      { signal }
    );

    doc.addEventListener(
      'cut',
      () => {
        setTimeout(() => this.syncHUDPosition(), 0);
      },
      { signal }
    );

    doc.addEventListener(
      'paste',
      (e: ClipboardEvent) => {
        this.handleIframePaste(e, doc);
      },
      { signal }
    );

    if (this.iframeMutationObserver) {
      this.iframeMutationObserver.disconnect();
      this.iframeMutationObserver = null;
    }
    if (typeof MutationObserver !== 'undefined' && doc.body) {
      this.iframeMutationObserver = new MutationObserver(() => {
        this.syncHUDPosition();
        if (this.spellcheck) {
          clearTimeout(this.spellcheckDebounce);
          this.spellcheckDebounce = setTimeout(() => this.runSpellcheck(), 150);
        }
      });
      this.iframeMutationObserver.observe(doc.body, {
        childList: true,
        subtree: true,
        characterData: true
      });
    }

    if (this.contentResizeObserver) {
      this.contentResizeObserver.disconnect();
      this.contentResizeObserver = null;
    }
    if (typeof ResizeObserver !== 'undefined' && doc.body) {
      this.contentResizeObserver = new ResizeObserver(() => {
        this.syncHUDPosition();
        if (this.spellcheck) {
          clearTimeout(this.spellcheckDebounce);
          this.spellcheckDebounce = setTimeout(() => this.runSpellcheck(), 150);
        }
      });
      this.contentResizeObserver.observe(doc.body);
    }

    doc.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          if (this.isEditingText) {
            this.exitTextEditMode();
            return;
          }
          // Pressing Escape when a child container is selected climbs up to parent container (just like Shift+Enter / Esc in Figma!)
          if (this.activeMoveableUnit) {
            this.selectParentUnit(this.activeMoveableUnit);
            return;
          }
        }

        this.handleHistoryShortcut(e, doc.activeElement as HTMLElement | null);

        const active = (this.isEditingText && this.selectedElement ? this.selectedElement : doc.activeElement) as HTMLElement | null;
        if (!active || active.getAttribute('contenteditable') !== 'true') return;

        // CKEditor-style fluid paragraph editing (Enter splits/creates paragraph, Backspace merges, ArrowUp/Down traverses)
        const tag = active.tagName.toLowerCase();
        const isBlockText = tag === 'p' || /^h[1-6]$/.test(tag);

        if (isBlockText && e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          const win = doc.defaultView || window;
          const sel = win.getSelection();
          let afterContent: DocumentFragment | null = null;
          if (sel && sel.rangeCount > 0) {
            const range = sel.getRangeAt(0);
            const splitRange = range.cloneRange();
            splitRange.selectNodeContents(active);
            splitRange.setStart(range.endContainer, range.endOffset);
            afterContent = splitRange.extractContents();
          }

          const newP = doc.createElement('p');
          const existingStyle = active.getAttribute('style');
          if (existingStyle) {
            newP.setAttribute('style', existingStyle);
          } else {
            newP.setAttribute('style', 'margin: 0; margin-bottom: 16px;');
          }
          newP.setAttribute('contenteditable', 'true');
          newP.setAttribute('spellcheck', this.spellcheck ? 'true' : 'false');
          if (this.spellcheck) newP.setAttribute('lang', 'en');

          if (afterContent && afterContent.textContent && afterContent.textContent.trim().length > 0) {
            newP.appendChild(afterContent);
          } else {
            newP.appendChild(doc.createElement('br'));
          }

          if (!active.innerHTML.trim()) {
            active.innerHTML = '<br>';
          }

          active.insertAdjacentElement('afterend', newP);

          this.enterTextEditMode(newP, this.findMoveableUnit(newP));
          const newSel = win.getSelection();
          if (newSel) {
            const r = doc.createRange();
            r.setStart(newP, 0);
            r.collapse(true);
            newSel.removeAllRanges();
            newSel.addRange(r);
          }

          active.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
          this.syncHUDPosition();
          return;
        }

        if (isBlockText && e.key === 'Backspace' && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
          const win = doc.defaultView || window;
          const sel = win.getSelection();
          const activeText = active.textContent?.trim() || '';
          const isEmptyBlock = activeText.length === 0;

          let isAtStart = isEmptyBlock;
          if (!isAtStart && sel && sel.isCollapsed && sel.rangeCount > 0) {
            const range = sel.getRangeAt(0);
            isAtStart =
              (range.startContainer === active && range.startOffset === 0) ||
              (range.startContainer === active.firstChild && range.startOffset === 0);
          }

          if (isAtStart) {
            let prev = active.previousElementSibling as HTMLElement | null;
            while (prev && prev.tagName.toLowerCase() !== 'p' && !/^h[1-6]$/.test(prev.tagName.toLowerCase())) {
              prev = prev.previousElementSibling as HTMLElement | null;
            }

            if (prev && prev.getAttribute('contenteditable') === 'true') {
              e.preventDefault();
              const prevLen = prev.childNodes.length;

              if (activeText.length > 0) {
                while (active.firstChild) {
                  prev.appendChild(active.firstChild);
                }
              }
              const activeUnit = this.findMoveableUnit(active);
              active.remove();

              this.enterTextEditMode(prev, activeUnit);
              const newSel = win.getSelection();
              if (newSel) {
                const r = doc.createRange();
                if (prev.childNodes.length > prevLen) {
                  r.setStart(prev, prevLen);
                } else {
                  r.selectNodeContents(prev);
                  r.collapse(false);
                }
                newSel.removeAllRanges();
                newSel.addRange(r);
              }

              prev.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
              this.syncHUDPosition();
              return;
            } else if (!prev) {
              // At very start of block with no prev sibling: if active paragraph is empty, focus next paragraph and remove active
              if (isEmptyBlock) {
                let next = active.nextElementSibling as HTMLElement | null;
                while (next && next.tagName.toLowerCase() !== 'p' && !/^h[1-6]$/.test(next.tagName.toLowerCase())) {
                  next = next.nextElementSibling as HTMLElement | null;
                }
                if (next && next.getAttribute('contenteditable') === 'true') {
                  e.preventDefault();
                  const activeUnit = this.findMoveableUnit(active);
                  active.remove();
                  this.enterTextEditMode(next, activeUnit);
                  const newSel = win.getSelection();
                  if (newSel) {
                    const r = doc.createRange();
                    r.setStart(next, 0);
                    r.collapse(true);
                    newSel.removeAllRanges();
                    newSel.addRange(r);
                  }
                  next.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
                  this.syncHUDPosition();
                  return;
                }
              }
            }
          }
        }

        if (isBlockText && e.key === 'Delete' && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
          const win = doc.defaultView || window;
          const sel = win.getSelection();
          const activeText = active.textContent?.trim() || '';
          const isEmptyBlock = activeText.length === 0;

          let isAtEnd = isEmptyBlock;
          if (!isAtEnd && sel && sel.isCollapsed && sel.rangeCount > 0) {
            const range = sel.getRangeAt(0);
            isAtEnd =
              (range.endContainer === active && range.endOffset === active.childNodes.length) ||
              (range.endContainer === active.lastChild &&
                range.endOffset === (active.lastChild.textContent?.length || 0));
          }

          if (isAtEnd) {
            let next = active.nextElementSibling as HTMLElement | null;
            while (next && next.tagName.toLowerCase() !== 'p' && !/^h[1-6]$/.test(next.tagName.toLowerCase())) {
              next = next.nextElementSibling as HTMLElement | null;
            }

            if (next && next.getAttribute('contenteditable') === 'true') {
              e.preventDefault();
              if (isEmptyBlock) {
                const activeUnit = this.findMoveableUnit(active);
                active.remove();
                this.enterTextEditMode(next, activeUnit);
                const newSel = win.getSelection();
                if (newSel) {
                  const r = doc.createRange();
                  r.setStart(next, 0);
                  r.collapse(true);
                  newSel.removeAllRanges();
                  newSel.addRange(r);
                }
              } else {
                while (next.firstChild) {
                  active.appendChild(next.firstChild);
                }
                next.remove();
              }
              active.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
              this.syncHUDPosition();
              return;
            }
          }
        }

        if (isBlockText && e.key === 'ArrowDown' && !e.shiftKey && !e.altKey && !e.metaKey) {
          const win = doc.defaultView || window;
          const sel = win.getSelection();
          if (sel && sel.isCollapsed && sel.rangeCount > 0) {
            const range = sel.getRangeAt(0);
            const isAtEnd =
              (range.endContainer === active && range.endOffset === active.childNodes.length) ||
              (range.endContainer === active.lastChild &&
                range.endOffset === (active.lastChild.textContent?.length || 0));

            if (isAtEnd) {
              let next = active.nextElementSibling as HTMLElement | null;
              while (next && next.tagName.toLowerCase() !== 'p' && !/^h[1-6]$/.test(next.tagName.toLowerCase())) {
                next = next.nextElementSibling as HTMLElement | null;
              }
              if (next && next.getAttribute('contenteditable') === 'true') {
                e.preventDefault();
                this.enterTextEditMode(next, this.findMoveableUnit(next));
                const newSel = win.getSelection();
                if (newSel) {
                  const r = doc.createRange();
                  r.setStart(next, 0);
                  r.collapse(true);
                  newSel.removeAllRanges();
                  newSel.addRange(r);
                }
                this.syncHUDPosition();
                return;
              }
            }
          }
        }

        if (isBlockText && e.key === 'ArrowUp' && !e.shiftKey && !e.altKey && !e.metaKey) {
          const win = doc.defaultView || window;
          const sel = win.getSelection();
          if (sel && sel.isCollapsed && sel.rangeCount > 0) {
            const range = sel.getRangeAt(0);
            const isAtStart =
              (range.startContainer === active && range.startOffset === 0) ||
              (range.startContainer === active.firstChild && range.startOffset === 0);

            if (isAtStart) {
              let prev = active.previousElementSibling as HTMLElement | null;
              while (prev && prev.tagName.toLowerCase() !== 'p' && !/^h[1-6]$/.test(prev.tagName.toLowerCase())) {
                prev = prev.previousElementSibling as HTMLElement | null;
              }
              if (prev && prev.getAttribute('contenteditable') === 'true') {
                e.preventDefault();
                this.enterTextEditMode(prev, this.findMoveableUnit(prev));
                const newSel = win.getSelection();
                if (newSel) {
                  const r = doc.createRange();
                  r.selectNodeContents(prev);
                  r.collapse(false);
                  newSel.removeAllRanges();
                  newSel.addRange(r);
                }
                this.syncHUDPosition();
                return;
              }
            }
          }
        }
      },
      { signal }
    );

    const onScroll = () => {
      this.syncHUDPosition();
    };
    doc.addEventListener('scroll', onScroll, { passive: true, capture: true, signal });
    this.iframe.contentWindow?.addEventListener('scroll', onScroll, { passive: true, signal });
    doc.addEventListener('wheel', (e) => this.handleZoomWheel(e), { passive: false, signal });

    this.bindIframeDragDrop(doc, signal);
  }

  /**
   * Clears hover outline classes and restores parent container outline states.
   */
  private clearHoverElements(doc?: Document | null): void {
    const d = doc || this.iframe.contentDocument;
    if (!d) return;
    d.querySelectorAll('.arch-hover-element').forEach((el) => el.classList.remove('arch-hover-element'));
    d.querySelectorAll('.arch-has-hovered-child').forEach((el) => el.classList.remove('arch-has-hovered-child'));
    this.hoveredUnit = null;
  }

  /**
   * Resolves the primary unit to highlight on hover:
   * When hovering over any element or block, resolves to its first parent structural unit
   * (e.g. text/image/button leaf -> parent block unit; column padding -> column; row padding -> row).
   */
  private resolveHoverUnit(target: HTMLElement): HTMLElement {
    return this.findMoveableUnit(target);
  }

  /**
   * Resolves which Frame/Unit should be dragged when the user presses `mousedown` on `target`:
   * - If `activeMoveableUnit` contains `target`, drags `activeMoveableUnit` (e.g. `Row Frame`, `Column Frame`, or `Block Frame`).
   * - If `activeMoveableUnit` is at the `Column` or `Block` level inside the same Row, and the user presses and drags
   *   a sibling `Column` or `Block`, drags that sibling at the same level!
   * - Otherwise drags the Top Container (`chain[0]`, the `Row Frame`).
   */
  private resolveDragCandidateUnit(target: HTMLElement): HTMLElement {
    if (this.activeMoveableUnit && this.activeMoveableUnit.contains(target)) {
      return this.activeMoveableUnit;
    }

    const chain = getContainerChain(target);
    if (chain.length === 0) return this.findMoveableUnit(target);

    if (this.activeMoveableUnit) {
      const activeRole = classifyUnitRole(this.activeMoveableUnit);
      const sameRole = chain.find((u) => classifyUnitRole(u) === activeRole);
      if (sameRole) return sameRole;
    }

    return chain[0];
  }

  /**
   * Resolves the safe structural moveable unit for any element in the email.
   */
  public findMoveableUnit(el: HTMLElement): HTMLElement {
    return resolveUnit(el);
  }

  private resolveTextMoveTarget(textHost: HTMLElement): HTMLElement {
    const parentUnit = this.findMoveableUnit(textHost);
    return parentUnit === textHost ? textHost : resolveEffectiveMoveUnit(parentUnit);
  }

  /**
   * Highlights a unit on the canvas when hovered in the Left Sidebar Figma Layers Tree.
   */
  public highlightUnitFromTree(unit: HTMLElement | null): void {
    const ifrDoc = this.iframe.contentDocument;
    if (!ifrDoc) return;
    this.clearHoverElements(ifrDoc);
    if (unit && ifrDoc.body.contains(unit)) {
      if (!unit.classList.contains('arch-selected-element')) {
        if (this.activeMoveableUnit && this.activeMoveableUnit.contains(unit) && unit !== this.activeMoveableUnit) {
          this.activeMoveableUnit.classList.add('arch-has-hovered-child');
        }
        unit.classList.add('arch-hover-element');
      }
      this.hoveredUnit = unit;
    }
  }

  /**
   * Selects a unit from the Left Sidebar Figma Layers Tree and scrolls it smoothly into view.
   */
  public selectUnitFromTree(unit: HTMLElement): void {
    const ifrDoc = this.iframe.contentDocument;
    if (!ifrDoc || !ifrDoc.body.contains(unit)) return;
    this.exitTextEditMode();
    this.selectUnit(unit, unit);
    if (typeof unit.scrollIntoView === 'function') {
      unit.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  /**
   * Enters Inline Text Edit Mode (`Level 4`) on a Button, Heading, or Paragraph so the user
   * can freely click and drag-select text characters without triggering frame drag.
   */
  public enterTextEditMode(
    target: HTMLElement,
    unit?: HTMLElement,
    clickCoords?: { clientX: number; clientY: number },
    selectWord?: boolean
  ): void {
    const activeUnit = unit || this.activeMoveableUnit || this.findMoveableUnit(target);
    const host = findEditableTextHost(target, activeUnit);
    if (!host) return;

    if (this.activeMoveableUnit !== activeUnit) {
      this.selectUnit(host, activeUnit);
    } else if (this.selectedElement !== host) {
      if (this.selectedElement) {
        this.selectedElement.classList.remove('arch-editing-text');
        this.selectedElement.classList.remove('arch-selected-element');
      }
      this.selectedElement = host;
      const info = this.extractElementInfo(host, activeUnit);
      this.events.onSelectElement(info);
    }

    this.isEditingText = true;
    const ifrDoc = this.iframe.contentDocument;
    if (ifrDoc?.body) {
      ifrDoc.body.classList.add('arch-is-editing-text');
    }
    host.classList.add('arch-editing-text');
    host.classList.add('arch-selected-element');
    if (activeUnit && activeUnit !== host) {
      activeUnit.classList.remove('arch-selected-element');
    }
    if (host.getAttribute('contenteditable') !== 'true') {
      host.setAttribute('contenteditable', 'true');
      host.setAttribute('spellcheck', this.spellcheck ? 'true' : 'false');
    }

    if (this.contentResizeObserver && host) {
      this.contentResizeObserver.observe(host);
    }

    // Adaptive contrast: if the text or background is very dark and text is light, adapt caret to match text
    try {
      const cs = host.ownerDocument.defaultView?.getComputedStyle(host);
      if (cs) {
        const textColor = cs.color;
        const rgb = textColor.match(/\d+/g);
        if (rgb && rgb.length >= 3) {
          const r = parseInt(rgb[0], 10);
          const g = parseInt(rgb[1], 10);
          const b = parseInt(rgb[2], 10);
          const brightness = (r * 299 + g * 587 + b * 114) / 1000;
          if (brightness > 200) {
            host.style.setProperty('caret-color', '#ffffff', 'important');
          } else {
            host.style.setProperty('caret-color', '#000000', 'important');
          }
        }
      }
    } catch (_) {}

    host.focus();

    // Explicitly place the blinking text cursor (caret) right where the user clicked,
    // or at the end of the text if entered via toolbar button.
    const doc = host.ownerDocument;
    const win = doc.defaultView || window;
    const sel = win.getSelection();

    if (sel) {
      // If there is already an active non-collapsed text selection inside host, preserve it
      const hasWordSelection =
        !sel.isCollapsed && sel.rangeCount > 0 && host.contains(sel.getRangeAt(0).commonAncestorContainer);

      if (!hasWordSelection) {
        let range: Range | null = null;

        if (clickCoords) {
          if (typeof doc.caretRangeFromPoint === 'function') {
            range = doc.caretRangeFromPoint(clickCoords.clientX, clickCoords.clientY);
          } else if (typeof (doc as any).caretPositionFromPoint === 'function') {
            const pos = (doc as any).caretPositionFromPoint(clickCoords.clientX, clickCoords.clientY);
            if (pos && pos.offsetNode) {
              range = doc.createRange();
              range.setStart(pos.offsetNode, pos.offset);
              range.collapse(true);
            }
          }
        }

        if (range && host.contains(range.startContainer)) {
          if (selectWord && range.collapsed && range.startContainer.nodeType === Node.TEXT_NODE) {
            if (typeof (range as any).expand === 'function') {
              try {
                (range as any).expand('word');
              } catch (_) {}
            }
            if (range.collapsed) {
              const text = range.startContainer.nodeValue || '';
              const offset = range.startOffset;
              let start = offset;
              let end = offset;
              while (start > 0 && /\w/.test(text[start - 1])) {
                start--;
              }
              while (end < text.length && /\w/.test(text[end])) {
                end++;
              }
              if (end > start) {
                range.setStart(range.startContainer, start);
                range.setEnd(range.startContainer, end);
              }
            }
          }
          sel.removeAllRanges();
          sel.addRange(range);
        } else {
          try {
            const fallbackRange = doc.createRange();
            fallbackRange.selectNodeContents(host);
            fallbackRange.collapse(false);
            sel.removeAllRanges();
            sel.addRange(fallbackRange);
          } catch (_) {}
        }
      }
    }

    this.renderFloatingToolbar(activeUnit, host);
    this.syncTextToolbarVisibility();
  }

  /**
   * Exits Inline Text Edit Mode and returns to Frame Selection mode.
   */
  public exitTextEditMode(): void {
    this.hideLinkPopover();
    if (this.textToolbar) {
      this.textToolbar.classList.remove('is-selection-active');
    }
    if (!this.isEditingText) return;
    this.isEditingText = false;
    const ifrDoc = this.iframe.contentDocument;
    if (ifrDoc?.body) {
      ifrDoc.body.classList.remove('arch-is-editing-text');
    }
    if (ifrDoc) {
      ifrDoc.querySelectorAll('.arch-editing-text').forEach((el) => {
        el.classList.remove('arch-editing-text');
        el.classList.remove('arch-selected-element');
        (el as HTMLElement).style?.removeProperty('caret-color');
      });
      if (ifrDoc.activeElement instanceof HTMLElement) {
        ifrDoc.activeElement.blur();
      }
      try {
        const sel = ifrDoc.defaultView?.getSelection();
        sel?.removeAllRanges();
      } catch {}
    }
    if (this.activeMoveableUnit) {
      this.activeMoveableUnit.classList.add('arch-selected-element');
      this.renderFloatingToolbar(this.activeMoveableUnit, this.selectedElement || this.activeMoveableUnit);
    }
  }

  /**
   * Intercepts paste events inside the canvas iframe to sanitize clipboard content.
   * Strips all foreign inline CSS styles, external fonts, classes, IDs, and Google Docs/Word bloat,
   * while preserving semantic formatting (<strong>, <em>, <a>) so pasted text naturally inherits
   * the email template's typography and color scheme.
   */
  private handleIframePaste(e: ClipboardEvent, doc: Document): void {
    if (this.readOnly) {
      e.preventDefault();
      return;
    }

    const isEl = (node: any): node is HTMLElement => Boolean(node && node.nodeType === 1 && typeof node.closest === 'function');
    const rawTarget = e.target;
    const target =
      isEl(rawTarget)
        ? rawTarget
        : (isEl(doc.activeElement) ? doc.activeElement : null) ||
          (isEl(this.selectedElement) ? this.selectedElement : null);
    const host =
      (isEl(target) ? target.closest<HTMLElement>('[contenteditable="true"]') : null) ||
      (isEl(this.selectedElement) ? this.selectedElement.closest<HTMLElement>('[contenteditable="true"]') || this.selectedElement : null);
    if (!host) return;

    e.preventDefault();

    const clipboardData = e.clipboardData;
    if (!clipboardData) return;

    const rawHtml = clipboardData.getData('text/html');
    const rawText = clipboardData.getData('text/plain');

    const cleanResult = cleanPastedContent(rawHtml, rawText, host);
    if (!cleanResult || !cleanResult.content) return;

    let inserted = false;
    try {
      if (cleanResult.isHtml) {
        inserted = doc.execCommand('insertHTML', false, cleanResult.content);
      } else {
        inserted = doc.execCommand('insertText', false, cleanResult.content);
      }
    } catch (_) {
      inserted = false;
    }

    if (!inserted) {
      const win = doc.defaultView || window;
      const sel = win.getSelection();
      let insertedViaRange = false;
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        if (host.contains(range.commonAncestorContainer)) {
          range.deleteContents();
          if (cleanResult.isHtml) {
            const fragment = range.createContextualFragment(cleanResult.content);
            const lastChild = fragment.lastChild;
            range.insertNode(fragment);
            if (lastChild) {
              range.setStartAfter(lastChild);
              range.collapse(true);
              sel.removeAllRanges();
              sel.addRange(range);
            }
          } else {
            const textNode = doc.createTextNode(cleanResult.content);
            range.insertNode(textNode);
            range.setStartAfter(textNode);
            range.collapse(true);
            sel.removeAllRanges();
            sel.addRange(range);
          }
          insertedViaRange = true;
        }
      }

      if (!insertedViaRange && host) {
        if (cleanResult.isHtml) {
          host.innerHTML += cleanResult.content;
        } else {
          host.textContent += cleanResult.content;
        }
      }
    }

    host.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
    setTimeout(() => this.syncHUDPosition(), 0);
  }

  /** Handles direct content clicks before falling back to structural hierarchy selection. */
  private handleIframeClick(e: MouseEvent): void {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const anchor = target.closest<HTMLAnchorElement>('a, area');
    if (anchor) {
      e.preventDefault();
    }

    if (this.suppressNextClick) {
      this.suppressNextClick = false;
      return;
    }

    const ifrDoc = this.iframe.contentDocument;
    if (this.spellcheck && ifrDoc) {
      const err = findSpellingErrorAt(ifrDoc, e.clientX, e.clientY);
      if (err) {
        this.showSpellcheckPopover(err, ifrDoc);
      } else if (this.spellcheckPopover) {
        this.hideSpellcheckPopover();
      }
    } else if (this.spellcheckPopover) {
      this.hideSpellcheckPopover();
    }

    // If user is currently editing text inside the active editing host, let them place the caret freely!
    if (this.isEditingText && !target.closest('img') && Boolean(target.closest('.arch-editing-text'))) {
      if (anchor && anchor.tagName.toLowerCase() === 'a') {
        this.showLinkPopover(anchor);
      } else {
        this.hideLinkPopover();
      }
      return;
    }

    if (this.isPenEditMode) {
      const textHost = target.closest<HTMLElement>('[contenteditable="true"]') ||
        (isEditableTextHost(target) ? target : null) ||
        target.closest<HTMLElement>('p, h1, h2, h3, h4, h5, h6, li, blockquote, a, span');
      if (textHost) {
        const editableHost = textHost.getAttribute('contenteditable') === 'true'
          ? textHost
          : textHost.closest<HTMLElement>('[contenteditable="true"]') || textHost;
        if (this.selectedElement !== editableHost || !this.isEditingText) {
          this.enterTextEditMode(editableHost, editableHost, {
            clientX: e.clientX,
            clientY: e.clientY
          });
        }
        if (anchor && anchor.tagName.toLowerCase() === 'a') {
          this.showLinkPopover(anchor);
        } else {
          this.hideLinkPopover();
        }
        return;
      }
      if (target) {
        const childP = target.querySelector<HTMLElement>('p, h1, h2, h3, h4, h5, h6, [contenteditable="true"]');
        if (childP) {
          const editableHost = childP.getAttribute('contenteditable') === 'true'
            ? childP
            : childP.closest<HTMLElement>('[contenteditable="true"]') || childP;
          this.enterTextEditMode(editableHost, editableHost, {
            clientX: e.clientX,
            clientY: e.clientY
          });
          return;
        }
      }
      return;
    }

    // Second click of a double-click is handled by `handleIframeDoubleClick` (`dblclick`)
    if (e.detail >= 2) {
      return;
    }

    const tag = target.tagName.toLowerCase();

    // Deselect if user clicked on the body, html, outer wrapper table, or canvas background
    if (
      tag === 'body' ||
      tag === 'html' ||
      target === ifrDoc?.body ||
      isOuterWrapperTable(target)
    ) {
      this.hideLinkPopover();
      this.exitTextEditMode();
      this.clearSelection();
      this.events.onSelectElement(null);
      this.events.onSelectBlock(null);
      this.emitLayersUpdate();
      return;
    }

    const selectable = (target.closest('img, a, h1, h2, h3, h4, h5, h6, p, li, hr, td, div, section') ||
      target) as HTMLElement;

    if (isOuterWrapperTable(selectable)) {
      this.hideLinkPopover();
      this.exitTextEditMode();
      this.clearSelection();
      this.events.onSelectElement(null);
      this.events.onSelectBlock(null);
      this.emitLayersUpdate();
      return;
    }

    const image = target.closest<HTMLImageElement>('img');
    if (image) {
      this.exitTextEditMode();
      const imageCol = findEnclosingColumn(image);
      const imageUnit = this.findMoveableUnit(image);
      const imageArea =
        imageCol ||
        (imageUnit && imageUnit !== image && imageUnit !== ifrDoc?.body ? imageUnit : null) ||
        (image.closest<HTMLElement>('table.image_block, [class*="image_block"], .image-block, .alignment, td, div') ||
          (image.parentElement !== ifrDoc?.body ? image.parentElement : null) ||
          image);

      const isAreaOrImageAlreadySelected =
        this.selectedElement === image ||
        this.activeMoveableUnit === image ||
        Boolean(imageArea && (this.activeMoveableUnit === imageArea || this.selectedElement === imageArea)) ||
        Boolean(imageUnit && (this.activeMoveableUnit === imageUnit || this.selectedElement === imageUnit));

      if (isAreaOrImageAlreadySelected) {
        this.selectUnit(image, image);
      } else {
        this.selectUnit(imageArea, imageArea);
      }
      if (anchor && anchor.tagName.toLowerCase() === 'a') {
        this.showLinkPopover(anchor);
      } else {
        this.hideLinkPopover();
      }
      return;
    }

    const textHost = target.closest<HTMLElement>('[contenteditable="true"]');
    if (!this.readOnly && textHost && !e.metaKey && !e.ctrlKey) {
      const moveUnit = this.findMoveableUnit(textHost);
      if (this.selectedElement === textHost && !this.isEditingText) {
        this.enterTextEditMode(textHost, moveUnit, {
          clientX: e.clientX,
          clientY: e.clientY
        });
      } else {
        this.exitTextEditMode();
        this.selectUnit(textHost, moveUnit);
        const err = this.spellcheck && ifrDoc ? findSpellingErrorAt(ifrDoc, e.clientX, e.clientY) : null;
        if (err && ifrDoc) this.showSpellcheckPopover(err, ifrDoc);
      }
      if (anchor && anchor.tagName.toLowerCase() === 'a') {
        this.showLinkPopover(anchor);
      } else {
        this.hideLinkPopover();
      }
      return;
    }

    // Programmatic synthetic test clicks (`detail === 0 && !isTrusted`) or `Cmd/Ctrl + Click` deep-selects the leaf block
    if ((!e.isTrusted && e.detail === 0) || e.metaKey || e.ctrlKey) {
      const deepUnit = this.findMoveableUnit(selectable);
      this.exitTextEditMode();
      this.selectUnit(selectable, deepUnit);
      if (anchor && anchor.tagName.toLowerCase() === 'a') {
        this.showLinkPopover(anchor);
      } else {
        this.hideLinkPopover();
      }
      return;
    }

    const chain = getContainerChain(selectable);
    if (chain.length === 0) {
      this.hideLinkPopover();
      this.exitTextEditMode();
      this.clearSelection();
      this.events.onSelectElement(null);
      this.events.onSelectBlock(null);
      this.emitLayersUpdate();
      return;
    }

    // 1. If a Row is currently selected and the user clicks on one of its columns, select that Column directly with a single click!
    if (
      this.activeMoveableUnit &&
      (this.activeMoveableUnit === chain[0] || classifyUnitRole(this.activeMoveableUnit) === 'row')
    ) {
      const colUnit = chain.find((u) => classifyUnitRole(u) === 'column') || findEnclosingColumn(selectable);
      if (colUnit && colUnit !== this.activeMoveableUnit) {
        this.exitTextEditMode();
        this.selectUnit(colUnit, colUnit);
        if (anchor && anchor.tagName.toLowerCase() === 'a') {
          this.showLinkPopover(anchor);
        } else {
          this.hideLinkPopover();
        }
        return;
      }
    }

    // 2. If clicking inside the currently selected container, keep that container selected and focus the clicked item
    if (this.activeMoveableUnit && chain.includes(this.activeMoveableUnit)) {
      this.selectUnit(selectable, this.activeMoveableUnit);
      if (anchor && anchor.tagName.toLowerCase() === 'a') {
        this.showLinkPopover(anchor);
      } else {
        this.hideLinkPopover();
      }
      return;
    }

    // 2. If another unit at the same role level (`Column` or `Block`) inside the SAME Row was selected,
    //    select the clicked sibling at that same role level!
    if (this.activeMoveableUnit) {
      const prevChain = getContainerChain(this.activeMoveableUnit);
      if (prevChain.length > 0 && prevChain[0] === chain[0]) {
        const activeRole = classifyUnitRole(this.activeMoveableUnit);
        const sameRoleUnit = chain.find((u) => classifyUnitRole(u) === activeRole);
        if (sameRoleUnit) {
          this.exitTextEditMode();
          this.selectUnit(selectable, sameRoleUnit);
          if (anchor && anchor.tagName.toLowerCase() === 'a') {
            this.showLinkPopover(anchor);
          } else {
            this.hideLinkPopover();
          }
          return;
        }
      }
    }

    // 3. Otherwise select the element and its top container!
    this.exitTextEditMode();
    this.selectUnit(selectable, chain[0]);
    if (anchor && anchor.tagName.toLowerCase() === 'a') {
      this.showLinkPopover(anchor);
    } else {
      this.hideLinkPopover();
    }
  }

  /**
   * Handles Figma-style Double-Click Drill-Down (`Row Frame` -> `Column Frame` -> `Block Frame (td)` -> `Leaf (p / a / img)` -> `Inline Text Edit`).
   */
  public handleIframeDoubleClick(e: MouseEvent): void {
    if (this.readOnly) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const image = target.closest<HTMLImageElement>('img');
    if (image) {
      this.exitTextEditMode();
      this.selectUnit(image, image);
      return;
    }

    // If currently editing text, let the browser's native text selection (double-click to select word, triple-click to select paragraph) work without interruption!
    if (
      this.isEditingText &&
      ((this.activeMoveableUnit && this.activeMoveableUnit.contains(target)) ||
        (this.selectedElement && this.selectedElement.contains(target)) ||
        Boolean(target.closest('.arch-editing-text')))
    ) {
      return;
    }

    const anchor = target.closest('a');
    if (anchor) {
      e.preventDefault();
    }

    const textHost = target.closest<HTMLElement>('[contenteditable="true"]');
    if (textHost && this.selectedElement === textHost && !this.isEditingText) {
      this.enterTextEditMode(textHost, this.findMoveableUnit(textHost), { clientX: e.clientX, clientY: e.clientY }, true);
      return;
    }

    const selectable = (target.closest('img, a, h1, h2, h3, h4, h5, h6, p, li, hr, td, div, section') ||
      target) as HTMLElement;
    const chain = getContainerChain(selectable);
    if (chain.length === 0) return;

    const currentIdx = this.activeMoveableUnit ? chain.indexOf(this.activeMoveableUnit) : -1;

    // Case 1: Drill down one step from parent to child (`Row` -> `Column` -> `Block (td)` -> `p / a / img`)
    if (currentIdx >= 0 && currentIdx < chain.length - 1) {
      const nextUnit = chain[currentIdx + 1];
      this.exitTextEditMode();
      this.selectUnit(nextUnit, nextUnit);
      return;
    }

    // Case 2: Already at the innermost Leaf (`currentIdx === chain.length - 1`) ->
    // Only enter Inline Text Edit Mode if the user actually double-clicked ON the text/button leaf itself
    // (never when double-clicking empty left/right padding space of a parent `<td>` or `div.alignment`)!
    if (currentIdx === chain.length - 1) {
      const leafBlock = chain[currentIdx];
      const isTargetOnLeaf = Boolean(
        target.getAttribute('contenteditable') === 'true' ||
          target.closest<HTMLElement>('[contenteditable="true"]') ||
          target.closest('p, h1, h2, h3, h4, h5, h6, a, button') === leafBlock ||
          leafBlock.tagName.toLowerCase() === 'a'
      );
      const directHost = isTargetOnLeaf
        ? target.getAttribute('contenteditable') === 'true'
          ? target
          : target.closest<HTMLElement>('[contenteditable="true"]') || findEditableTextHost(target, leafBlock)
        : null;
      if (directHost && leafBlock.contains(directHost)) {
        this.enterTextEditMode(directHost, leafBlock, { clientX: e.clientX, clientY: e.clientY }, true);
      }
      return;
    }

    // Case 3: Nothing in `chain` was selected yet -> select the first child level (`chain[1]` or `chain[0]`)
    const initialUnit = chain.length > 1 ? chain[1] : chain[0];
    this.exitTextEditMode();
    this.selectUnit(initialUnit, initialUnit);
  }

  /**
   * Selects a specific inner element and its resolved structural unit, updating the Figma HUD, Inspector, and Layers Tree.
   */
  public selectUnit(selectable: HTMLElement, unit?: HTMLElement): void {
    const resolvedUnit = unit || this.findMoveableUnit(selectable);
    const effectiveSelectable = resolvedUnit.contains(selectable) ? selectable : resolvedUnit;

    this.clearSelection();
    this.selectedElement = effectiveSelectable;
    this.activeMoveableUnit = resolvedUnit;
    const selectedTarget =
      effectiveSelectable.getAttribute('contenteditable') === 'true'
        ? effectiveSelectable
        : resolvedUnit;
    selectedTarget.classList.add('arch-selected-element');

    this.renderFloatingToolbar(resolvedUnit, effectiveSelectable);

    if (this.contentResizeObserver) {
      if (resolvedUnit) this.contentResizeObserver.observe(resolvedUnit);
      if (effectiveSelectable && effectiveSelectable !== resolvedUnit) {
        this.contentResizeObserver.observe(effectiveSelectable);
      }
    }

    const info = this.extractElementInfo(effectiveSelectable, resolvedUnit);
    this.events.onSelectElement(info);
    this.emitLayersUpdate();
  }

  /**
   * Climbs one structural level up (`Block` -> `Column` -> `Row` -> `Body`) and selects it.
   */
  public selectParentUnit(fromUnit?: HTMLElement): void {
    const current = fromUnit || this.activeMoveableUnit || this.hoveredUnit;
    if (!current) return;
    const parentUnit = getParentStructuralUnit(current);
    if (parentUnit) {
      this.exitTextEditMode();
      this.selectUnit(parentUnit, parentUnit);
    }
  }

  /**
   * Moves the currently selected (or hovered) unit up/left or down/right.
   * Automatically preserves MSO conditional envelopes, gutter cells, card borders, and scoped `@media` rules.
   */
  public moveSelectedElement(direction: 'up' | 'down', targetUnitOverride?: HTMLElement): void {
    const unit =
      targetUnitOverride ||
      this.activeMoveableUnit ||
      (this.selectedElement ? this.findMoveableUnit(this.selectedElement) : null) ||
      this.hoveredUnit;
    if (!unit) return;

    if (!this.activeMoveableUnit || targetUnitOverride) {
      this.selectUnit(unit, unit);
    }

    const effectiveTarget = resolveEffectiveMoveUnit(unit);
    // FLIP snapshot of every sibling (rows, blocks and columns) so arrow moves glide instead of snapping
    const oldPos = new Map<HTMLElement, { left: number; top: number }>();
    getMoveableSiblings(effectiveTarget).forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) oldPos.set(el, { left: r.left, top: r.top });
    });

    const snapshotBefore = this.getCleanHTML();
    const moved = moveUnit(unit, direction);
    if (moved) {
      const ifrDoc = this.iframe.contentDocument;
      if (ifrDoc && !validateEmailStructure(ifrDoc).valid) {
        this.update({ version: '1.0', settings: {} as any, blocks: [], rawHtml: snapshotBefore }, null, true);
        return;
      }
      this.selectUnit(effectiveTarget, effectiveTarget);
      this.onStructureChanged();

      // Play smooth FLIP transition (Invert -> reflow -> Play) in a real browser
      if (oldPos.size >= 2) {
        oldPos.forEach((old, el) => {
          const r = el.getBoundingClientRect();
          const dx = Math.round(old.left - r.left);
          const dy = Math.round(old.top - r.top);
          if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) return;
          el.classList.remove('arch-col-displace-ready');
          el.classList.add('arch-col-flip-invert');
          el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
          void el.offsetWidth; // commit the inverted start frame
          el.classList.remove('arch-col-flip-invert');
          el.classList.add('arch-col-displace-ready');
          el.style.removeProperty('transform');
          setTimeout(() => {
            el.classList.remove('arch-col-displace-ready');
            if (!el.getAttribute('style')?.trim()) el.removeAttribute('style');
          }, 240);
        });
      }
    }
  }

  /**
   * Duplicates the currently selected (or hovered) unit right after itself.
   */
  public duplicateSelectedElement(targetUnitOverride?: HTMLElement): void {
    const rawUnit =
      targetUnitOverride ||
      this.activeMoveableUnit ||
      (this.selectedElement ? this.findMoveableUnit(this.selectedElement) : null) ||
      this.hoveredUnit;
    if (!rawUnit) return;

    const clone = duplicateUnit(rawUnit);
    if (clone) {
      this.selectUnit(clone, clone);
      this.onStructureChanged();
    }
  }

  /**
   * Removes the currently selected (or hovered) unit and its paired envelope comments.
   */
  public removeSelectedElement(targetUnitOverride?: HTMLElement): void {
    const unit =
      targetUnitOverride ||
      this.activeMoveableUnit ||
      (this.selectedElement ? this.findMoveableUnit(this.selectedElement) : null) ||
      this.hoveredUnit;
    if (!unit) return;

    removeUnit(unit);
    this.clearSelection();
    this.onStructureChanged();
    this.events.onSelectElement(null);
  }

  /**
   * Renders the RGE Studio selection overlay:
   * 1. Purple circular drag handle centered on the right border
   * 2. Bottom action bar (Component, Delete, Duplicate) attached to the bottom edge
   * 3. Floating rich-text formatting toolbar hovering above editable text elements
   * 4. Image resize corner handles when an image is selected
   */
  private renderFloatingToolbar(unit: HTMLElement, innerTarget?: HTMLElement): void {
    this.removeFloatingToolbar();
    if (this.readOnly) return;

    const editableHost = findEditableTextHost(innerTarget || this.selectedElement || unit, unit);
    const ifrDoc = this.iframe.contentDocument;

    // 0. Selection overlay also outlines the frame that the text move handle will move.
    if (!this.isPenEditMode && !this.selectionOverlay) {
      const selOverlay = document.createElement('div');
      selOverlay.className = 'arch-selection-overlay';
      this.overlayLayer.prepend(selOverlay);
      this.selectionOverlay = selOverlay;
    }

    if (!this.isEditingText && !this.isPenEditMode && editableHost && this.selectedElement === editableHost) {
      const moveHandle = document.createElement('button');
      moveHandle.type = 'button';
      moveHandle.className = 'arch-canvas-move-handle';
      moveHandle.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v20"/><path d="m15 19-3 3-3-3"/><path d="m19 9 3 3-3 3"/><path d="M2 12h20"/><path d="m5 9-3 3 3 3"/><path d="m9 5 3-3 3 3"/></svg>';
      moveHandle.setAttribute('aria-label', 'Drag to move text parent');
      moveHandle.title = 'Drag to move text parent';
      moveHandle.addEventListener('mousedown', (e: MouseEvent) => {
        if (e.button !== 0 || this.readOnly) return;
        e.preventDefault();
        e.stopPropagation();
        this.pointerDragCandidate = {
          unit: this.resolveTextMoveTarget(editableHost),
          startTarget: moveHandle,
          startX: e.clientX,
          startY: e.clientY,
          active: false
        };
      });
      this.overlayLayer.appendChild(moveHandle);
      this.moveHandle = moveHandle;
    }

    // 1. Bottom Action Bar (Component, Delete, Duplicate Attached to Bottom Edge) - hidden during text edit mode
    if (!this.isEditingText && !this.isPenEditMode) {
      const effectiveActionUnit =
        (this.activeMoveableUnit && this.activeMoveableUnit.classList?.contains('arch-selected-element') ? this.activeMoveableUnit : null) ||
        (unit && unit.classList?.contains('arch-selected-element') ? unit : null) ||
        unit;

      const bottomActions = document.createElement('div');
      bottomActions.className = 'arch-rge-bottom-actions';
      bottomActions.innerHTML = `
        <button type="button" class="arch-rge-action-btn btn-rge-component btn-rge-comment" title="Component">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15.536 11.293a1 1 0 0 0 0 1.414l2.376 2.377a1 1 0 0 0 1.414 0l2.377-2.377a1 1 0 0 0 0-1.414l-2.377-2.377a1 1 0 0 0-1.414 0z"/><path d="M2.297 11.293a1 1 0 0 0 0 1.414l2.377 2.377a1 1 0 0 0 1.414 0l2.377-2.377a1 1 0 0 0 0-1.414L6.088 8.916a1 1 0 0 0-1.414 0z"/><path d="M8.916 17.912a1 1 0 0 0 0 1.415l2.377 2.376a1 1 0 0 0 1.414 0l2.377-2.376a1 1 0 0 0 0-1.415l-2.377-2.376a1 1 0 0 0-1.414 0z"/><path d="M8.916 4.674a1 1 0 0 0 0 1.414l2.377 2.376a1 1 0 0 0 1.414 0l2.377-2.376a1 1 0 0 0 0-1.414l-2.377-2.377a1 1 0 0 0-1.414 0z"/></svg>
        </button>
        <button type="button" class="arch-rge-action-btn btn-rge-del" title="Delete element">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
        </button>
        <button type="button" class="arch-rge-action-btn btn-rge-dup" title="Copy / Duplicate element">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
        </button>
      `;

      bottomActions.querySelector('.btn-rge-del')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.removeSelectedElement(effectiveActionUnit);
      });

      bottomActions.querySelector('.btn-rge-dup')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.duplicateSelectedElement(effectiveActionUnit);
      });

      bottomActions.querySelector('.btn-rge-component, .btn-rge-comment')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const componentBtn = document.querySelector<HTMLButtonElement>('#btn-prop-component, #btn-prop-comment');
        componentBtn?.click();
      });

      this.overlayLayer.appendChild(bottomActions);
      this.bottomActions = bottomActions;
    }

    // 3. Floating Rich Text Toolbar (ONLY shown when actively in text edit mode)
    const showTextToolbar = this.isEditingText && Boolean(editableHost) && Boolean(ifrDoc);

    if (showTextToolbar && editableHost && ifrDoc) {
      const textToolbar = document.createElement('div');
      textToolbar.className = 'arch-rge-text-toolbar';
      // Preserve the text selection so color apply works after focus moves to the toolbar
      const savedSelection = ifrDoc.getSelection();
      let savedRange = (savedSelection && savedSelection.rangeCount > 0)
        ? savedSelection.getRangeAt(0).cloneRange()
        : null;
      const saveSelection = () => {
        const s = ifrDoc.getSelection();
        if (s && s.rangeCount > 0) savedRange = s.getRangeAt(0).cloneRange();
      };
      const restoreSelection = () => {
        if (!savedRange) return;
        try {
          const sel = ifrDoc.getSelection();
          if (sel) {
            sel.removeAllRanges();
            sel.addRange(savedRange);
          }
        } catch (e) { /* ignore */ }
      };
      const onSelChange = () => saveSelection();
      ifrDoc.addEventListener('selectionchange', onSelChange);
      textToolbar.innerHTML = `
        <div class="arch-rge-toolbar-row">
          <button type="button" class="arch-toolbar-btn" data-cmd="bold" title="Bold (Ctrl+B)"><b>B</b></button>
          <button type="button" class="arch-toolbar-btn" data-cmd="italic" title="Italic (Ctrl+I)"><i>I</i></button>
          <button type="button" class="arch-toolbar-btn" data-cmd="underline" title="Underline (Ctrl+U)"><u>U</u></button>
          <button type="button" class="arch-toolbar-btn" data-cmd="strikeThrough" title="Strikethrough"><s>S</s></button>
          <span class="arch-toolbar-divider"></span>
          <button type="button" class="arch-toolbar-btn arch-toolbar-btn--color" id="btn-tb-text-color" title="Text Color">
            <span style="font-weight: 700; font-size: 11px;">A</span>
            <span class="arch-toolbar-color-indicator" id="tb-color-bar" style="background: #101112;"></span>
            <input type="color" id="tb-text-input" style="position:absolute;opacity:0;width:0;height:0;border:none;padding:0;margin:0;" value="#101112" />
          </button>
          <button type="button" class="arch-toolbar-btn arch-toolbar-btn--color" id="btn-tb-hilite-color" title="Highlight Color" style="position:relative;">

            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m18 2 4 4-12 12H6v-4L18 2z"/></svg>
            <span class="arch-toolbar-color-indicator" id="tb-hilite-bar" style="background: #facc15;"></span>
            <input type="color" id="tb-hilite-input" style="position:absolute;opacity:0;width:0;height:0;border:none;padding:0;margin:0;" value="#facc15" />
          </button>
          <span class="arch-toolbar-divider"></span>
          <button type="button" class="arch-toolbar-btn" data-cmd="superscript" title="Superscript">X<sup>2</sup></button>
          <button type="button" class="arch-toolbar-btn" data-cmd="subscript" title="Subscript">X<sub>2</sub></button>
          <button type="button" class="arch-toolbar-btn" id="btn-tb-special-char" title="Special characters">&Omega;</button>
          <span class="arch-toolbar-divider"></span>
          <button type="button" class="arch-toolbar-btn" id="btn-tb-align" title="Text Alignment">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="15" y2="12"/><line x1="3" y1="18" x2="18" y2="18"/></svg>
            <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="margin-left: 2px;"><path d="m6 9 6 6 6-6"/></svg>
          </button>
          <button type="button" class="arch-toolbar-btn" data-cmd="undo" title="Undo">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"/></svg>
          </button>
          <button type="button" class="arch-toolbar-btn" id="btn-tb-link" title="Insert Link">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/><line x1="8" x2="16" y1="12" y2="12"/></svg>
          </button>
          <button type="button" class="arch-toolbar-btn" id="btn-tb-unlink" data-cmd="unlink" title="Remove Link">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/><line x1="2" x2="22" y1="2" y2="22"/></svg>
          </button>
          <span class="arch-toolbar-divider"></span>
          <button type="button" class="arch-toolbar-btn" id="btn-tb-more" title="More options">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <circle cx="12" cy="12" r="1.5"/>
              <circle cx="19" cy="12" r="1.5"/>
              <circle cx="5" cy="12" r="1.5"/>
            </svg>
          </button>
        </div>
        <div class="arch-tb-more-dropdown" style="display: none;">
          <button type="button" class="arch-tb-dropdown-item" id="btn-tb-emoji" title="Insert Emoji">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/></svg>
            <span>Insert emoji</span>
          </button>
          <button type="button" class="arch-tb-dropdown-item" id="btn-tb-expand" title="Expand">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>
            <span>Expand</span>
          </button>
          <div class="arch-tb-dropdown-divider"></div>
          <button type="button" class="arch-tb-dropdown-item" id="btn-tb-special-links" title="Special Links">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
            <span>Special links</span>
          </button>
          <button type="button" class="arch-tb-dropdown-item" id="btn-tb-merge-tags" title="Merge Tags">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>
            <span>Merge tags</span>
          </button>
        </div>
      `;

      // Popovers & More (...) Dropdown
      const moreBtn = textToolbar.querySelector<HTMLButtonElement>('#btn-tb-more');
      const moreDropdown = textToolbar.querySelector<HTMLElement>('.arch-tb-more-dropdown');

      let specialCharPopover: HTMLDivElement | null = null;
      let emojiPopover: HTMLDivElement | null = null;

      // Bind formatting actions
      textToolbar.querySelectorAll<HTMLButtonElement>('[data-cmd]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (moreDropdown) {
            moreDropdown.style.display = 'none';
            moreBtn?.classList.remove('is-active');
          }
          if (this.linkPopover) {
            this.hideLinkPopover();
          }
          const cmd = btn.getAttribute('data-cmd');
          if (cmd && ifrDoc) {
            if (cmd === 'unlink') {
              const sel = ifrDoc.getSelection();
              let anchor: HTMLAnchorElement | null = null;
              if (sel && sel.anchorNode) {
                anchor = ((sel.anchorNode.nodeType === Node.ELEMENT_NODE
                  ? (sel.anchorNode as HTMLElement)
                  : sel.anchorNode.parentElement)?.closest('a')) as HTMLAnchorElement | null;
              }
              if (!anchor && savedRange) {
                const startParent = savedRange.startContainer.nodeType === Node.ELEMENT_NODE
                  ? (savedRange.startContainer as HTMLElement)
                  : savedRange.startContainer.parentElement;
                anchor = (startParent?.closest('a')) as HTMLAnchorElement | null;
              }
              if (anchor) {
                const parent = anchor.parentNode;
                while (anchor.firstChild) {
                  parent?.insertBefore(anchor.firstChild, anchor);
                }
                anchor.remove();
                this.onStructureChanged();
                return;
              }
            }
            ifrDoc.execCommand(cmd, false);
            this.onStructureChanged();
          }
        });
      });

      moreBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.linkPopover) { this.hideLinkPopover(); }
        if (specialCharPopover) { specialCharPopover.remove(); specialCharPopover = null; }
        if (emojiPopover) { emojiPopover.remove(); emojiPopover = null; }

        const isVisible = moreDropdown?.style.display !== 'none';
        if (moreDropdown) {
          moreDropdown.style.display = isVisible ? 'none' : 'flex';
        }
        moreBtn.classList.toggle('is-active', !isVisible);
      });

      moreDropdown?.addEventListener('mousedown', (e) => e.stopPropagation());
      moreDropdown?.addEventListener('click', (e) => e.stopPropagation());

      textToolbar.querySelector('#btn-tb-link')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (moreDropdown) {
          moreDropdown.style.display = 'none';
          moreBtn?.classList.remove('is-active');
        }
        if (specialCharPopover) {
          specialCharPopover.remove();
          specialCharPopover = null;
        }
        if (emojiPopover) {
          emojiPopover.remove();
          emojiPopover = null;
        }
        if (this.linkPopover) {
          this.hideLinkPopover();
          return;
        }
        saveSelection();
        this.showLinkPopover(savedRange || undefined);
      });

      textToolbar.querySelector('#btn-tb-text-color')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const textColorInput = textToolbar.querySelector<HTMLInputElement>('#tb-text-input');
        if (textColorInput) {
          saveSelection();
          textColorInput.click();
        }
      });

      const applyTextColor = (color: string) => {
        if (color && ifrDoc) {
          restoreSelection();
          ifrDoc.execCommand('foreColor', false, color);
          const bar = textToolbar.querySelector<HTMLElement>('#tb-color-bar');
          if (bar) bar.style.background = color;
          const input = textToolbar.querySelector<HTMLInputElement>('#tb-text-input');
          if (input) input.value = color;
          this.onStructureChanged();
        }
      };

      const textColorInput = textToolbar.querySelector<HTMLInputElement>('#tb-text-input');

      if (textColorInput) {
        textColorInput.addEventListener('click', (e) => e.stopPropagation());
        textColorInput.addEventListener('change', () => {
          const color = textColorInput.value;
          if (color) applyTextColor(color);
        });
      }

      const hiliteInput = textToolbar.querySelector<HTMLInputElement>('#tb-hilite-input');
      const hiliteBar = textToolbar.querySelector<HTMLElement>('#tb-hilite-bar');
      const hiliteBtn = textToolbar.querySelector<HTMLButtonElement>('#btn-tb-hilite-color');

      const applyHilite = (color: string) => {
        if (color && ifrDoc) {
          restoreSelection();
          ifrDoc.execCommand('hiliteColor', false, color);
          if (hiliteBar) hiliteBar.style.background = color;
          if (hiliteInput) hiliteInput.value = color;
          this.onStructureChanged();
        }
      };

      hiliteBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (hiliteInput) {
          saveSelection();
          hiliteInput.click();
        }
      });

      if (hiliteInput) {
        hiliteInput.addEventListener('click', (e) => e.stopPropagation());
        hiliteInput.addEventListener('change', () => {
          const color = hiliteInput.value;
          if (color) applyHilite(color);
        });
        hiliteInput.addEventListener('input', () => {
          const bar = textToolbar.querySelector<HTMLElement>('#tb-hilite-bar');
          if (bar && hiliteInput.value) bar.style.background = hiliteInput.value;
        });
      }

      textToolbar.querySelector('#btn-tb-align')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const cur = editableHost.style.textAlign || 'left';
        const next = cur === 'left' ? 'center' : cur === 'center' ? 'right' : 'left';
        editableHost.style.textAlign = next;
        this.onStructureChanged();
      });

      textToolbar.querySelector('#btn-tb-special-char')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (moreDropdown) {
          moreDropdown.style.display = 'none';
          moreBtn?.classList.remove('is-active');
        }
        if (this.linkPopover) {
          this.hideLinkPopover();
        }
        if (emojiPopover) {
          emojiPopover.remove();
          emojiPopover = null;
        }
        if (specialCharPopover) {
          specialCharPopover.remove();
          specialCharPopover = null;
          return;
        }
        saveSelection();

        const popover = document.createElement('div');
        popover.className = 'arch-special-char-popover';
        popover.innerHTML = `
          <div class="arch-special-char-header">
            <span class="arch-special-char-title">Special Characters</span>
            <button type="button" class="arch-special-char-close" title="Close">&times;</button>
          </div>
          <div class="arch-special-char-search-wrap">
            <input type="text" class="arch-special-char-search" placeholder="Search symbol or name..." />
          </div>
          <div class="arch-special-char-categories">
            ${SPECIAL_CHAR_CATEGORIES.map((c, i) => `<button type="button" class="arch-special-char-cat-btn${i === 0 ? ' is-active' : ''}" data-cat="${c}">${c}</button>`).join('')}
          </div>
          <div class="arch-special-char-grid"></div>
        `;

        let activeCat: string = 'All';
        let searchTerm = '';
        const grid = popover.querySelector<HTMLElement>('.arch-special-char-grid')!;
        const searchInput = popover.querySelector<HTMLInputElement>('.arch-special-char-search')!;

        const renderGrid = () => {
          const term = searchTerm.trim().toLowerCase();
          const filtered = SPECIAL_CHARACTERS.filter((item) => {
            const matchCat = activeCat === 'All' || item.category === activeCat;
            if (!matchCat) return false;
            if (!term) return true;
            return item.char.includes(term) || item.name.toLowerCase().includes(term);
          });

          if (filtered.length === 0) {
            grid.innerHTML = '<div class="arch-special-char-empty">No characters found</div>';
            return;
          }

          grid.innerHTML = filtered.map((item) =>
            `<button type="button" class="arch-special-char-btn" data-char="${item.char}" title="${item.name}">${item.char}</button>`
          ).join('');
        };

        renderGrid();

        const categories = popover.querySelector<HTMLElement>('.arch-special-char-categories');
        let isDown = false;
        let startX = 0;
        let scrollStart = 0;
        let hasDragged = false;

        if (categories) {
          // Horizontal mouse wheel scrolling without showing any scrollbar
          categories.addEventListener('wheel', (ev) => {
            if (ev.deltaY !== 0 || ev.deltaX !== 0) {
              ev.preventDefault();
              categories.scrollLeft += (ev.deltaY || ev.deltaX) * 0.9;
            }
          }, { passive: false });

          // Drag-to-scroll interaction for horizontal category buttons
          categories.addEventListener('mousedown', (ev) => {
            isDown = true;
            hasDragged = false;
            startX = ev.pageX - categories.offsetLeft;
            scrollStart = categories.scrollLeft;
          });

          window.addEventListener('mousemove', (ev) => {
            if (!isDown) return;
            const x = ev.pageX - categories.offsetLeft;
            const walk = x - startX;
            if (Math.abs(walk) > 4) {
              hasDragged = true;
            }
            categories.scrollLeft = scrollStart - walk;
          });

          window.addEventListener('mouseup', () => {
            isDown = false;
          });
        }

        popover.querySelectorAll<HTMLButtonElement>('.arch-special-char-cat-btn').forEach((btn) => {
          btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (hasDragged) {
              hasDragged = false;
              return;
            }
            popover.querySelectorAll('.arch-special-char-cat-btn').forEach((b) => b.classList.remove('is-active'));
            btn.classList.add('is-active');
            activeCat = btn.getAttribute('data-cat') || 'All';
            renderGrid();
            btn.scrollIntoView?.({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
          });
        });

        searchInput.addEventListener('input', () => {
          searchTerm = searchInput.value;
          renderGrid();
        });

        grid.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const btn = (ev.target as HTMLElement).closest<HTMLButtonElement>('.arch-special-char-btn');
          if (!btn) return;
          const char = btn.getAttribute('data-char');
          if (!char) return;
          editableHost.focus();
          restoreSelection();
          ifrDoc.execCommand('insertText', false, char);
          saveSelection();
          this.onStructureChanged();
          popover.remove();
          specialCharPopover = null;
        });

        popover.querySelector('.arch-special-char-close')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          popover.remove();
          specialCharPopover = null;
        });

        popover.addEventListener('keydown', (ev) => {
          if (ev.key === 'Escape') {
            ev.stopPropagation();
            popover.remove();
            specialCharPopover = null;
            editableHost.focus();
          }
        });

        popover.addEventListener('mousedown', (ev) => ev.stopPropagation());
        popover.addEventListener('click', (ev) => ev.stopPropagation());

        textToolbar.appendChild(popover);
        specialCharPopover = popover;
        setTimeout(() => searchInput.focus(), 0);
      });

      // Emoji picker (emoji-picker-element web component, lazy-loaded on first open)
      textToolbar.querySelector('#btn-tb-emoji')?.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (moreDropdown) {
          moreDropdown.style.display = 'none';
          moreBtn?.classList.remove('is-active');
        }
        if (this.linkPopover) {
          this.hideLinkPopover();
        }
        if (specialCharPopover) {
          specialCharPopover.remove();
          specialCharPopover = null;
        }
        if (emojiPopover) {
          emojiPopover.remove();
          emojiPopover = null;
          return;
        }
        saveSelection();
        await import('emoji-picker-element');
        const popover = document.createElement('div');
        popover.className = 'arch-emoji-popover';
        const picker = document.createElement('emoji-picker');
        picker.classList.add('light');
        picker.addEventListener('emoji-click', (ev) => {
          const unicode = ev.detail.unicode;
          if (!unicode) return;
          editableHost.focus();
          restoreSelection();
          ifrDoc.execCommand('insertText', false, unicode);
          saveSelection();
          this.onStructureChanged();
        });
        popover.appendChild(picker);
        // Let the picker's search box receive focus (the toolbar suppresses mousedown below)
        popover.addEventListener('mousedown', (ev) => ev.stopPropagation());
        popover.addEventListener('click', (ev) => ev.stopPropagation());
        textToolbar.appendChild(popover);
        emojiPopover = popover;
      });

      textToolbar.querySelector('#btn-tb-expand')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (moreDropdown) {
          moreDropdown.style.display = 'none';
          moreBtn?.classList.remove('is-active');
        }
      });

      // Prevent clicking buttons in the toolbar from blurring the iframe or dropping the active text selection
      textToolbar.addEventListener('mousedown', (e) => {
        e.preventDefault();
      });

      this.overlayLayer.appendChild(textToolbar);
      this.textToolbar = textToolbar;
      this.floatingToolbar = textToolbar;
      this.syncTextToolbarVisibility();
    }

    // 4. Element Resize Handles (Corner & Side Handles for Image, Button, Text Element)
    if (!this.isPenEditMode && this.activeMoveableUnit === unit && !isRowElement(unit) && !isColumnElement(unit)) {
      const selectedEl =
        this.iframe.contentDocument?.querySelector<HTMLElement>('.arch-selected-element') ||
        this.selectedElement ||
        unit;
      const targetEl = innerTarget || selectedEl || unit;

      const isDirectImageSelected =
        unit.tagName.toLowerCase() === 'img' ||
        (selectedEl.tagName.toLowerCase() === 'img' && targetEl !== unit);
      const targetImg = isDirectImageSelected ? ImageAdapter.findImage(selectedEl, unit) : null;

      const isButton =
        !targetImg &&
        (isButtonComponent(selectedEl) ||
          (isButtonComponent(unit) && !unit.classList.contains('image_block')));
      const targetBtn = isButton ? resolveButtonAnatomy(selectedEl, unit).anchor : null;

      // Only show text resize handles when the text element itself is directly selected,
      // NEVER when only the parent block/row is clicked!
      const isDirectTextSelected =
        !targetImg &&
        !isButton &&
        !this.isEditingText &&
        isTextLeafElement(unit) &&
        unit === selectedEl;
      const targetText = isDirectTextSelected ? (TextAdapter.getTextHost(selectedEl, unit) || selectedEl) : null;

      let resizableTarget: HTMLElement | null = null;
      let resizableKind: 'image' | 'button' | 'text' | null = null;

      if (targetImg) {
        resizableTarget = targetImg;
        resizableKind = 'image';
      } else if (targetBtn) {
        resizableTarget = targetBtn;
        resizableKind = 'button';
      } else if (targetText) {
        resizableTarget = targetText;
        resizableKind = 'text';
      }

      if (resizableTarget && resizableKind) {
        const handleDefs: Array<{
          side: 'nw' | 'ne' | 'sw' | 'se' | 'e' | 'w' | 's';
          dirX: number;
          dirY: number;
          mode: 'box' | 'font';
          title: string;
        }> = [
          {
            side: 'nw',
            dirX: -1,
            dirY: -1,
            mode: resizableKind === 'text' ? 'font' : 'box',
            title: resizableKind === 'text' ? 'Drag to scale font size' : `Drag to resize ${resizableKind}`
          },
          {
            side: 'ne',
            dirX: 1,
            dirY: -1,
            mode: resizableKind === 'text' ? 'font' : 'box',
            title: resizableKind === 'text' ? 'Drag to scale font size' : `Drag to resize ${resizableKind}`
          },
          {
            side: 'sw',
            dirX: -1,
            dirY: 1,
            mode: resizableKind === 'text' ? 'font' : 'box',
            title: resizableKind === 'text' ? 'Drag to scale font size' : `Drag to resize ${resizableKind}`
          },
          {
            side: 'se',
            dirX: 1,
            dirY: 1,
            mode: resizableKind === 'text' ? 'font' : 'box',
            title: resizableKind === 'text' ? 'Drag to scale font size' : `Drag to resize ${resizableKind}`
          },
          {
            side: 'e',
            dirX: 1,
            dirY: 0,
            mode: 'box',
            title: `Drag to resize ${resizableKind} width`
          },
          {
            side: 'w',
            dirX: -1,
            dirY: 0,
            mode: 'box',
            title: `Drag to resize ${resizableKind} width`
          },
          {
            side: 's',
            dirX: 0,
            dirY: 1,
            mode: 'box',
            title: `Drag to resize ${resizableKind} height`
          }
        ];

        for (const def of handleDefs) {
          const handle = document.createElement('div');
          handle.className = `arch-resize-handle arch-resize-handle--${def.side}`;
          handle.dataset.corner = def.side;
          handle.dataset.side = def.side;
          handle.title = def.title;

          handle.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();

            const selectedEl =
              this.iframe.contentDocument?.querySelector<HTMLElement>('.arch-selected-element') ||
              this.activeMoveableUnit ||
              unit;
            const targetElRect = selectedEl ? selectedEl.getBoundingClientRect() : resizableTarget!.getBoundingClientRect();

            // Resolve the true layout column / container cell.
            // For elements nested inside component helper tables (e.g. bulletproof buttons or social strips),
            // the immediate closest('td, th') is just an internal tight wrapper cell whose width equals the element.
            // Look up past nested component tables to find the enclosing column, row, or content container.
            let colCell = resizableTarget!.closest('td, th') as HTMLElement | null;
            if (colCell) {
              const nestedTable = colCell.closest('table');
              if (nestedTable && nestedTable.parentElement) {
                const parentCell = (nestedTable.parentElement.closest('td, th') ||
                  nestedTable.closest('td.column, th.column, div.column') ||
                  unit.closest('td, th')) as HTMLElement | null;
                if (parentCell && parentCell !== colCell) {
                  colCell = parentCell;
                }
              }
            }

            const unitRect = unit?.getBoundingClientRect();
            const colRect = colCell?.getBoundingClientRect();
            const colWidth = (colRect && colRect.width > 40)
              ? colRect.width
              : (unitRect && unitRect.width > 40 ? unitRect.width : 600);
            const maxWidth = Math.round(colWidth);

            let parsedWidth = 120;
            let parsedHeight = 80;
            if (resizableKind === 'image') {
              parsedWidth =
                parseInt(ImageAdapter.getWidth(resizableTarget!, unit), 10) ||
                parseInt(resizableTarget!.getAttribute('width') || '', 10) ||
                200;
              parsedHeight =
                parseInt(ImageAdapter.getHeight(resizableTarget!, unit), 10) ||
                parseInt(resizableTarget!.getAttribute('height') || '', 10) ||
                (targetElRect.height > 0 ? Math.round(targetElRect.height) : 150);
            } else if (resizableKind === 'button') {
              parsedWidth =
                parseInt(ButtonAdapter.getWidth(resizableTarget!, unit), 10) ||
                parseInt(resizableTarget!.style.width || '', 10) ||
                140;
            } else if (resizableKind === 'text') {
              parsedWidth =
                parseInt(TextAdapter.getWidth(resizableTarget!, unit), 10) ||
                colWidth ||
                300;
            }
            const startWidth = targetElRect.width > 0 ? targetElRect.width : (resizableTarget!.getBoundingClientRect().width > 0 ? resizableTarget!.getBoundingClientRect().width : parsedWidth);

            this.activeElementResize = {
              kind: resizableKind!,
              target: resizableTarget!,
              unit,
              startX: e.clientX,
              startY: e.clientY,
              startWidth,
              startHeight: targetElRect.height > 0 ? targetElRect.height : (resizableKind === 'image' ? parsedHeight : 40),
              maxWidth: Math.max(maxWidth, Math.round(startWidth)),
              dirX: def.dirX,
              dirY: def.dirY,
              mode: def.mode,
              startFontSize: resizableKind === 'text' ? TextAdapter.getFontSize(resizableTarget!, unit) : undefined,
              startPadY: resizableKind === 'button' ? ButtonAdapter.getPaddingY(resizableTarget!, unit) : undefined
            };

            this.overlayLayer.style.pointerEvents = 'auto';
          });

          this.overlayLayer.appendChild(handle);
          this.resizeHandles.push(handle);
        }
      }
    }

    // 5. Column Resize Handles (only when row or column itself is selected)
    if (!this.isPenEditMode && this.viewportMode !== 'mobile' && (isRowElement(unit) || isColumnElement(unit))) {
      const row = isRowElement(unit)
        ? unit
        : (unit.closest('table.row, table.row-content, tr, section') as HTMLElement | null);
      if (row) {
        const cols = ColumnLayoutAdapter.getColumnsInRow(row);
        if (cols.length >= 2) {
          for (let i = 0; i < cols.length - 1; i++) {
            const handle = document.createElement('div');
            handle.className = 'arch-col-resize-handle';
            handle.title = 'Drag to resize columns';
            handle.dataset.colIndex = String(i);

            const grip = document.createElement('div');
            grip.className = 'arch-col-resize-grip';
            handle.appendChild(grip);

            handle.addEventListener('mousedown', (e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              e.stopPropagation();

              const leftCol = cols[i];
              const rightCol = cols[i + 1];
              const leftRect = leftCol.getBoundingClientRect();
              const rightRect = rightCol.getBoundingClientRect();

              const leftWidth = leftRect.width;
              const rightWidth = rightRect.width;
              const pairTotalWidth = leftWidth + rightWidth;

              let p1 = parseFloat(leftCol.getAttribute('width') || leftCol.style.width || '');
              let p2 = parseFloat(rightCol.getAttribute('width') || rightCol.style.width || '');

              if (isNaN(p1) || isNaN(p2) || p1 <= 0 || p2 <= 0) {
                const table = leftCol.closest('table.row-content, table.row') as HTMLElement | null;
                const tableWidth = table?.getBoundingClientRect().width || row.getBoundingClientRect().width;
                p1 = tableWidth > 0 ? (leftWidth / tableWidth) * 100 : 50;
                p2 = tableWidth > 0 ? (rightWidth / tableWidth) * 100 : 50;
              }

              const pairTotalPct = p1 + p2;

              this.activeColumnResize = {
                handle,
                row,
                leftCol,
                rightCol,
                startX: e.clientX,
                leftStartWidth: leftWidth,
                rightStartWidth: rightWidth,
                pairTotalWidth,
                leftStartPct: p1,
                rightStartPct: p2,
                pairTotalPct
              };

              handle.classList.add('active');
              this.overlayLayer.style.pointerEvents = 'auto';
            });

            this.overlayLayer.appendChild(handle);
            this.columnResizeHandles.push(handle);
          }
        }
      }
    }

    this.positionFloatingToolbar(unit);
  }

  /**
   * Positions the RGE Move Handle, Bottom Actions, and Floating Text Toolbar relative to `unit` inside the iframe.
   */
  private positionFloatingToolbar(unit: HTMLElement, toolbar?: HTMLElement): void {
    const unitRect = unit.getBoundingClientRect();
    const iframeRect = this.iframe.getBoundingClientRect();
    const containerRect = this.containerElement.getBoundingClientRect();

    const offsetX = iframeRect.left - containerRect.left;
    const offsetY = iframeRect.top - containerRect.top;
    const zoom = this.zoomLevel;

    // 1. Resolve selected element and target bounding box (Figma-style hierarchy)
    const isRowOrCol = isRowElement(unit) || isColumnElement(unit);
    const selectedEl =
      (this.selectedElement && this.selectedElement !== this.iframe.contentDocument?.body && this.selectedElement.classList?.contains('arch-selected-element') ? this.selectedElement : null) ||
      this.iframe.contentDocument?.querySelector<HTMLElement>('.arch-selected-element') ||
      this.activeMoveableUnit ||
      unit;

    const isDirectImageSelected =
      !isRowOrCol &&
      (unit.tagName.toLowerCase() === 'img' ||
        (selectedEl.tagName.toLowerCase() === 'img' && selectedEl !== unit));
    const targetImg = isDirectImageSelected ? ImageAdapter.findImage(selectedEl, unit) : null;

    const isButton =
      !isRowOrCol &&
      !targetImg &&
      (isButtonComponent(selectedEl) ||
        (isButtonComponent(unit) && !unit.classList.contains('image_block')));

    // Only show text resize handles when the text element itself is directly selected,
    // NEVER when only the parent block/row is clicked!
    const isDirectTextSelected =
      !isRowOrCol &&
      !targetImg &&
      !isButton &&
      !this.isEditingText &&
      isTextLeafElement(unit) &&
      unit === selectedEl;

    const editableHost = findEditableTextHost(selectedEl, unit);
    const textMoveTarget = editableHost &&
      (this.isEditingText || this.selectedElement === editableHost)
      ? this.resolveTextMoveTarget(editableHost)
      : null;

    let targetNode: HTMLElement | null = null;
    if (targetImg) {
      targetNode = targetImg;
    } else if (isButton) {
      targetNode = resolveButtonAnatomy(selectedEl, unit).anchor;
    } else if (isDirectTextSelected) {
      targetNode = TextAdapter.getTextHost(selectedEl, unit) || selectedEl;
    }

    const effectiveTargetEl =
      (this.isEditingText && !isButton && editableHost)
        ? editableHost
        : (textMoveTarget || targetNode || selectedEl);
    const elRect = effectiveTargetEl?.getBoundingClientRect();
    const targetRect =
      elRect && (elRect.width > 0 || elRect.height > 0)
        ? elRect
        : unitRect;
    const targetLeft = offsetX + targetRect.left * zoom;
    const targetTop = offsetY + targetRect.top * zoom;
    const targetWidth = targetRect.width * zoom;
    const targetHeight = targetRect.height * zoom;
    const targetRight = targetLeft + targetWidth;
    const targetBottom = targetTop + targetHeight;

    // 2. Bottom-right action bar (attached directly to the bottom-right corner of the selected item)
    if (this.bottomActions) {
      const actionsHeight = 28;
      const actionsWidth = this.bottomActions.offsetWidth || 84;
      let actionsTop = targetBottom;
      if (actionsTop + actionsHeight > containerRect.height - 4) {
        actionsTop = Math.max(4, targetBottom - actionsHeight);
      }
      let actionsLeft = targetRight - actionsWidth;
      if (actionsLeft + actionsWidth > containerRect.width - 4) {
        actionsLeft = Math.max(4, containerRect.width - actionsWidth - 4);
      }
      if (actionsLeft < 4) {
        actionsLeft = 4;
      }
      this.bottomActions.style.top = `${actionsTop}px`;
      this.bottomActions.style.left = `${actionsLeft}px`;
    }

    // 3. Floating rich-text toolbar: top-right above selected element border with a consistent gap,
    //    or bottom-left below the border with the same gap when top space is insufficient.
    const tb = this.textToolbar || toolbar;
    if (tb) {
      let anchorTop = targetTop;
      let anchorBottom = targetBottom;
      let anchorLeft = targetLeft;

      const ifrDoc = this.iframe.contentDocument;
      const sel = ifrDoc?.getSelection();
      if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
        try {
          const range = sel.getRangeAt(0);
          const rangeRect = range.getBoundingClientRect();
          if (rangeRect && rangeRect.width > 0 && rangeRect.height > 0) {
            anchorTop = offsetY + rangeRect.top * zoom;
            anchorBottom = offsetY + rangeRect.bottom * zoom;
            anchorLeft = offsetX + rangeRect.left * zoom;
          }
        } catch (_) {}
      }

      const toolbarGap = 6;
      const edgePadding = 6;
      const tbWidth = tb.offsetWidth || 340;
      const tbHeight = tb.offsetHeight || 60;
      const fitsAbove = anchorTop - tbHeight - toolbarGap >= edgePadding;
      const top = fitsAbove
        ? anchorTop - tbHeight - toolbarGap
        : anchorBottom + toolbarGap;
      const rawLeft = anchorLeft;

      const maxLeft = Math.max(edgePadding, containerRect.width - tbWidth - edgePadding);
      const left = Math.max(edgePadding, Math.min(rawLeft, maxLeft));
      tb.style.top = `${Math.round(top)}px`;
      tb.style.left = `${Math.round(left)}px`;
    }

    // 4. Selection overlay (tint for selections; move-target border during text editing)
    if (this.selectionOverlay) {
      this.selectionOverlay.classList.toggle('arch-selection-overlay--move-target', Boolean(textMoveTarget));
      if (!textMoveTarget && effectiveTargetEl?.classList?.contains('arch-has-hovered-child')) {
        this.selectionOverlay.style.display = 'none';
      } else {
        const width = targetWidth > 0 ? `${targetWidth}px` : '100%';
        const height = targetHeight > 0 ? `${targetHeight}px` : 'auto';
        this.selectionOverlay.style.display = 'block';
        this.selectionOverlay.style.top = `${targetTop}px`;
        this.selectionOverlay.style.left = `${targetLeft}px`;
        this.selectionOverlay.style.width = width;
        this.selectionOverlay.style.height = height;
        this.selectionOverlay.style.backgroundColor = this.isEditingText ? 'transparent' : '';

        try {
          const comp = this.iframe.contentWindow?.getComputedStyle(effectiveTargetEl);
          if (comp && comp.borderRadius && comp.borderRadius !== '0px') {
            this.selectionOverlay.style.borderRadius = comp.borderRadius;
          } else {
            this.selectionOverlay.style.borderRadius = '0px';
          }
        } catch {
          this.selectionOverlay.style.borderRadius = '0px';
        }
      }
    }

    if (this.moveHandle) {
      const size = 24;
      const left = Math.max(0, Math.min(
        containerRect.width - size,
        targetRight - size / 2
      ));
      const top = Math.max(0, Math.min(
        containerRect.height - size,
        targetTop + targetHeight / 2 - size / 2
      ));
      this.moveHandle.style.left = `${left}px`;
      this.moveHandle.style.top = `${top}px`;
    }

    for (const handle of this.resizeHandles) {
      const side = handle.dataset.side || handle.dataset.corner;
      let hTop = 0;
      let hLeft = 0;

      if (side === 'nw' || side === 'ne') {
        hTop = targetTop - 5;
      } else if (side === 'sw' || side === 'se') {
        hTop = targetBottom - 5;
      } else if (side === 'e' || side === 'w') {
        hTop = targetTop + targetHeight / 2 - 9;
      } else if (side === 's') {
        hTop = targetBottom - 4;
      }

      if (side === 'nw' || side === 'sw') {
        hLeft = targetLeft - 5;
      } else if (side === 'ne' || side === 'se') {
        hLeft = targetRight - 5;
      } else if (side === 'e') {
        hLeft = targetRight - 4;
      } else if (side === 'w') {
        hLeft = targetLeft - 4;
      } else if (side === 's') {
        hLeft = targetLeft + targetWidth / 2 - 9;
      }

      handle.style.top = `${hTop}px`;
      handle.style.left = `${hLeft}px`;
    }

    // 5. Column resize handles (only when row or column itself is selected)
    if (this.columnResizeHandles.length > 0) {
      const row = (isRowElement(unit) || isColumnElement(unit))
        ? (isRowElement(unit)
            ? unit
            : (unit.closest('table.row, table.row-content, tr, section') as HTMLElement | null))
        : null;
      if (row) {
        const cols = ColumnLayoutAdapter.getColumnsInRow(row);
        for (const handle of this.columnResizeHandles) {
          const idx = parseInt(handle.dataset.colIndex || '-1', 10);
          if (idx >= 0 && idx < cols.length - 1) {
            const leftCol = cols[idx];
            const rightCol = cols[idx + 1];
            const leftRect = leftCol.getBoundingClientRect();
            const rightRect = rightCol.getBoundingClientRect();

            const boundaryX = offsetX + ((leftRect.right + rightRect.left) / 2) * zoom;
            const topY = offsetY + Math.min(leftRect.top, rightRect.top) * zoom;
            const height = Math.max(leftRect.height, rightRect.height) * zoom;

            handle.style.left = `${boundaryX}px`;
            handle.style.top = `${topY}px`;
            handle.style.height = `${height}px`;
          }
        }
      }
    }
  }

  private removeFloatingToolbar(): void {
    this.hideLinkPopover();
    if (this.bottomActions) {
      this.bottomActions.remove();
      this.bottomActions = null;
    }
    if (this.textToolbar) {
      this.textToolbar.remove();
      this.textToolbar = null;
    }
    if (this.floatingToolbar) {
      this.floatingToolbar.remove();
      this.floatingToolbar = null;
    }
    if (this.dimensionsBadge) {
      this.dimensionsBadge.remove();
      this.dimensionsBadge = null;
    }
    if (this.selectionOverlay) {
      this.selectionOverlay.remove();
      this.selectionOverlay = null;
    }
    if (this.moveHandle) {
      this.moveHandle.remove();
      this.moveHandle = null;
    }
    if (this.resizeHandles.length > 0) {
      this.resizeHandles.forEach((h) => h.remove());
      this.resizeHandles = [];
    }
    if (this.columnResizeHandles.length > 0) {
      this.columnResizeHandles.forEach((h) => h.remove());
      this.columnResizeHandles = [];
    }
    if (!this.pointerDragCandidate?.active && !this.activeElementResize && !this.activeColumnResize) {
      this.overlayLayer.style.pointerEvents = 'none';
    }
  }

  /**
   * Replaces the selected element only when the expected DOM reference is still current.
   */
  public replaceSelectedElement(expectedElement: HTMLElement, html: string): HTMLElement {
    const ifrDoc = this.iframe.contentDocument;
    const isMatchingSelection =
      this.selectedElement === expectedElement ||
      this.activeMoveableUnit === expectedElement ||
      (this.selectedElement && (this.selectedElement.contains(expectedElement) || expectedElement.contains(this.selectedElement))) ||
      (this.activeMoveableUnit && (this.activeMoveableUnit.contains(expectedElement) || expectedElement.contains(this.activeMoveableUnit)));

    if (!ifrDoc || !ifrDoc.body.contains(expectedElement) || !isMatchingSelection) {
      throw new Error('Cannot replace a stale selected element');
    }

    const template = ifrDoc.createElement('template');
    template.innerHTML = html;
    if (template.content.childElementCount !== 1) {
      throw new Error('Replacement HTML must contain exactly one root element');
    }

    const replacement = template.content.firstElementChild as HTMLElement;
    const hasJavaScriptProtocol = (value: string): boolean => {
      try {
        return new URL(value, ifrDoc.baseURI).protocol === 'javascript:';
      } catch {
        return false;
      }
    };
    if (
      replacement.matches('script') ||
      replacement.querySelector('script') ||
      Array.from(template.content.querySelectorAll('*')).some((element) =>
        element.matches('iframe, object, embed') ||
        Array.from(element.attributes).some((attribute) =>
          attribute.name.toLowerCase().startsWith('on') ||
          hasJavaScriptProtocol(attribute.value)
        )
      )
    ) {
      throw new Error('Replacement HTML contains executable markup');
    }

    expectedElement.replaceWith(replacement);
    this.selectedElement = replacement;
    if (this.activeMoveableUnit === expectedElement) this.activeMoveableUnit = replacement;
    this.onStructureChanged();
    return replacement;
  }

  /**
   * Invoked whenever the DOM structure or styling is altered.
   */
  public onStructureChanged(): void {
    const ifrDoc = this.iframe.contentDocument;
    if (ifrDoc) {
      this.enableDirectEditing(ifrDoc);
      if (this.activeMoveableUnit && this.selectedElement && ifrDoc.body.contains(this.activeMoveableUnit)) {
        this.activeMoveableUnit.classList.add('arch-selected-element');
        this.renderFloatingToolbar(this.activeMoveableUnit, this.selectedElement);
        const info = this.extractElementInfo(this.selectedElement, this.activeMoveableUnit);
        this.events.onSelectElement(info);
      }
    }

    const cleanHtml = this.getCleanHTML();
    this.lastRenderedHtml = cleanHtml;
    this.events.onContentChange(cleanHtml);
    this.emitLayersUpdate();
  }

  private emitLayersUpdate(): void {
    if (!this.events.onLayersChange) return;
    const layers = this.getLayerTree();
    this.events.onLayersChange(layers, this.activeMoveableUnit);
  }

  /**
   * Clears selection outlines and floating toolbar.
   */
  public clearSelection(): void {
    this.hideSpellcheckPopover();
    this.isEditingText = false;
    if (this.activeMoveableUnit) {
      this.activeMoveableUnit.classList.remove('arch-selected-element');
      this.activeMoveableUnit = null;
    }
    if (this.selectedElement) {
      this.selectedElement.classList.remove('arch-selected-element');
      this.selectedElement = null;
    }
    this.hoveredUnit = null;
    this.removeFloatingToolbar();

    const ifrDoc = this.iframe.contentDocument;
    if (ifrDoc) {
      ifrDoc.querySelectorAll('.arch-selected-element, .arch-hover-element, .arch-editing-text, .arch-has-hovered-child').forEach((el) => {
        el.classList.remove('arch-selected-element', 'arch-hover-element', 'arch-editing-text', 'arch-has-hovered-child');
        (el as HTMLElement).style?.removeProperty('caret-color');
      });
    }
  }

  /**
   * Extracts rich semantic element & unit information for the Inspector panel.
   */
  private extractElementInfo(el: HTMLElement, unit?: HTMLElement): SelectedElementInfo {
    const targetUnit = unit || this.findMoveableUnit(el);
    const effectiveMoveTarget = resolveEffectiveMoveUnit(targetUnit);
    const type = classifyElementType(el, targetUnit);
    const unitRole = classifyUnitRole(targetUnit);
    const axis = detectAxis(effectiveMoveTarget);
    const ancestry = getUnitAncestry(targetUnit, el);

    const style = el.style;
    const computed = this.iframe.contentWindow?.getComputedStyle(el);

    const canUp = canMoveUnit(targetUnit, 'up');
    const canDown = canMoveUnit(targetUnit, 'down');
    const canSelectParent = !!getParentStructuralUnit(targetUnit);

    let text = (el.textContent || '').trim();
    let src = el.getAttribute('src') || '';
    let alt = el.getAttribute('alt') || '';
    let url = el.getAttribute('href') || '';
    let bg = style.backgroundColor || computed?.backgroundColor || '';
    let color = style.color || computed?.color || '';
    let width = style.maxWidth || el.getAttribute('width') || '';
    let borderRadius = style.borderRadius || '';

    if (type === 'button') {
      text = ButtonAdapter.getLabel(el, targetUnit);
      url = ButtonAdapter.getUrl(el, targetUnit);
      bg = ButtonAdapter.getBackgroundColor(el, targetUnit) || bg;
      color = ButtonAdapter.getTextColor(el, targetUnit) || color;
      borderRadius = ButtonAdapter.getBorderRadius(el, targetUnit);
    } else if (type === 'image') {
      src = ImageAdapter.getSrc(el, targetUnit);
      alt = ImageAdapter.getAlt(el, targetUnit);
      url = ImageAdapter.getLinkUrl(el, targetUnit);
      width = ImageAdapter.getWidth(el, targetUnit);
    }

    const isRow = type === 'row' || type === 'section';
    const isCol = type === 'column';
    const tag = el.tagName.toLowerCase();
    const effectivePadEl = isRow
      ? targetUnit.querySelector<HTMLElement>('.row-content') || targetUnit
      : isCol
      ? targetUnit.querySelector<HTMLElement>('.border, .column-content') || targetUnit
      : (tag !== 'img' && tag !== 'table' && tag !== 'tr' && tag !== 'tbody' && el.style && (el.style.padding || el.style.paddingTop))
      ? el
      : el.closest<HTMLElement>('td.pad') || targetUnit.querySelector<HTMLElement>(':scope > tbody > tr > td.pad, :scope > tr > td.pad, td.pad, td') || targetUnit;

    return {
      tagName: el.tagName.toLowerCase(),
      type,
      unitRole,
      axis,
      text,
      src,
      alt,
      url,
      color,
      backgroundColor: bg,
      fontSize: style.fontSize || computed?.fontSize || '',
      textAlign: (style.textAlign || computed?.textAlign || '') as any,
      padding: effectivePadEl.style.padding || targetUnit.style.padding || style.padding || computed?.padding || '',
      width,
      borderRadius,
      canMoveUp: canUp,
      canMoveDown: canDown,
      canSelectParent,
      ancestry,
      element: el,
      unit: targetUnit
    };
  }

  /**
   * Binds dragover and drop handlers inside the iframe document for Palette items
   * and blocks native `contenteditable` text-drop corruption.
   */
  private bindIframeDragDrop(doc: Document, signal?: AbortSignal): void {
    doc.addEventListener(
      'dragstart',
      (e: DragEvent) => {
        if (this.readOnly || this.isPenEditMode) {
          e.preventDefault();
          return;
        }
        const target = e.target as HTMLElement | null;
        if (!target) return;

        // Prevent browser from dragging raw text/HTML snippets out of contenteditable
        if (target.nodeType === 3 || target.isContentEditable) {
          e.preventDefault();
          return;
        }

        const unit =
          this.activeMoveableUnit && this.activeMoveableUnit.contains(target)
            ? this.activeMoveableUnit
            : this.findMoveableUnit(target);

        if (unit && unit !== doc.body) {
          this.draggedUnit = unit;
          if (e.dataTransfer) {
            e.dataTransfer.setData('text/plain', 'arch-move-unit');
            e.dataTransfer.effectAllowed = 'move';
          }
        }
      },
      { signal }
    );

    doc.addEventListener(
      'dragend',
      () => {
        this.draggedUnit = null;
        this.overlayLayer.style.pointerEvents = 'none';
        this.clearDropIndicators();
      },
      { signal }
    );

    doc.addEventListener(
      'dragover',
      (e: DragEvent) => {
        if (this.readOnly || this.isPenEditMode) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        if (e.dataTransfer) {
          e.dataTransfer.dropEffect = this.draggedUnit ? 'move' : 'copy';
        }

        const target = e.target as HTMLElement;
        if (!target) return;
        this.updateDropTargetForElement(target, e.clientX, e.clientY);
      },
      { signal }
    );

    doc.addEventListener(
      'dragleave',
      (e: DragEvent) => {
        const related = e.relatedTarget as HTMLElement | null;
        if (!related || !doc.body.contains(related)) {
          this.clearDropIndicators();
          this.hoveredDropTarget = null;
        }
      },
      { signal }
    );

    doc.addEventListener(
      'drop',
      (e: DragEvent) => {
        if (this.readOnly) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        const data = e.dataTransfer?.getData('text/plain') || '';
        this.executeDrop(data);
      },
      { signal }
    );
  }

  private clearDropIndicators(keepDisplacementTransition = false, skipDisplacementClear = false): void {
    if (this.dropIndicatorEl) {
      this.dropIndicatorEl.remove();
      this.dropIndicatorEl = null;
    }
    if (!skipDisplacementClear) {
      this.clearColumnDisplacementPreview(keepDisplacementTransition);
    }
    const ifrDoc = this.iframe.contentDocument;
    if (ifrDoc) {
      ifrDoc.querySelectorAll('.arch-drop-line-top, .arch-drop-line-bottom, .arch-drop-hover').forEach((el) => {
        el.classList.remove('arch-drop-line-top', 'arch-drop-line-bottom', 'arch-drop-hover');
      });
    }
  }

  /**
   * Inserts a context-aware email block at the target unit or canonical column slot container (Fixes R3).
   */
  public ensureCanvasReadyForContent(): Document {
    this.containerElement.querySelector('.arch-canvas-empty')?.remove();
    this.iframe.style.display = '';
    this.overlayLayer.style.display = '';

    if (!this.containerElement.contains(this.iframe)) {
      this.containerElement.innerHTML = '';
      this.containerElement.appendChild(this.iframe);
      this.containerElement.appendChild(this.overlayLayer);
    }

    let ifrDoc = this.iframe.contentDocument;
    if (!ifrDoc || !ifrDoc.body || !ifrDoc.body.innerHTML.trim()) {
      const baseEnvelope = compileToEmailHtml({
        version: '1.0',
        settings: {
          contentWidth: '600px',
          backgroundColor: '#f4f4f7',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
          textColor: '#334155'
        },
        blocks: []
      });
      this.lastRenderedHtml = baseEnvelope;
      this.frameMeta = extractFrameMeta(baseEnvelope);
      const safeHtml = sanitizeEmailHtml(baseEnvelope);
      const tokenized = tokenizeTemplateTags(safeHtml, this.frameMeta.tokens);
      if (ifrDoc) {
        ifrDoc.open();
        ifrDoc.write(tokenized.html);
        ifrDoc.close();
        sanitizeDomTree(ifrDoc);
        this.injectEditorStyles(ifrDoc);
        this.enableDirectEditing(ifrDoc);
        this.bindIframeEvents(ifrDoc);
      }
    }
    return this.iframe.contentDocument!;
  }

  public insertBlock(
    type: BlockType,
    targetElement?: HTMLElement | null,
    position: 'before' | 'after' = 'after'
  ): void {
    const ifrDoc = this.ensureCanvasReadyForContent();
    if (!ifrDoc || !ifrDoc.body) return;

    const refUnit = targetElement || this.activeMoveableUnit;
    let insertedEl: HTMLElement | null = null;

    if (refUnit && refUnit.parentElement && refUnit !== ifrDoc.body) {
      const placeholder =
        refUnit.classList?.contains('arch-empty-col-placeholder') || refUnit.hasAttribute?.('data-arch-placeholder')
          ? refUnit
          : refUnit.closest<HTMLElement>('.arch-empty-col-placeholder, [data-arch-placeholder]');

      if (placeholder && placeholder.parentElement) {
        const slot = placeholder.parentElement;
        const snippet = buildContextAwareBlockHtml(type, slot.tagName.toLowerCase());
        placeholder.insertAdjacentHTML('afterend', snippet);
        insertedEl = placeholder.nextElementSibling as HTMLElement;
        placeholder.remove();
      } else if (isColumnElement(refUnit) || findSingleCellDropSlot(refUnit) === refUnit) {
        const slot = isColumnElement(refUnit) ? getColumnSlotContainer(refUnit) : refUnit;
        slot.querySelectorAll('.arch-empty-col-placeholder, [data-arch-placeholder]').forEach((p) => p.remove());
        const snippet = buildContextAwareBlockHtml(type, slot.tagName.toLowerCase());
        const insertPosition = position === 'before' ? 'afterbegin' : 'beforeend';
        slot.insertAdjacentHTML(insertPosition, snippet);
        insertedEl = position === 'before'
          ? (slot.firstElementChild as HTMLElement)
          : (slot.lastElementChild as HTMLElement);
      } else {
        const parentTag = refUnit.parentElement.tagName.toLowerCase();
        const snippet = buildContextAwareBlockHtml(type, parentTag);
        const insertPosition = position === 'before' ? 'beforebegin' : 'afterend';
        refUnit.insertAdjacentHTML(insertPosition, snippet);
        insertedEl = position === 'before'
          ? (refUnit.previousElementSibling as HTMLElement)
          : (refUnit.nextElementSibling as HTMLElement);
      }
    } else {
      const container = findPrimaryContentContainer(ifrDoc);
      const containerTag = container.tagName.toLowerCase();
      const snippet = buildContextAwareBlockHtml(type, containerTag);
      const insertPosition = position === 'before' ? 'afterbegin' : 'beforeend';
      container.insertAdjacentHTML(insertPosition, snippet);
      insertedEl = position === 'before'
        ? (container.firstElementChild as HTMLElement)
        : (container.lastElementChild as HTMLElement);
    }

    this.onStructureChanged();

    if (insertedEl) {
      const unit = resolveEffectiveMoveUnit(insertedEl) || insertedEl;
      this.selectUnit(unit, unit);
    }
  }

  /**
   * Inserts custom HTML content dynamically into the email template.
   * Automatically normalizes and wraps markup to preserve email table layout stability.
   */
  public insertHTML(
    htmlSnippet: string,
    targetElement?: HTMLElement | null,
    position: 'before' | 'after' = 'after'
  ): void {
    const ifrDoc = this.ensureCanvasReadyForContent();
    if (!ifrDoc || !ifrDoc.body) return;

    const refUnit = targetElement || this.activeMoveableUnit;
    let insertedEl: HTMLElement | null = null;

    if (refUnit && refUnit.parentElement && refUnit !== ifrDoc.body) {
      const placeholder =
        refUnit.classList?.contains('arch-empty-col-placeholder') || refUnit.hasAttribute?.('data-arch-placeholder')
          ? refUnit
          : refUnit.closest<HTMLElement>('.arch-empty-col-placeholder, [data-arch-placeholder]');

      if (placeholder && placeholder.parentElement) {
        const slot = placeholder.parentElement;
        if (/^<(?:table\b[^>]*\bclass\s*=\s*["'][^"']*\brow\b|section\b)/i.test(htmlSnippet.trim())) {
          this.insertRowLayout(htmlSnippet, targetElement, position);
          return;
        }
        const wrapped = wrapContextAwareHtmlSnippet(htmlSnippet, slot.tagName.toLowerCase());
        placeholder.insertAdjacentHTML('afterend', wrapped);
        insertedEl = placeholder.nextElementSibling as HTMLElement;
        placeholder.remove();
      } else if (isColumnElement(refUnit) || findSingleCellDropSlot(refUnit) === refUnit || /^(td|th)$/i.test(refUnit.tagName)) {
        const slot = isColumnElement(refUnit) ? getColumnSlotContainer(refUnit) : refUnit;
        slot.querySelectorAll('.arch-empty-col-placeholder, [data-arch-placeholder]').forEach((p) => p.remove());
        if (/^<(?:table\b[^>]*\bclass\s*=\s*["'][^"']*\brow\b|section\b)/i.test(htmlSnippet.trim())) {
          this.insertRowLayout(htmlSnippet, targetElement, position);
          return;
        }
        const wrapped = wrapContextAwareHtmlSnippet(htmlSnippet, slot.tagName.toLowerCase());
        const insertPosition = position === 'before' ? 'afterbegin' : 'beforeend';
        slot.insertAdjacentHTML(insertPosition, wrapped);
        insertedEl = position === 'before'
          ? (slot.firstElementChild as HTMLElement)
          : (slot.lastElementChild as HTMLElement);
      } else {
        const parentTag = refUnit.parentElement.tagName.toLowerCase();
        if (/^<(?:table\b[^>]*\bclass\s*=\s*["'][^"']*\brow\b|section\b)/i.test(htmlSnippet.trim())) {
          this.insertRowLayout(htmlSnippet, targetElement, position);
          return;
        }
        const wrapped = wrapContextAwareHtmlSnippet(htmlSnippet, parentTag);
        const insertPosition = position === 'before' ? 'beforebegin' : 'afterend';
        refUnit.insertAdjacentHTML(insertPosition, wrapped);
        insertedEl = position === 'before'
          ? (refUnit.previousElementSibling as HTMLElement)
          : (refUnit.nextElementSibling as HTMLElement);
      }
    } else {
      const container = findPrimaryContentContainer(ifrDoc);
      const containerTag = container.tagName.toLowerCase();
      if (/^<(?:table\b[^>]*\bclass\s*=\s*["'][^"']*\brow\b|section\b)/i.test(htmlSnippet.trim())) {
        this.insertRowLayout(htmlSnippet, targetElement, position);
        return;
      }
      const wrapped = wrapContextAwareHtmlSnippet(htmlSnippet, containerTag);
      const insertPosition = position === 'before' ? 'afterbegin' : 'beforeend';
      container.insertAdjacentHTML(insertPosition, wrapped);
      insertedEl = position === 'before'
        ? (container.firstElementChild as HTMLElement)
        : (container.lastElementChild as HTMLElement);
    }

    this.onStructureChanged();

    if (insertedEl) {
      const unit = resolveEffectiveMoveUnit(insertedEl) || insertedEl;
      this.selectUnit(unit, unit);
    }
  }

  /**
   * Inserts a new multi-column Row Section into the email layout.
   */
  public insertRowLayout(
    layout: RowLayoutType | string,
    targetElement?: HTMLElement | null,
    position: 'before' | 'after' = 'after'
  ): void {
    const ifrDoc = this.ensureCanvasReadyForContent();
    if (!ifrDoc || !ifrDoc.body) return;

    const refUnit = targetElement || this.activeMoveableUnit;
    const rawRow =
      refUnit?.closest<HTMLElement>('table.row, section') ||
      (() => {
        if (!refUnit) return null;
        const nonBlock =
          refUnit.closest<HTMLElement>(
            'table.image_block, table.button_block, table.paragraph_block, table.text_block, table.divider_block, table.heading_block, table.social_block, table.spacer_block, table.html_block, table.list_block'
          )?.parentElement || refUnit;
        let tr: HTMLElement | null = nonBlock.closest<HTMLElement>('tr');
        while (tr) {
          const tbl = tr.closest<HTMLElement>('table');
          if (!tbl || isOuterWrapperTable(tbl) || tr.querySelector('table.row, section')) {
            break;
          }
          const rowsInTbl = Array.from((tr.parentElement || tbl).children).filter(
            (c) => c.tagName.toLowerCase() === 'tr'
          );
          if (rowsInTbl.length === 1) {
            const outerTr = tbl.parentElement?.closest<HTMLElement>('tr') || null;
            const outerTbl = outerTr?.closest<HTMLElement>('table') || null;
            if (outerTr && outerTbl && !isOuterWrapperTable(outerTbl)) {
              tr = outerTr;
              continue;
            }
            return tbl;
          }
          return tr;
        }
        const escalated = resolveEffectiveMoveUnit(refUnit);
        return isRowElement(escalated) || escalated.tagName.toLowerCase() === 'tr' ? escalated : null;
      })();
    const effectiveRow =
      rawRow && (isRowElement(rawRow) || /^(tr|table|section)$/i.test(rawRow.tagName))
        ? (() => {
            const esc = resolveEffectiveMoveUnit(rawRow);
            const candidate =
              !isColumnElement(esc) &&
              esc.parentElement?.tagName.toLowerCase() !== 'tr' &&
              (isRowElement(esc) || /^(tr|table|section)$/i.test(esc.tagName))
                ? esc
                : rawRow;
            return !isColumnElement(candidate) && candidate.parentElement?.tagName.toLowerCase() !== 'tr'
              ? candidate
              : null;
          })()
        : null;
    const rowContent =
      refUnit?.closest<HTMLElement>('.row-content') ||
      rawRow?.querySelector<HTMLElement>('.row-content') ||
      ifrDoc.body.querySelector<HTMLElement>('.row-content');
    const rawContentWidth = rowContent?.style.width || rowContent?.getAttribute('width')?.trim() || '';
    const normalizedContentWidth = /^\d+(?:\.\d+)?$/.test(rawContentWidth)
      ? `${rawContentWidth}px`
      : rawContentWidth;
    const contentWidth = /^\d+(?:\.\d+)?(?:px|%)$/i.test(normalizedContentWidth)
      ? normalizedContentWidth
      : undefined;
    const rawContentAlign = rowContent?.getAttribute('align')?.toLowerCase() || '';
    const contentAlign = ['left', 'center', 'right'].includes(rawContentAlign)
      ? rawContentAlign
      : undefined;

    let insertedRow: HTMLElement | null = null;

    if (effectiveRow && effectiveRow.parentElement && effectiveRow !== ifrDoc.body) {
      const parentTag = effectiveRow.parentElement.tagName.toLowerCase();
      const wrapInTr = parentTag === 'tbody' || parentTag === 'table';
      const html = layout.trim().startsWith('<')
        ? wrapContextAwareHtmlSnippet(layout, wrapInTr ? 'tbody' : 'td')
        : buildRowLayoutHtml(layout as RowLayoutType, wrapInTr, contentWidth, contentAlign);
      const insertPosition = position === 'before' ? 'beforebegin' : 'afterend';
      effectiveRow.insertAdjacentHTML(insertPosition, html);
      insertedRow = position === 'before'
        ? (effectiveRow.previousElementSibling as HTMLElement)
        : (effectiveRow.nextElementSibling as HTMLElement);
    } else if (
      refUnit &&
      refUnit !== ifrDoc.body &&
      refUnit.parentElement &&
      ifrDoc.body.contains(refUnit) &&
      !refUnit.closest('table')
    ) {
      // Imported div-based HTML has no table rows to anchor on: insert next to the target itself.
      // Climb out of side-by-side layouts so the section lands above or below the whole block.
      const view = ifrDoc.defaultView!;
      let anchor: HTMLElement = refUnit;
      while (anchor.parentElement && anchor.parentElement !== ifrDoc.body) {
        const own = view.getComputedStyle(anchor);
        const parent = view.getComputedStyle(anchor.parentElement);
        const sideBySide =
          /^(inline|table-)/.test(own.display) ||
          (own.cssFloat || 'none') !== 'none' ||
          /table|grid|inline/.test(parent.display) ||
          (/flex/.test(parent.display) && !/column/.test(parent.flexDirection));
        if (!sideBySide) break;
        anchor = anchor.parentElement;
      }
      const html = layout.trim().startsWith('<')
        ? wrapContextAwareHtmlSnippet(layout, anchor.parentElement!.tagName.toLowerCase())
        : buildRowLayoutHtml(layout as RowLayoutType, false, contentWidth, contentAlign);
      anchor.insertAdjacentHTML(position === 'before' ? 'beforebegin' : 'afterend', html);
      insertedRow = position === 'before'
        ? (anchor.previousElementSibling as HTMLElement)
        : (anchor.nextElementSibling as HTMLElement);
    } else {
      const existingRows = ifrDoc.body.querySelectorAll<HTMLElement>('table.row, section');
      if (existingRows.length > 0) {
        const targetRow = position === 'before'
          ? resolveEffectiveMoveUnit(existingRows[0])
          : resolveEffectiveMoveUnit(existingRows[existingRows.length - 1]);
        const parentTag = targetRow.parentElement?.tagName.toLowerCase() || 'td';
        const wrapInTr = parentTag === 'tbody' || parentTag === 'table';
        const html = layout.trim().startsWith('<')
        ? wrapContextAwareHtmlSnippet(layout, wrapInTr ? 'tbody' : 'td')
        : buildRowLayoutHtml(layout as RowLayoutType, wrapInTr, contentWidth, contentAlign);
        const insertPosition = position === 'before' ? 'beforebegin' : 'afterend';
        targetRow.insertAdjacentHTML(insertPosition, html);
        insertedRow = position === 'before'
          ? (targetRow.previousElementSibling as HTMLElement)
          : (targetRow.nextElementSibling as HTMLElement);
      } else {
        const container = findPrimaryContentContainer(ifrDoc);
        const rowContainer = isColumnElement(container)
          ? (container.closest('table.row')?.parentElement as HTMLElement) || ifrDoc.body
          : container;
        const containerTag = rowContainer.tagName.toLowerCase();
        const wrapInTr = containerTag === 'tbody' || containerTag === 'table';
        const html = layout.trim().startsWith('<')
        ? wrapContextAwareHtmlSnippet(layout, wrapInTr ? 'tbody' : 'td')
        : buildRowLayoutHtml(layout as RowLayoutType, wrapInTr, contentWidth, contentAlign);
        const insertPosition = position === 'before' ? 'afterbegin' : 'beforeend';
        rowContainer.insertAdjacentHTML(insertPosition, html);
        insertedRow = position === 'before'
          ? (rowContainer.firstElementChild as HTMLElement)
          : (rowContainer.lastElementChild as HTMLElement);
      }
    }

    this.onStructureChanged();

    if (insertedRow) {
      const unit = resolveEffectiveMoveUnit(insertedRow) || insertedRow;
      this.selectUnit(unit, unit);
    }
  }

  /**
   * Adjusts the iframe to fill 100% of the canvas area touching the sidebars.
   */
  public adjustHeight(): void {
    if (this.viewportMode === 'desktop') {
      this.iframe.style.setProperty('width', '100%', 'important');
      this.iframe.style.setProperty('height', '100%', 'important');
    }
  }

  /**
   * Serializes the live iframe DOM and strips all editor-specific helper attributes,
   * restoring the original DOCTYPE, `<html xmlns:v>` attributes, and template tags.
   */
  public getCleanHTML(): string {
    if (!this.lastRenderedHtml) {
      return '';
    }
    const ifrDoc = this.iframe.contentDocument;
    if (!ifrDoc || !ifrDoc.documentElement || !ifrDoc.body || !ifrDoc.body.innerHTML.trim()) {
      return '';
    }
    return serializeCleanDocument(ifrDoc, this.frameMeta);
  }

  /**
   * Synchronizes the serialized clean HTML from the live iframe DOM
   * into `this.lastRenderedHtml` and returns it.
   */
  public syncCleanHtml(): string {
    const cleanHtml = this.getCleanHTML();
    if (cleanHtml) {
      this.lastRenderedHtml = cleanHtml;
    }
    return cleanHtml;
  }

  public destroy(): void {
    this.codeEditor?.destroy();
    this.codeEditor = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.contentResizeObserver?.disconnect();
    this.contentResizeObserver = null;
    this.iframeMutationObserver?.disconnect();
    this.iframeMutationObserver = null;
    this.removeFloatingToolbar();
    this.removeDragGhost();
    this.clearDropIndicators();
    this.element.remove();
  }
}
