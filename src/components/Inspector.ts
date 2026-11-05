/**
 * Arch Email Editor - Contextual Smart Inspector Component
 *
 * Uses Smart Component Adapters (`ButtonAdapter`, `ImageAdapter`, `TextAdapter`,
 * `DividerAdapter`, `SpacerAdapter`, `SocialAdapter`, `ColumnLayoutAdapter`) to
 * customize any email element without breaking compound HTML or MSO VML.
 */

import { EmailDocument, BlockNode, SelectedElementInfo, ViewportMode } from '../types';
import {
  ButtonAdapter,
  DividerAdapter,
  SocialAdapter,
  SpacerAdapter,
  TextAdapter
} from '../engine/adapters';
import { setUnitVisibility } from '../engine/cssScope';
import {
  toHexColor,
  renderStepper,
  bindStepper,
  renderColorPicker,
  bindColorPicker,
  renderAlignment,
  bindAlignment
} from './inspector/InspectorControls';
import { AssetsSidepanel, AssetItem } from './inspector/AssetsSidepanel';
import { ImageInspector } from './inspector/ImageInspector';
import { DocumentInspector } from './inspector/DocumentInspector';
import { RowInspector } from './inspector/RowInspector';
import { ColumnInspector } from './inspector/ColumnInspector';
import { ComponentSidepanel } from './inspector/ComponentSidepanel';

export interface InspectorEvents {
  onChange: (isDocumentSetting?: boolean) => void;
  onRemoveBlock?: (id: string) => void;
  onMoveElement?: (direction: 'up' | 'down') => void;
  onDuplicateElement?: () => void;
  onRemoveElement?: () => void;
  onSelectParent?: () => void;
  onSelectElementNode?: (el: HTMLElement) => void;
  onDeselect?: () => void;
  onUploadImage?: (file: File, callback: (url: string) => void) => void;
  onBrowseMedia?: (callback: (url: string) => void) => void;
  onCropImage?: (element: HTMLElement) => void;
  onRemoveImage?: (element: HTMLElement) => void;
  getIframe?: () => HTMLIFrameElement | null;
  assets?: (AssetItem | string)[];
}

// toHexColor imported from ./inspector/InspectorControls


export type { AssetItem } from './inspector/AssetsSidepanel';

export class Inspector {
  private imageInspector: ImageInspector;
  private documentInspector: DocumentInspector;
  private rowInspector: RowInspector;
  private columnInspector: ColumnInspector;
  private assetsPanel: AssetsSidepanel;
  private componentPanel: ComponentSidepanel;
  private currentElementInfo: SelectedElementInfo | null = null;
  private element: HTMLElement;
  private events: InspectorEvents;
  private viewportMode: ViewportMode = 'desktop';
  /** UI-only state: per-side padding inputs stay expanded across inspector re-renders. */
  private padMoreExpanded = false;
  private padMoreUnit: HTMLElement | null = null;

  constructor(events: InspectorEvents) {
    this.events = events;
    this.element = document.createElement('div');
    this.element.className = 'arch-editor__inspector';
    this.assetsPanel = new AssetsSidepanel({
      container: this.element,
      initialAssets: events.assets,
      onUploadImage: events.onUploadImage
    });
    this.imageInspector = new ImageInspector(this.element, this.assetsPanel, this.events);
    this.documentInspector = new DocumentInspector(this.element, {
      onChange: (isDoc) => this.events.onChange(isDoc),
      getIframe: () => this.events.getIframe?.() || null
    });
    this.componentPanel = new ComponentSidepanel({ container: this.element });
    this.rowInspector = new RowInspector({
      onChange: () => this.events.onChange(),
      openAssetsPanel: (onSelect) => this.openAssetsPanel(onSelect),
      onSelectElementNode: (node) => this.events.onSelectElementNode?.(node),
      onPaddingChange: (val) => {
        const padAll = this.element.querySelector<HTMLInputElement>('#stp-pad-all');
        if (padAll) padAll.value = String(val);
      }
    });
    this.columnInspector = new ColumnInspector({
      onChange: () => this.events.onChange(),
      onSelectParent: () => this.events.onSelectParent?.(),
      onSelectElementNode: (node) => this.events.onSelectElementNode?.(node),
      onPaddingChange: (val) => {
        const padAll = this.element.querySelector<HTMLInputElement>('#stp-pad-all');
        if (padAll) padAll.value = String(val);
      }
    });
  }

  public getElement(): HTMLElement {
    return this.element;
  }

  public setViewportMode(mode: ViewportMode): void {
    this.viewportMode = mode;
  }

  /**
   * Updates the inspector panel based on current selection:
   * Prioritizes live DOM element selection > block AST selection > document settings.
   */
  public update(
    doc: EmailDocument,
    selectedBlockId: string | null,
    selectedElement?: SelectedElementInfo | null
  ): void {
    if (selectedElement) {
      this.renderElementSettings(selectedElement);
      return;
    }

    const block = selectedBlockId
      ? doc.blocks.find((b) => b.id === selectedBlockId) || null
      : null;

    if (block) {
      this.renderBlockSettings(block);
    } else {
      this.renderDocumentSettings(doc);
    }
  }

  private hasInlinePadding(el?: HTMLElement | null): boolean {
    if (!el || !el.style) return false;
    return Boolean(
      (el.style.padding && el.style.padding.trim() !== '') ||
      (el.style.paddingTop && el.style.paddingTop.trim() !== '') ||
      (el.style.paddingRight && el.style.paddingRight.trim() !== '') ||
      (el.style.paddingBottom && el.style.paddingBottom.trim() !== '') ||
      (el.style.paddingLeft && el.style.paddingLeft.trim() !== '')
    );
  }

  /**
   * Smartly resolves the actual DOM container holding padding for an email element.
   * Handles multi-element hierarchy, conflicting padding, and edge cases:
   * 1. Rows: always targets .row-content table/cell (tables ignore CSS padding in email).
   * 2. Columns: targets inner .border or .column-content if it has padding, otherwise td.column.
   * 3. Images: img cannot hold padding in email; targets enclosing td.pad, .alignment, or td.
   * 4. Table / TR / TBODY: cannot hold CSS padding in email; targets cell or wrapper.
   * 5. Leaf elements with direct inline padding: if the clicked element (p, h1-h6, div, td, a) has explicit
   *    inline padding, targets that element directly.
   * 6. Nested hierarchy: climbs from clicked element to unit to find the nearest ancestor with explicit padding.
   * 7. Standard email blocks: defaults to canonical <td class="pad"> or inner <td>.
   */
  private resolvePaddingTarget(unit: HTMLElement, element?: HTMLElement, isRow = false, isCol = false): HTMLElement {
    if (isRow) {
      return unit.querySelector<HTMLElement>('.row-content') || unit;
    }
    if (isCol) {
      const innerBorder = unit.querySelector<HTMLElement>('.border, .column-content');
      if (innerBorder && this.hasInlinePadding(innerBorder)) {
        return innerBorder;
      }
      if (this.hasInlinePadding(unit)) {
        return unit;
      }
      return innerBorder || unit;
    }

    if (element) {
      const tag = element.tagName.toLowerCase();

      // Case: direct td.pad
      if (element.classList.contains('pad') && tag === 'td') {
        return element;
      }

      // Case: elements that cannot hold padding in email (img, table, tr, tbody, colgroup)
      if (tag === 'img') {
        const padCell = element.closest<HTMLElement>('td.pad') ||
          unit.querySelector<HTMLElement>(':scope > tbody > tr > td.pad, :scope > tr > td.pad, td.pad') ||
          element.closest<HTMLElement>('.alignment') ||
          unit.querySelector<HTMLElement>('td') ||
          unit;
        return padCell;
      }

      if (tag === 'table' || tag === 'tr' || tag === 'tbody') {
        const cell = unit.querySelector<HTMLElement>(':scope > tbody > tr > td.pad, :scope > tr > td.pad, td.pad, td');
        return cell || unit;
      }

      // Case: clicked element itself has explicit inline padding (e.g. <p style="padding: 10px;">, <div style="padding: 15px;">)
      if (this.hasInlinePadding(element)) {
        return element;
      }

      // Case: check if an intermediate ancestor between element and unit has explicit padding
      let curr = element.parentElement;
      while (curr && curr !== unit && curr !== unit.parentElement) {
        const cTag = curr.tagName.toLowerCase();
        if (cTag !== 'table' && cTag !== 'tr' && cTag !== 'tbody') {
          if (curr.classList.contains('pad') && cTag === 'td') {
            return curr;
          }
          if (this.hasInlinePadding(curr)) {
            return curr;
          }
        }
        curr = curr.parentElement;
      }

      // Check if element has an enclosing td.pad
      const enclosingPad = element.closest<HTMLElement>('td.pad');
      if (enclosingPad) {
        return enclosingPad;
      }
    }

    // Fallback on unit: check for td.pad or inner td
    if (unit) {
      const blockPadCell = unit.querySelector<HTMLElement>(':scope > tbody > tr > td.pad, :scope > tr > td.pad, td.pad');
      if (blockPadCell) return blockPadCell;
      if (unit.tagName.toLowerCase() === 'table') {
        const firstTd = unit.querySelector<HTMLElement>(':scope > tbody > tr > td, :scope > tr > td, td');
        if (firstTd) return firstTd;
      }
    }

    return element || unit;
  }

  /**
   * Parses individual padding values (top, right, bottom, left) from inline styles or shorthand.
   */
  private getPaddingBox(el: HTMLElement, isRow = false): { top: number; right: number; bottom: number; left: number; all: number } {
    const parseVal = (str?: string | null): number | null => {
      if (!str || str.trim() === '') return null;
      const num = parseInt(str, 10);
      return isNaN(num) ? null : num;
    };

    let top = parseVal(el.style.paddingTop);
    let right = parseVal(el.style.paddingRight);
    let bottom = parseVal(el.style.paddingBottom);
    let left = parseVal(el.style.paddingLeft);

    if (top === null || right === null || bottom === null || left === null) {
      const raw = (el.style.padding || '').trim();
      if (raw) {
        const parts = raw.split(/\s+/).map((p) => parseInt(p, 10)).filter((n) => !isNaN(n));
        if (parts.length === 1) {
          if (top === null) top = parts[0];
          if (right === null) right = parts[0];
          if (bottom === null) bottom = parts[0];
          if (left === null) left = parts[0];
        } else if (parts.length === 2) {
          if (top === null) top = parts[0];
          if (right === null) right = parts[1];
          if (bottom === null) bottom = parts[0];
          if (left === null) left = parts[1];
        } else if (parts.length === 3) {
          if (top === null) top = parts[0];
          if (right === null) right = parts[1];
          if (bottom === null) bottom = parts[2];
          if (left === null) left = parts[1];
        } else if (parts.length >= 4) {
          if (top === null) top = parts[0];
          if (right === null) right = parts[1];
          if (bottom === null) bottom = parts[2];
          if (left === null) left = parts[3];
        }
      }
    }

    const hasAnyExplicit = top !== null || right !== null || bottom !== null || left !== null;
    const defaultVal = hasAnyExplicit ? 0 : (isRow ? 0 : 20);
    const finalTop = top !== null ? top : defaultVal;
    const finalRight = right !== null ? right : defaultVal;
    const finalBottom = bottom !== null ? bottom : defaultVal;
    const finalLeft = left !== null ? left : defaultVal;
    const all = (finalTop === finalRight && finalRight === finalBottom && finalBottom === finalLeft)
      ? finalTop
      : finalTop;

    return { top: finalTop, right: finalRight, bottom: finalBottom, left: finalLeft, all };
  }

  /**
   * Applies padding values cleanly while handling multiple elements and clearing conflicting double-padding.
   */
  private applyPadding(
    side: 'all' | 'top' | 'right' | 'bottom' | 'left',
    val: number,
    padTarget: HTMLElement,
    targetUnit: HTMLElement,
    clickedEl?: HTMLElement,
    isRow = false
  ): void {
    const cleanVal = Math.max(0, val);
    const px = `${cleanVal}px`;

    if (side === 'all') {
      padTarget.style.padding = px;

      // Update multi-side inputs in DOM
      const topInp = this.element.querySelector<HTMLInputElement>('#stp-pad-top');
      const rightInp = this.element.querySelector<HTMLInputElement>('#stp-pad-right');
      const bottomInp = this.element.querySelector<HTMLInputElement>('#stp-pad-bottom');
      const leftInp = this.element.querySelector<HTMLInputElement>('#stp-pad-left');
      if (topInp) topInp.value = String(cleanVal);
      if (rightInp) rightInp.value = String(cleanVal);
      if (bottomInp) bottomInp.value = String(cleanVal);
      if (leftInp) leftInp.value = String(cleanVal);

      // Sync row & col specific steppers if present in DOM
      const rowPadInp = this.element.querySelector<HTMLInputElement>('#stp-row-pad');
      if (rowPadInp) rowPadInp.value = String(cleanVal);
      const colPadInp = this.element.querySelector<HTMLInputElement>('#stp-col-pad');
      if (colPadInp) colPadInp.value = String(cleanVal);
    } else {
      if (side === 'top') padTarget.style.paddingTop = px;
      if (side === 'right') padTarget.style.paddingRight = px;
      if (side === 'bottom') padTarget.style.paddingBottom = px;
      if (side === 'left') padTarget.style.paddingLeft = px;

      // Update single input in DOM to reflect effective value
      const box = this.getPaddingBox(padTarget, isRow);
      const allInp = this.element.querySelector<HTMLInputElement>('#stp-pad-all');
      if (allInp) allInp.value = String(box.all);
    }

    // Clean redundant/ignored padding on table wrappers (Outlook/Gmail ignore table padding)
    if (targetUnit !== padTarget && (targetUnit.tagName.toLowerCase() === 'table' || targetUnit.tagName.toLowerCase() === 'tr')) {
      targetUnit.style.padding = '';
      targetUnit.style.paddingTop = '';
      targetUnit.style.paddingRight = '';
      targetUnit.style.paddingBottom = '';
      targetUnit.style.paddingLeft = '';
    }

    // Clear conflicting double-padding across the element hierarchy:
    // If padTarget is a wrapper (td.pad, div.border, etc.) and clickedEl is an inner child (p, h1, div):
    if (clickedEl && clickedEl !== padTarget && padTarget.contains(clickedEl)) {
      const cTag = clickedEl.tagName.toLowerCase();
      if (cTag !== 'a' && this.hasInlinePadding(clickedEl)) {
        clickedEl.style.padding = '';
        clickedEl.style.paddingTop = '';
        clickedEl.style.paddingRight = '';
        clickedEl.style.paddingBottom = '';
        clickedEl.style.paddingLeft = '';
      }
      padTarget.querySelectorAll<HTMLElement>('div, p, h1, h2, h3, h4, h5, h6').forEach((descendant) => {
        if (descendant !== padTarget && descendant.tagName.toLowerCase() !== 'a' && this.hasInlinePadding(descendant)) {
          descendant.style.padding = '';
          descendant.style.paddingTop = '';
          descendant.style.paddingRight = '';
          descendant.style.paddingBottom = '';
          descendant.style.paddingLeft = '';
        }
      });
    }

    // If padTarget is the inner child and its enclosing wrapper (td.pad, div.border) also had padding:
    if (clickedEl && clickedEl === padTarget) {
      const enclosingPad = clickedEl.parentElement?.closest<HTMLElement>('td.pad, .border, .row-content');
      if (enclosingPad && enclosingPad !== clickedEl && this.hasInlinePadding(enclosingPad)) {
        enclosingPad.style.padding = '';
        enclosingPad.style.paddingTop = '';
        enclosingPad.style.paddingRight = '';
        enclosingPad.style.paddingBottom = '';
        enclosingPad.style.paddingLeft = '';
      }
    }

    this.events.onChange();
  }

  /**
   * Renders controls for a live clicked DOM element inside the email template.
   */
  private renderElementSettings(info: SelectedElementInfo): void {
    this.currentElementInfo = info;
    const activeNode = info.unit || info.element;
    const isDirectAnchor = activeNode.tagName.toLowerCase() === 'a';
    const titleMap: Record<string, string> = {
      text: 'PARAGRAPH',
      heading: 'TITLE',
      image: 'IMAGE',
      button: 'BUTTON',
      divider: 'DIVIDER',
      spacer: 'SPACER',
      social: 'SOCIAL',
      table: 'TABLE',
      list: 'LIST',
      video: 'VIDEO',
      icons: 'ICONS',
      menu: 'MENU',
      html: 'HTML',
      row: 'ROW',
      section: 'ROW',
      column: 'COLUMN'
    };
    const typeTitle = isDirectAnchor ? 'BUTTON' : (titleMap[info.type] || info.type.toUpperCase());
    const optionsTitle = (info.type === 'row' || info.type === 'section') ? 'ROW OPTIONS' : info.type === 'column' ? 'COLUMN OPTIONS' : 'BLOCK OPTIONS';

    const targetUnit = info.unit || info.element;
    const isRow = info.type === 'row' || info.type === 'section';
    const isCol = info.type === 'column';
    const padTarget = this.resolvePaddingTarget(targetUnit, info.element, isRow, isCol);

    const padBox = this.getPaddingBox(padTarget, isRow);
    const computedPad = padBox.all;
    const padTop = padBox.top;
    const padRight = padBox.right;
    const padBottom = padBox.bottom;
    const padLeft = padBox.left;
    const padMoreExpanded = this.padMoreExpanded && this.padMoreUnit === targetUnit;

    this.element.innerHTML = `
      <div class="arch-prop-header">
        <div class="arch-prop-title">${typeTitle} PROPERTIES</div>
        <div class="arch-prop-actions">
          <button type="button" class="arch-icon-btn" id="btn-prop-component" title="Component">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15.536 11.293a1 1 0 0 0 0 1.414l2.376 2.377a1 1 0 0 0 1.414 0l2.377-2.377a1 1 0 0 0 0-1.414l-2.377-2.377a1 1 0 0 0-1.414 0z"/><path d="M2.297 11.293a1 1 0 0 0 0 1.414l2.377 2.377a1 1 0 0 0 1.414 0l2.377-2.377a1 1 0 0 0 0-1.414L6.088 8.916a1 1 0 0 0-1.414 0z"/><path d="M8.916 17.912a1 1 0 0 0 0 1.415l2.377 2.376a1 1 0 0 0 1.414 0l2.377-2.376a1 1 0 0 0 0-1.415l-2.377-2.376a1 1 0 0 0-1.414 0z"/><path d="M8.916 4.674a1 1 0 0 0 0 1.414l2.377 2.376a1 1 0 0 0 1.414 0l2.377-2.376a1 1 0 0 0 0-1.414l-2.377-2.377a1 1 0 0 0-1.414 0z"/></svg>
          </button>
          <button type="button" class="arch-icon-btn" id="btn-prop-delete" title="Delete Element">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
          </button>
          <button type="button" class="arch-icon-btn" id="btn-prop-duplicate" title="Duplicate Unit">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          </button>
          <button type="button" class="arch-icon-btn" id="btn-prop-close" title="Close Properties">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
      </div>

      <div id="inspector-element-fields"></div>

      <div class="arch-accordion-header" id="hdr-block-options">
        <span>${optionsTitle}</span>
        <span class="arch-accordion-arrow">▲</span>
      </div>
      <div class="arch-accordion-body" id="body-block-options" style="padding: 0; gap: 0;">
        <div class="arch-rge-row">
          <span class="arch-rge-label">Padding</span>
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="font-size: 11px; color: #6b7280;">More options</span>
            <label class="arch-toggle-switch">
              <input type="checkbox" id="chk-pad-more" ${padMoreExpanded ? 'checked' : ''} />
              <span class="arch-toggle-slider"></span>
            </label>
          </div>
        </div>

        <div class="arch-rge-row" id="row-pad-single" style="${padMoreExpanded ? 'display: none;' : ''}">
          <span class="arch-rge-label">All sides</span>
          <div style="display: flex; align-items: center; gap: 12px;">
            ${this.renderStepper('stp-pad-all', computedPad, 0, 100, 5)}
            <div class="arch-padding-preview">
              <div class="arch-padding-preview__inner">
                <div class="arch-padding-preview__line"></div>
                <div class="arch-padding-preview__line arch-padding-preview__line--short"></div>
              </div>
            </div>
          </div>
        </div>

        <div id="row-pad-multi" style="display: ${padMoreExpanded ? 'block' : 'none'};">
          <div class="arch-rge-row">
            <span class="arch-rge-label">Top</span>
            ${this.renderStepper('stp-pad-top', padTop, 0, 100, 5)}
          </div>
          <div class="arch-rge-row">
            <span class="arch-rge-label">Right</span>
            ${this.renderStepper('stp-pad-right', padRight, 0, 100, 5)}
          </div>
          <div class="arch-rge-row">
            <span class="arch-rge-label">Bottom</span>
            ${this.renderStepper('stp-pad-bottom', padBottom, 0, 100, 5)}
          </div>
          <div class="arch-rge-row">
            <span class="arch-rge-label">Left</span>
            ${this.renderStepper('stp-pad-left', padLeft, 0, 100, 5)}
          </div>
        </div>

        <div class="arch-rge-row">
          <span class="arch-rge-label">Hide on desktop</span>
          <label class="arch-toggle-switch">
            <input type="checkbox" id="chk-vis-desktop" ${targetUnit.classList.contains('arch-hide-desktop') ? 'checked' : ''} />
            <span class="arch-toggle-slider"></span>
          </label>
        </div>

        <div class="arch-rge-row">
          <span class="arch-rge-label">Hide on mobile</span>
          <label class="arch-toggle-switch">
            <input type="checkbox" id="chk-vis-mobile" ${targetUnit.classList.contains('mobile_hide') ? 'checked' : ''} />
            <span class="arch-toggle-slider"></span>
          </label>
        </div>
      </div>
    `;

    // Bind Header Action clicks
    this.element.querySelector('#btn-prop-component')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openComponentPanel();
    });
    this.element.querySelector('#btn-prop-close')?.addEventListener('click', () => {
      this.events.onDeselect?.();
      const blocksTab = document.querySelector<HTMLButtonElement>('[data-tab="blocks"]');
      blocksTab?.click();
    });

    const handleDelete = () => {
      if (this.events.onRemoveElement) {
        this.events.onRemoveElement();
      } else {
        targetUnit.remove();
        this.events.onChange();
      }
      const blocksTab = document.querySelector<HTMLButtonElement>('[data-tab="blocks"]');
      blocksTab?.click();
    };

    this.element.querySelector('#btn-prop-delete')?.addEventListener('click', handleDelete);

    const handleDuplicate = () => {
      this.events.onDuplicateElement?.();
    };
    this.element.querySelector('#btn-prop-duplicate')?.addEventListener('click', handleDuplicate);

    // Padding Stepper bindings
    const padMoreChk = this.element.querySelector<HTMLInputElement>('#chk-pad-more');
    const rowPadSingle = this.element.querySelector<HTMLElement>('#row-pad-single');
    const rowPadMulti = this.element.querySelector<HTMLElement>('#row-pad-multi');
    padMoreChk?.addEventListener('change', () => {
      const isMulti = padMoreChk.checked;
      this.padMoreExpanded = isMulti;
      this.padMoreUnit = targetUnit;
      if (rowPadSingle) rowPadSingle.style.display = isMulti ? 'none' : 'flex';
      if (rowPadMulti) rowPadMulti.style.display = isMulti ? 'block' : 'none';
    });

    this.bindStepper(this.element, 'stp-pad-all', (val) => {
      this.applyPadding('all', val, padTarget, targetUnit, info.element, isRow);
    });
    this.bindStepper(this.element, 'stp-pad-top', (val) => {
      this.applyPadding('top', val, padTarget, targetUnit, info.element, isRow);
    });
    this.bindStepper(this.element, 'stp-pad-right', (val) => {
      this.applyPadding('right', val, padTarget, targetUnit, info.element, isRow);
    });
    this.bindStepper(this.element, 'stp-pad-bottom', (val) => {
      this.applyPadding('bottom', val, padTarget, targetUnit, info.element, isRow);
    });
    this.bindStepper(this.element, 'stp-pad-left', (val) => {
      this.applyPadding('left', val, padTarget, targetUnit, info.element, isRow);
    });

    // Accordion toggle
    const accHdr = this.element.querySelector<HTMLElement>('#hdr-block-options');
    const accBody = this.element.querySelector<HTMLElement>('#body-block-options');
    accHdr?.addEventListener('click', () => {
      if (!accBody) return;
      const isHidden = accBody.style.display === 'none';
      accBody.style.display = isHidden ? 'block' : 'none';
      const arrow = accHdr.querySelector('.arch-accordion-arrow');
      if (arrow) arrow.textContent = isHidden ? '▲' : '▼';
    });

    this.element.querySelector<HTMLInputElement>('#chk-vis-desktop')?.addEventListener('change', (e) => {
      setUnitVisibility(targetUnit, 'desktop', (e.target as HTMLInputElement).checked);
      this.events.onChange();
    });
    this.element.querySelector<HTMLInputElement>('#chk-vis-mobile')?.addEventListener('change', (e) => {
      setUnitVisibility(targetUnit, 'mobile', (e.target as HTMLInputElement).checked);
      this.events.onChange();
    });

    const fieldsContainer = this.element.querySelector<HTMLElement>('#inspector-element-fields');
    if (!fieldsContainer) return;

    switch (info.type) {
      case 'heading':
        this.renderHeadingElementControls(fieldsContainer, info);
        break;
      case 'text':
        this.renderTextElementControls(fieldsContainer, info);
        break;
      case 'button':
        this.renderButtonElementControls(fieldsContainer, info);
        break;
      case 'image':
        this.renderImageElementControls(fieldsContainer, info);
        break;
      case 'divider':
        this.renderDividerElementControls(fieldsContainer, info);
        break;
      case 'spacer':
        this.renderSpacerElementControls(fieldsContainer, info);
        break;
      case 'social':
        this.renderSocialElementControls(fieldsContainer, info);
        break;
      case 'list':
        this.renderListElementControls(fieldsContainer, info);
        break;
      case 'table':
        this.renderTableElementControls(fieldsContainer, info);
        break;
      case 'video':
        this.renderVideoElementControls(fieldsContainer, info);
        break;
      case 'icons':
        this.renderIconsElementControls(fieldsContainer, info);
        break;
      case 'menu':
        this.renderMenuElementControls(fieldsContainer, info);
        break;
      case 'html':
        this.renderHtmlElementControls(fieldsContainer, info);
        break;
      case 'sticker':
        this.renderStickerGifElementControls(fieldsContainer, info, false);
        break;
      case 'gif':
        this.renderStickerGifElementControls(fieldsContainer, info, true);
        break;
      case 'column':
        this.columnInspector.renderColumnControls(fieldsContainer, info);
        break;
      case 'row':
      case 'section':
      default:
        this.renderSectionElementControls(fieldsContainer, info);
        break;
    }
  }

  /* -------------------------------------------------------------------------- */
  /* Shared RGE Visual Component Helpers                                       */
  /* -------------------------------------------------------------------------- */

  private renderStepper(id: string, value: number, min = 0, max = 500, step = 1): string {
    return renderStepper(id, value, min, max, step);
  }

  private bindStepper(container: HTMLElement, id: string, onChange: (val: number) => void): void {
    bindStepper(container, id, onChange);
  }

  private renderColorPicker(swatchId: string, hexId: string, value: string): string {
    return renderColorPicker(swatchId, hexId, value);
  }

  private bindColorPicker(container: HTMLElement, swatchId: string, hexId: string, onChange: (color: string, isCommit?: boolean) => void): void {
    bindColorPicker(container, swatchId, hexId, onChange);
  }

  private renderAlignment(groupClass: string, current: string, hasJustify = false): string {
    return renderAlignment(groupClass, current, hasJustify);
  }

  private bindAlignment(container: HTMLElement, groupClass: string, onChange: (val: string) => void): void {
    bindAlignment(container, groupClass, onChange);
  }

  /* -------------------------------------------------------------------------- */
  /* Block Control Renderers                                                    */
  /* -------------------------------------------------------------------------- */

  private renderHeadingElementControls(container: HTMLElement, info: SelectedElementInfo): void {
    const activeNode = info.element;
    const unitNode = info.unit || activeNode;
    const headingEl = (activeNode.tagName.match(/^H[1-6]$/i) ? activeNode : unitNode.querySelector('h1, h2, h3, h4, h5, h6') || activeNode) as HTMLElement;
    const tag = (headingEl.tagName || 'H1').toUpperCase();
    const currentTag = /^H[1-4]$/.test(tag) ? tag : 'H1';
    const currentFont = headingEl.style.fontFamily || 'Global font';
    const rawHeadWeight =
      headingEl.style.fontWeight ||
      headingEl.querySelector<HTMLElement>('span, b, strong')?.style.fontWeight ||
      (headingEl.ownerDocument?.defaultView?.getComputedStyle(headingEl).fontWeight) ||
      'bold';
    const currentWeight = (() => {
      const w = String(rawHeadWeight).trim().toLowerCase();
      if (w === '300' || w === '100' || w === '200' || w === 'lighter') return '300';
      if (w === '600') return '600';
      if (w === 'normal' || w === '400' || w === '500') return 'normal';
      return 'bold';
    })();
    const currentSize = parseInt(headingEl.style.fontSize || '32', 10) || 32;
    const currentColor = toHexColor(headingEl.style.color || info.color, '#111827');
    const currentAlign = headingEl.style.textAlign || info.textAlign || 'left';
    const currentLineHeight = headingEl.style.lineHeight || '1.2';
    const currentSpacing = parseInt(headingEl.style.letterSpacing || '0', 10) || 0;
    const currentDirection = headingEl.style.direction || 'ltr';

    container.innerHTML = `
      <div class="arch-rge-row">
        <label class="arch-rge-label">Title</label>
        <select class="arch-rge-select" id="sel-head-tag">
          <option value="H1" ${currentTag === 'H1' ? 'selected' : ''}>H1</option>
          <option value="H2" ${currentTag === 'H2' ? 'selected' : ''}>H2</option>
          <option value="H3" ${currentTag === 'H3' ? 'selected' : ''}>H3</option>
          <option value="H4" ${currentTag === 'H4' ? 'selected' : ''}>H4</option>
        </select>
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Font family</label>
        <select class="arch-rge-select" id="sel-head-font">
          <option value="Global font" ${currentFont === 'Global font' ? 'selected' : ''}>Global font</option>
          <option value="Arial, Helvetica, sans-serif">Arial</option>
          <option value="Georgia, serif">Georgia</option>
          <option value="'Helvetica Neue', Helvetica, sans-serif">Helvetica</option>
          <option value="Tahoma, sans-serif">Tahoma</option>
          <option value="'Times New Roman', serif">Times New Roman</option>
          <option value="'Trebuchet MS', sans-serif">Trebuchet MS</option>
          <option value="Verdana, sans-serif">Verdana</option>
        </select>
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Font weight</label>
        <select class="arch-rge-select" id="sel-head-weight">
          <option value="bold" ${currentWeight === 'bold' ? 'selected' : ''}>Bold</option>
          <option value="600" ${currentWeight === '600' ? 'selected' : ''}>Semi Bold</option>
          <option value="normal" ${currentWeight === 'normal' ? 'selected' : ''}>Regular</option>
          <option value="300" ${currentWeight === '300' ? 'selected' : ''}>Light</option>
        </select>
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Font size</label>
        ${this.renderStepper('stp-head-size', currentSize, 12, 96, 2)}
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Color</label>
        ${this.renderColorPicker('swatch-head-color', 'txt-head-color', currentColor)}
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Link color</label>
        ${this.renderColorPicker('swatch-head-link-color', 'txt-head-link-color', '#7747ff')}
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Align</label>
        ${this.renderAlignment('grp-head-align', currentAlign, true)}
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Line height</label>
        <select class="arch-rge-select" id="sel-head-lh">
          <option value="1.1" ${currentLineHeight === '1.1' ? 'selected' : ''}>≡ 1.1</option>
          <option value="1.2" ${currentLineHeight === '1.2' ? 'selected' : ''}>≡ 1.2</option>
          <option value="1.3" ${currentLineHeight === '1.3' ? 'selected' : ''}>≡ 1.3</option>
          <option value="1.4" ${currentLineHeight === '1.4' ? 'selected' : ''}>≡ 1.4</option>
          <option value="1.5" ${currentLineHeight === '1.5' ? 'selected' : ''}>≡ 1.5</option>
        </select>
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Letter spacing</label>
        ${this.renderStepper('stp-head-spacing', currentSpacing, -5, 20, 1)}
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Text direction</label>
        <div class="arch-segmented-group grp-head-dir">
          <button type="button" class="arch-segmented-icon-btn ${currentDirection === 'ltr' ? 'is-active' : ''}" data-dir="ltr" title="Left to Right">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>
          </button>
          <button type="button" class="arch-segmented-icon-btn ${currentDirection === 'rtl' ? 'is-active' : ''}" data-dir="rtl" title="Right to Left">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 12H4m7-7-7 7 7 7"/></svg>
          </button>
        </div>
      </div>
    `;

    const tagSel = container.querySelector<HTMLSelectElement>('#sel-head-tag')!;
    tagSel.addEventListener('change', () => {
      const newTag = tagSel.value.toLowerCase();
      const newHeading = document.createElement(newTag);
      newHeading.innerHTML = headingEl.innerHTML;
      newHeading.style.cssText = headingEl.style.cssText;
      headingEl.replaceWith(newHeading);
      this.events.onChange();
    });

    const fontSel = container.querySelector<HTMLSelectElement>('#sel-head-font')!;
    fontSel.addEventListener('change', () => {
      const val = fontSel.value;
      headingEl.style.fontFamily = val === 'Global font' ? '' : val;
      this.events.onChange();
    });

    const weightSel = container.querySelector<HTMLSelectElement>('#sel-head-weight')!;
    weightSel.addEventListener('change', () => {
      const val = weightSel.value;
      headingEl.style.fontWeight = val;
      headingEl.querySelectorAll<HTMLElement>('span, b, strong, font').forEach((child) => {
        child.style.fontWeight = val;
      });
      this.events.onChange();
    });

    this.bindStepper(container, 'stp-head-size', (val) => {
      headingEl.style.fontSize = `${val}px`;
      this.events.onChange();
    });

    this.bindColorPicker(container, 'swatch-head-color', 'txt-head-color', (val, isCommit) => {
      headingEl.style.color = val;
      if (isCommit !== false) this.events.onChange();
    });

    this.bindColorPicker(container, 'swatch-head-link-color', 'txt-head-link-color', (val, isCommit) => {
      headingEl.querySelectorAll('a').forEach((a) => (a.style.color = val));
      if (isCommit !== false) this.events.onChange();
    });

    this.bindAlignment(container, 'grp-head-align', (val) => {
      headingEl.style.textAlign = val;
      this.events.onChange();
    });

    const lhSel = container.querySelector<HTMLSelectElement>('#sel-head-lh')!;
    lhSel.addEventListener('change', () => {
      headingEl.style.lineHeight = lhSel.value;
      this.events.onChange();
    });

    this.bindStepper(container, 'stp-head-spacing', (val) => {
      headingEl.style.letterSpacing = `${val}px`;
      this.events.onChange();
    });

    const dirBtns = container.querySelectorAll<HTMLButtonElement>('.grp-head-dir [data-dir]');
    dirBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const dir = btn.getAttribute('data-dir') || 'ltr';
        dirBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
        headingEl.style.direction = dir;
        this.events.onChange();
      });
    });
  }

  private renderTextElementControls(container: HTMLElement, info: SelectedElementInfo): void {
    const activeNode = info.element;
    const hostEl = TextAdapter.getTextHost(activeNode, info.unit);
    const currentFont = activeNode.style.fontFamily || hostEl?.style.fontFamily || 'Global font';

    const rawWeight =
      activeNode.style.fontWeight ||
      hostEl?.style.fontWeight ||
      activeNode.querySelector<HTMLElement>('p, span, b, strong')?.style.fontWeight ||
      (activeNode.ownerDocument?.defaultView?.getComputedStyle(hostEl || activeNode).fontWeight) ||
      'normal';

    const currentWeight = (() => {
      const w = String(rawWeight).trim().toLowerCase();
      if (w === '300' || w === '100' || w === '200' || w === 'lighter') return '300';
      if (w === '600') return '600';
      if (w === '700' || w === 'bold' || w === '800' || w === '900' || w === 'bolder') return 'bold';
      return 'normal';
    })();

    const currentSize = parseInt(activeNode.style.fontSize || hostEl?.style.fontSize || info.fontSize || '16', 10) || 16;
    const currentColor = toHexColor(activeNode.style.color || hostEl?.style.color || info.color, '#101112');
    const currentAlign = activeNode.style.textAlign || hostEl?.style.textAlign || info.textAlign || 'left';
    const currentLineHeight = activeNode.style.lineHeight || hostEl?.style.lineHeight || '1.2';
    const currentSpacing = parseInt(activeNode.style.letterSpacing || hostEl?.style.letterSpacing || '0', 10) || 0;

    const targetP = activeNode.tagName.toLowerCase() === 'p'
      ? activeNode
      : (activeNode.querySelector('p') || (hostEl?.tagName.toLowerCase() === 'p' ? hostEl : hostEl?.querySelector('p')));

    let rawMb = '';
    if (targetP && targetP.style.marginBottom) {
      rawMb = targetP.style.marginBottom;
    } else if (activeNode.style.marginBottom) {
      rawMb = activeNode.style.marginBottom;
    } else if (hostEl && hostEl.style.marginBottom) {
      rawMb = hostEl.style.marginBottom;
    }

    const parsedMb = rawMb !== '' ? parseInt(rawMb, 10) : NaN;
    const currentParaSpacing = !isNaN(parsedMb) ? Math.max(0, parsedMb) : 0;
    const currentDirection = activeNode.style.direction || hostEl?.style.direction || 'ltr';

    container.innerHTML = `
      <textarea id="inp-text-copy" style="display: none;"></textarea>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Font family</label>
        <select class="arch-rge-select" id="sel-text-font">
          <option value="Global font" ${currentFont === 'Global font' ? 'selected' : ''}>Global font</option>
          <option value="Arial, Helvetica, sans-serif">Arial</option>
          <option value="Georgia, serif">Georgia</option>
          <option value="'Helvetica Neue', Helvetica, sans-serif">Helvetica</option>
          <option value="'Lucida Sans Unicode', sans-serif">Lucida Sans</option>
          <option value="Tahoma, sans-serif">Tahoma</option>
          <option value="'Times New Roman', serif">Times New Roman</option>
          <option value="'Trebuchet MS', sans-serif">Trebuchet MS</option>
          <option value="Verdana, sans-serif">Verdana</option>
        </select>
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Font weight</label>
        <select class="arch-rge-select" id="sel-text-weight">
          <option value="normal" ${currentWeight === 'normal' ? 'selected' : ''}>Regular</option>
          <option value="600" ${currentWeight === '600' ? 'selected' : ''}>Semi Bold</option>
          <option value="bold" ${currentWeight === 'bold' ? 'selected' : ''}>Bold</option>
          <option value="300" ${currentWeight === '300' ? 'selected' : ''}>Light</option>
        </select>
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Font size</label>
        ${this.renderStepper('stp-text-size', currentSize, 8, 72, 1)}
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Text color</label>
        ${this.renderColorPicker('swatch-text-color', 'txt-text-color', currentColor)}
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Link color</label>
        ${this.renderColorPicker('swatch-text-link-color', 'txt-text-link-color', '#7747ff')}
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Align</label>
        ${this.renderAlignment('grp-text-align', currentAlign, true)}
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Paragraph spacing</label>
        ${this.renderStepper('stp-text-para-spacing', currentParaSpacing, 0, 100, 2)}
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Line height</label>
        <select class="arch-rge-select" id="sel-text-lh">
          <option value="1.1" ${currentLineHeight === '1.1' ? 'selected' : ''}>≡ 1.1</option>
          <option value="1.2" ${currentLineHeight === '1.2' ? 'selected' : ''}>≡ 1.2</option>
          <option value="1.3" ${currentLineHeight === '1.3' ? 'selected' : ''}>≡ 1.3</option>
          <option value="1.4" ${currentLineHeight === '1.4' ? 'selected' : ''}>≡ 1.4</option>
          <option value="1.5" ${currentLineHeight === '1.5' ? 'selected' : ''}>≡ 1.5</option>
          <option value="2.0" ${currentLineHeight === '2.0' ? 'selected' : ''}>≡ 2.0</option>
        </select>
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Letter spacing</label>
        ${this.renderStepper('stp-text-spacing', currentSpacing, -5, 20, 1)}
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Text direction</label>
        <div class="arch-segmented-group grp-text-dir">
          <button type="button" class="arch-segmented-icon-btn ${currentDirection === 'ltr' ? 'is-active' : ''}" data-dir="ltr" title="Left to Right">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>
          </button>
          <button type="button" class="arch-segmented-icon-btn ${currentDirection === 'rtl' ? 'is-active' : ''}" data-dir="rtl" title="Right to Left">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 12H4m7-7-7 7 7 7"/></svg>
          </button>
        </div>
      </div>

      <div id="inspector-inner-links"></div>
    `;

    const copyInp = container.querySelector<HTMLTextAreaElement>('#inp-text-copy')!;
    copyInp.value = info.element.textContent || '';
    copyInp.addEventListener('input', (e) => {
      TextAdapter.setText(info.element, (e.target as HTMLTextAreaElement).value, info.unit);
      this.events.onChange();
    });

    const fontSel = container.querySelector<HTMLSelectElement>('#sel-text-font')!;
    fontSel.addEventListener('change', () => {
      const val = fontSel.value;
      activeNode.style.fontFamily = val === 'Global font' ? '' : val;
      this.events.onChange();
    });

    const weightSel = container.querySelector<HTMLSelectElement>('#sel-text-weight')!;
    weightSel.addEventListener('change', () => {
      const val = weightSel.value;
      activeNode.style.fontWeight = val;
      if (hostEl && hostEl !== activeNode) {
        hostEl.style.fontWeight = val;
      }
      const scopes = [activeNode, ...(hostEl && hostEl !== activeNode ? [hostEl] : [])];
      scopes.forEach((scope) => {
        scope.querySelectorAll<HTMLElement>('p, span, div, a, font').forEach((el) => {
          el.style.fontWeight = val;
        });
        scope.querySelectorAll<HTMLElement>('b, strong').forEach((bEl) => {
          bEl.style.fontWeight = val;
        });
      });
      this.events.onChange();
    });

    this.bindStepper(container, 'stp-text-size', (val) => {
      TextAdapter.setFontSize(info.element, `${val}px`, this.viewportMode, info.unit);
      this.events.onChange();
    });

    this.bindColorPicker(container, 'swatch-text-color', 'txt-text-color', (val, isCommit) => {
      TextAdapter.setColor(info.element, val, info.unit);
      if (isCommit !== false) this.events.onChange();
    });

    this.bindColorPicker(container, 'swatch-text-link-color', 'txt-text-link-color', (val, isCommit) => {
      activeNode.querySelectorAll('a').forEach((a) => (a.style.color = val));
      if (isCommit !== false) this.events.onChange();
    });

    this.bindAlignment(container, 'grp-text-align', (val) => {
      TextAdapter.setAlignment(info.element, val as any, this.viewportMode, info.unit);
      this.events.onChange();
    });

    this.bindStepper(container, 'stp-text-para-spacing', (val) => {
      const spacing = Math.max(0, val);
      activeNode.style.marginBottom = `${spacing}px`;
      if (hostEl && hostEl !== activeNode) {
        hostEl.style.marginBottom = `${spacing}px`;
      }
      const containerScope = info.unit || activeNode;
      containerScope.querySelectorAll<HTMLElement>('p').forEach((p) => {
        p.style.marginBottom = `${spacing}px`;
      });
      this.events.onChange();
    });

    const lhSel = container.querySelector<HTMLSelectElement>('#sel-text-lh')!;
    lhSel.addEventListener('change', () => {
      activeNode.style.lineHeight = lhSel.value;
      this.events.onChange();
    });

    this.bindStepper(container, 'stp-text-spacing', (val) => {
      activeNode.style.letterSpacing = `${val}px`;
      this.events.onChange();
    });

    const dirBtns = container.querySelectorAll<HTMLButtonElement>('.grp-text-dir [data-dir]');
    dirBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const dir = btn.getAttribute('data-dir') || 'ltr';
        dirBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
        activeNode.style.direction = dir;
        this.events.onChange();
      });
    });

    const linksHolder = container.querySelector<HTMLElement>('#inspector-inner-links');
    if (linksHolder) {
      this.renderInnerLinksCard(linksHolder, info);
    }
  }

  /**
   * When a parent container (`<td>`, `<h1>`, `<p>`, `table`) is selected and contains `<a href="...">` tags,
   * renders a quick-select & inline editor card for every `<a>` inside that container.
   */
  private renderInnerLinksCard(holder: HTMLElement, info: SelectedElementInfo): void {
    const scope = info.unit || info.element;
    const anchors = Array.from(scope.querySelectorAll<HTMLAnchorElement>('a')).filter(
      (a) => (a.style?.display || '').toLowerCase() !== 'none'
    );
    if (anchors.length === 0) return;

    holder.innerHTML = `
      <div class="arch-form-group" style="margin-top:10px;border-top:1px solid #e5e7eb;padding-top:10px;">
        <label class="arch-form-label">Inner Links (&lt;a&gt;) (${anchors.length})</label>
        <div class="arch-inner-links-list" style="display:flex;flex-direction:column;gap:8px;"></div>
      </div>
    `;

    const listEl = holder.querySelector<HTMLElement>('.arch-inner-links-list')!;
    anchors.forEach((aEl, idx) => {
      const card = document.createElement('div');
      card.className = 'arch-item-card';
      const labelVal = ButtonAdapter.getLabel(aEl, aEl);
      const hrefVal = aEl.getAttribute('href') || '';

      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;font-weight:600;">
          <span>Link #${idx + 1} (&lt;a&gt;)</span>
          <button type="button" class="arch-btn btn-select-inner-a" style="padding:2px 8px;font-size:11px;">Select &lt;a&gt;</button>
        </div>
        <input type="text" class="arch-input inp-inner-a-label" placeholder="Link text" />
        <input type="text" class="arch-input inp-inner-a-href" placeholder="https://..." />
      `;

      const lblInput = card.querySelector<HTMLInputElement>('.inp-inner-a-label')!;
      lblInput.value = labelVal;
      lblInput.addEventListener('input', (e) => {
        ButtonAdapter.setLabel(aEl, (e.target as HTMLInputElement).value, aEl);
        this.events.onChange();
      });

      const hrefInput = card.querySelector<HTMLInputElement>('.inp-inner-a-href')!;
      hrefInput.value = hrefVal;
      hrefInput.addEventListener('input', (e) => {
        aEl.setAttribute('href', (e.target as HTMLInputElement).value);
        this.events.onChange();
      });

      card.querySelector('.btn-select-inner-a')?.addEventListener('click', () => {
        this.events.onSelectElementNode?.(aEl);
      });

      listEl.appendChild(card);
    });
  }

  private renderButtonElementControls(container: HTMLElement, info: SelectedElementInfo): void {
    const activeNode = info.unit || info.element;
    const buttonLabel = ButtonAdapter.getLabel(info.element, info.unit);
    const buttonUrl = ButtonAdapter.getUrl(info.element, info.unit);
    const bgColor = toHexColor(ButtonAdapter.getBackgroundColor(info.element, info.unit) || info.backgroundColor, '#7747ff');
    const textColor = toHexColor(ButtonAdapter.getTextColor(info.element, info.unit) || info.color, '#ffffff');
    const fontSize = parseInt(activeNode.style.fontSize || info.fontSize || '16', 10) || 16;
    const borderRadius = parseInt(ButtonAdapter.getBorderRadius(info.element, info.unit) || '4', 10) || 4;
    const align = ButtonAdapter.getAlignment(info.element, info.unit) || 'center';
    const anchorEl = info.element.tagName.toLowerCase() === 'a' ? info.element : info.unit?.querySelector('a') || info.element;
    const rawBtnWeight = anchorEl.style.fontWeight || (anchorEl.ownerDocument?.defaultView?.getComputedStyle(anchorEl).fontWeight) || '600';
    const currentBtnWeight = (() => {
      const w = String(rawBtnWeight).trim().toLowerCase();
      if (w === '300' || w === '100' || w === '200' || w === 'lighter') return '300';
      if (w === 'normal' || w === '400' || w === '500') return 'normal';
      if (w === 'bold' || w === '700' || w === '800' || w === '900') return 'bold';
      return '600';
    })();

    container.innerHTML = `
      <div class="arch-sub-heading">ACTION</div>
      <div class="arch-rge-row">
        <label class="arch-rge-label">Action type</label>
        <select class="arch-rge-select" id="sel-btn-action-type">
          <option value="web">Open web page</option>
          <option value="email">Send email</option>
          <option value="tel">Call phone</option>
          <option value="sms">Send SMS</option>
        </select>
      </div>

      <div style="padding: 10px 18px 14px 18px; border-bottom: 1px solid #f2f3f5;">
        <div class="arch-url-group">
          <span class="arch-url-prefix">Url</span>
          <input type="text" class="arch-url-input" id="inp-btn-url" value="${buttonUrl}" placeholder="https://..." />
        </div>
        <div class="arch-action-links">
          <span class="arch-action-link">Special links</span>
          <span class="arch-action-link">Link file</span>
        </div>
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Button text</label>
        <input type="text" class="arch-input" id="inp-btn-label" value="${buttonLabel}" style="width: 145px; height: 32px;" />
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Font family</label>
        <select class="arch-rge-select" id="sel-btn-font">
          <option value="Global font">Global font</option>
          <option value="Arial, Helvetica, sans-serif">Arial</option>
          <option value="Georgia, serif">Georgia</option>
          <option value="'Helvetica Neue', Helvetica, sans-serif">Helvetica</option>
          <option value="Verdana, sans-serif">Verdana</option>
        </select>
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Font weight</label>
        <select class="arch-rge-select" id="sel-btn-weight">
          <option value="600" ${currentBtnWeight === '600' ? 'selected' : ''}>Semi Bold</option>
          <option value="bold" ${currentBtnWeight === 'bold' ? 'selected' : ''}>Bold</option>
          <option value="normal" ${currentBtnWeight === 'normal' ? 'selected' : ''}>Regular</option>
          <option value="300" ${currentBtnWeight === '300' ? 'selected' : ''}>Light</option>
        </select>
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Font size</label>
        ${this.renderStepper('stp-btn-size', fontSize, 10, 48, 1)}
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Background color</label>
        ${this.renderColorPicker('inp-btn-bg', 'txt-btn-bg', bgColor)}
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Text color</label>
        ${this.renderColorPicker('inp-btn-color', 'txt-btn-color', textColor)}
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Align</label>
        ${this.renderAlignment('grp-btn-align', align, false)}
      </div>

      <div class="arch-rge-row">
        <label class="arch-rge-label">Border radius</label>
        ${this.renderStepper('stp-btn-radius', borderRadius, 0, 50, 1)}
      </div>
    `;

    const labelInp = container.querySelector<HTMLInputElement>('#inp-btn-label')!;
    labelInp.addEventListener('input', (e) => {
      ButtonAdapter.setLabel(info.element, (e.target as HTMLInputElement).value, info.unit);
      this.events.onChange();
    });

    const urlInp = container.querySelector<HTMLInputElement>('#inp-btn-url')!;
    urlInp.addEventListener('input', (e) => {
      ButtonAdapter.setUrl(info.element, (e.target as HTMLInputElement).value, info.unit);
      this.events.onChange();
    });

    this.bindColorPicker(container, 'inp-btn-bg', 'txt-btn-bg', (val, isCommit) => {
      ButtonAdapter.setBackgroundColor(info.element, val, info.unit);
      if (isCommit !== false) this.events.onChange();
    });

    this.bindColorPicker(container, 'inp-btn-color', 'txt-btn-color', (val, isCommit) => {
      ButtonAdapter.setTextColor(info.element, val, info.unit);
      if (isCommit !== false) this.events.onChange();
    });

    this.bindStepper(container, 'stp-btn-size', (val) => {
      TextAdapter.setFontSize(info.element, `${val}px`, this.viewportMode, info.unit);
      this.events.onChange();
    });

    this.bindStepper(container, 'stp-btn-radius', (val) => {
      ButtonAdapter.setBorderRadius(info.element, `${val}px`, info.unit);
      this.events.onChange();
    });

    this.bindAlignment(container, 'grp-btn-align', (val) => {
      ButtonAdapter.setAlignment(info.element, val as any, info.unit);
      this.events.onChange();
    });

    const btnWeightSel = container.querySelector<HTMLSelectElement>('#sel-btn-weight');
    btnWeightSel?.addEventListener('change', () => {
      const val = btnWeightSel.value;
      anchorEl.style.fontWeight = val;
      info.element.style.fontWeight = val;
      this.events.onChange();
    });
  }

  
  
  
  public setAssets(assets: (AssetItem | string)[]): void {
    this.assetsPanel.setAssets(assets);
  }

  public getAssets(): AssetItem[] {
    return this.assetsPanel.getAssets();
  }

  public showUploadNotice(msg = 'Upload is not setup yet, check documentation.'): void {
    this.assetsPanel.showUploadNotice(msg);
  }

  public openAssetsPanel(onSelect: (url: string, name?: string, size?: string) => void): void {
    this.assetsPanel.openAssetsPanel(onSelect);
  }

  public openComponentPanel(): void {
    if (!this.currentElementInfo) return;
    const unit = this.currentElementInfo.unit || this.currentElementInfo.element;
    this.componentPanel.openComponentPanel({
      unit,
      element: this.currentElementInfo.element,
      type: this.currentElementInfo.type
    });
  }

  public openCropModal(imageUrl: string, onApply: (croppedDataUrl: string) => void): void {
    this.imageInspector.openCropModal(imageUrl, onApply);
  }

  private renderImageElementControls(container: HTMLElement, info: SelectedElementInfo): void {
    this.imageInspector.renderImageElementControls(container, info);
  }

  private renderDividerElementControls(container: HTMLElement, info: SelectedElementInfo): void {
    const color = toHexColor(DividerAdapter.getColor(info.element, info.unit), '#cbd5e1');
    const thickness = parseInt(DividerAdapter.getThickness(info.element, info.unit) || '1', 10) || 1;

    container.innerHTML = `
      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Transparent</label>
        <label class="arch-toggle-switch">
          <input type="checkbox" id="chk-div-transparent" />
          <span class="arch-toggle-slider"></span>
        </label>
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Line style</label>
        <select class="arch-select" id="sel-div-style" style="width: 140px;">
          <option value="solid">Solid</option>
          <option value="dashed">Dashed</option>
          <option value="dotted">Dotted</option>
        </select>
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Thickness</label>
        ${this.renderStepper('stp-div-thickness', thickness, 1, 20, 1)}
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Divider color</label>
        ${this.renderColorPicker('swatch-div-color', 'txt-div-color', color)}
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Align</label>
        ${this.renderAlignment('grp-div-align', 'center', false)}
      </div>
    `;

    const transChk = container.querySelector<HTMLInputElement>('#chk-div-transparent')!;
    transChk.addEventListener('change', () => {
      DividerAdapter.setColor(info.element, transChk.checked ? 'transparent' : color, info.unit);
      this.events.onChange();
    });

    const styleSel = container.querySelector<HTMLSelectElement>('#sel-div-style')!;
    styleSel.addEventListener('change', () => {
      info.element.style.borderTopStyle = styleSel.value;
      this.events.onChange();
    });

    this.bindStepper(container, 'stp-div-thickness', (val) => {
      DividerAdapter.setThickness(info.element, `${val}px`, info.unit);
      this.events.onChange();
    });

    this.bindColorPicker(container, 'swatch-div-color', 'txt-div-color', (val, isCommit) => {
      DividerAdapter.setColor(info.element, val, info.unit);
      if (isCommit !== false) this.events.onChange();
    });

    this.bindAlignment(container, 'grp-div-align', (val) => {
      info.element.style.textAlign = val;
      this.events.onChange();
    });
  }

  private renderSpacerElementControls(container: HTMLElement, info: SelectedElementInfo): void {
    const height = parseInt(SpacerAdapter.getHeight(info.element, info.unit) || '28', 10) || 28;

    container.innerHTML = `
      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Spacer height</label>
        ${this.renderStepper('stp-spacer-height', height, 5, 200, 5)}
      </div>

      <div class="arch-form-group" style="margin-top: 10px;">
        <input type="range" class="arch-range" id="rng-spacer-height" min="5" max="200" step="1" value="${height}" style="width: 100%;" />
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Dynamic height on mobile</label>
        <label class="arch-toggle-switch">
          <input type="checkbox" id="chk-spacer-dyn" />
          <span class="arch-toggle-slider"></span>
        </label>
      </div>
    `;

    const rngInp = container.querySelector<HTMLInputElement>('#rng-spacer-height')!;
    this.bindStepper(container, 'stp-spacer-height', (val) => {
      rngInp.value = String(val);
      SpacerAdapter.setHeight(info.element, `${val}px`, info.unit);
      this.events.onChange();
    });

    rngInp.addEventListener('input', () => {
      const val = parseInt(rngInp.value, 10);
      const valInp = container.querySelector<HTMLInputElement>('#stp-spacer-height');
      if (valInp) valInp.value = String(val);
      SpacerAdapter.setHeight(info.element, `${val}px`, info.unit);
      this.events.onChange();
    });
  }

  private renderSocialElementControls(container: HTMLElement, info: SelectedElementInfo): void {
    const unit = info.unit || info.element;
    const items = SocialAdapter.getItems(unit);

    container.innerHTML = `
      <div class="arch-sub-heading">SOCIAL ICONS (${items.length})</div>
      <div id="social-items-list" style="display: flex; flex-direction: column; gap: 8px;"></div>

      <button type="button" class="arch-btn" id="btn-add-social" style="margin-top: 8px; width: 100%; font-size: 12px; font-weight: 600;">
        + Add new icon
      </button>

      <div class="arch-form-row--split" style="margin-top: 12px;">
        <label class="arch-form-label-sub">Icon size</label>
        ${this.renderStepper('stp-soc-size', 32, 16, 64, 4)}
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Icon spacing</label>
        ${this.renderStepper('stp-soc-space', 8, 2, 32, 2)}
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Align</label>
        ${this.renderAlignment('grp-soc-align', 'center', false)}
      </div>
    `;

    const listEl = container.querySelector<HTMLElement>('#social-items-list')!;
    items.forEach((item, idx) => {
      const card = document.createElement('div');
      card.className = 'arch-item-card';
      card.innerHTML = `
        <div class="arch-item-card-header">
          <span>${idx + 1}. ${item.alt || 'Icon'}</span>
          <button type="button" class="arch-btn arch-btn--danger btn-del-social" style="padding: 2px 6px; font-size: 10px;">✕</button>
        </div>
        <input type="text" class="arch-input inp-social-href" placeholder="https://..." value="${item.href}" />
      `;
      card.querySelector<HTMLInputElement>('.inp-social-href')?.addEventListener('input', (e) => {
        item.anchor.setAttribute('href', (e.target as HTMLInputElement).value);
        this.events.onChange();
      });
      card.querySelector('.btn-del-social')?.addEventListener('click', () => {
        item.anchor.remove();
        this.events.onChange();
        this.renderSocialElementControls(container, info);
      });
      listEl.appendChild(card);
    });

    container.querySelector('#btn-add-social')?.addEventListener('click', () => {
      SocialAdapter.addIcon(unit);
      this.events.onChange();
      this.renderSocialElementControls(container, info);
    });

    this.bindStepper(container, 'stp-soc-size', (val) => {
      unit.querySelectorAll('img').forEach((img) => {
        img.style.width = `${val}px`;
        img.setAttribute('width', String(val));
      });
      this.events.onChange();
    });

    this.bindAlignment(container, 'grp-soc-align', (val) => {
      unit.style.textAlign = val;
      this.events.onChange();
    });
  }

  private renderListElementControls(container: HTMLElement, info: SelectedElementInfo): void {
    const target = info.unit || info.element;
    const listEl = (target.querySelector('ul, ol') || (target.tagName.match(/^(UL|OL)$/i) ? target : null)) as HTMLElement;
    const isOrdered = listEl ? listEl.tagName.toLowerCase() === 'ol' : false;
    const currentSize = parseInt(target.style.fontSize || '14', 10) || 14;
    const currentColor = toHexColor(target.style.color || '#374151', '#374151');

    container.innerHTML = `
      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">List type</label>
        <div class="arch-segmented-group grp-list-type">
          <button type="button" class="arch-segmented-btn ${!isOrdered ? 'is-active' : ''}" data-type="ul">• Bullet</button>
          <button type="button" class="arch-segmented-btn ${isOrdered ? 'is-active' : ''}" data-type="ol">1. Number</button>
        </div>
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Font family</label>
        <select class="arch-select" id="sel-list-font" style="width: 140px;">
          <option value="Global font">Global font</option>
          <option value="Arial, Helvetica, sans-serif">Arial</option>
          <option value="Georgia, serif">Georgia</option>
          <option value="'Helvetica Neue', Helvetica, sans-serif">Helvetica</option>
          <option value="Verdana, sans-serif">Verdana</option>
        </select>
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Font size</label>
        ${this.renderStepper('stp-list-size', currentSize, 10, 48, 1)}
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Text color</label>
        ${this.renderColorPicker('swatch-list-color', 'txt-list-color', currentColor)}
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Line height</label>
        <select class="arch-select" id="sel-list-lh" style="width: 140px;">
          <option value="1.2">≡ 1.2</option>
          <option value="1.5" selected>≡ 1.5</option>
          <option value="1.8">≡ 1.8</option>
        </select>
      </div>
    `;

    container.querySelectorAll<HTMLButtonElement>('.grp-list-type button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const newTag = btn.getAttribute('data-type') || 'ul';
        container.querySelectorAll('.grp-list-type button').forEach((b) => b.classList.toggle('is-active', b === btn));
        if (listEl && listEl.tagName.toLowerCase() !== newTag) {
          const newList = document.createElement(newTag);
          newList.innerHTML = listEl.innerHTML;
          listEl.replaceWith(newList);
          this.events.onChange();
        }
      });
    });

    this.bindStepper(container, 'stp-list-size', (val) => {
      target.style.fontSize = `${val}px`;
      this.events.onChange();
    });

    this.bindColorPicker(container, 'swatch-list-color', 'txt-list-color', (val, isCommit) => {
      target.style.color = val;
      if (isCommit !== false) this.events.onChange();
    });
  }

  private renderTableElementControls(container: HTMLElement, info: SelectedElementInfo): void {
    const target = info.unit || info.element;
    const tableEl = (target.tagName.toLowerCase() === 'table' ? target : target.querySelector('table') || target) as HTMLTableElement;
    const rows = tableEl.rows?.length || 3;
    const cols = tableEl.rows?.[0]?.cells?.length || 3;

    container.innerHTML = `
      <div class="arch-sub-heading">TABLE DIMENSIONS</div>
      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Rows</label>
        ${this.renderStepper('stp-tbl-rows', rows, 1, 20, 1)}
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Columns</label>
        ${this.renderStepper('stp-tbl-cols', cols, 1, 10, 1)}
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Header background</label>
        ${this.renderColorPicker('swatch-tbl-hdr-bg', 'txt-tbl-hdr-bg', '#f3f4f6')}
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Cell padding</label>
        ${this.renderStepper('stp-tbl-pad', 8, 2, 32, 2)}
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Border color</label>
        ${this.renderColorPicker('swatch-tbl-border', 'txt-tbl-border', '#e5e7eb')}
      </div>
    `;

    this.bindColorPicker(container, 'swatch-tbl-hdr-bg', 'txt-tbl-hdr-bg', (val, isCommit) => {
      tableEl.querySelectorAll('th').forEach((th) => {
        th.style.backgroundColor = val;
      });
      if (isCommit !== false) this.events.onChange();
    });

    this.bindStepper(container, 'stp-tbl-pad', (val) => {
      tableEl.querySelectorAll('td, th').forEach((cell) => {
        (cell as HTMLElement).style.padding = `${val}px`;
      });
      this.events.onChange();
    });

    this.bindColorPicker(container, 'swatch-tbl-border', 'txt-tbl-border', (val, isCommit) => {
      tableEl.style.borderColor = val;
      tableEl.querySelectorAll('td, th').forEach((cell) => {
        (cell as HTMLElement).style.borderColor = val;
      });
      if (isCommit !== false) this.events.onChange();
    });
  }

  private renderVideoElementControls(container: HTMLElement, info: SelectedElementInfo): void {
    const target = info.unit || info.element;
    const aEl = target.querySelector<HTMLAnchorElement>('a') || (target.tagName.toLowerCase() === 'a' ? (target as HTMLAnchorElement) : null);
    const videoUrl = aEl?.getAttribute('href') || 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

    container.innerHTML = `
      <div class="arch-sub-heading">VIDEO URL</div>
      <div class="arch-form-group">
        <div class="arch-url-group">
          <span class="arch-url-prefix">Url</span>
          <input type="text" class="arch-url-input" id="inp-video-url" value="${videoUrl}" placeholder="https://www.youtube.com/..." />
        </div>
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Auto width</label>
        <label class="arch-toggle-switch">
          <input type="checkbox" id="chk-video-auto-width" checked />
          <span class="arch-toggle-slider"></span>
        </label>
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Play icon style</label>
        <select class="arch-select" id="sel-video-play-icon" style="width: 140px;">
          <option value="round-dark">Round Dark</option>
          <option value="round-light">Round Light</option>
          <option value="square-dark">Square Dark</option>
          <option value="square-light">Square Light</option>
        </select>
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Align</label>
        ${this.renderAlignment('grp-video-align', 'center', false)}
      </div>
    `;

    const urlInp = container.querySelector<HTMLInputElement>('#inp-video-url')!;
    urlInp.addEventListener('input', () => {
      if (aEl) aEl.setAttribute('href', urlInp.value);
      this.events.onChange();
    });

    this.bindAlignment(container, 'grp-video-align', (val) => {
      target.style.textAlign = val;
      this.events.onChange();
    });
  }

  private renderIconsElementControls(container: HTMLElement, info: SelectedElementInfo): void {
    const target = info.unit || info.element;

    container.innerHTML = `
      <div class="arch-sub-heading">ICONS LIST</div>
      <div id="icons-items-list" style="display: flex; flex-direction: column; gap: 8px;">
        <div class="arch-item-card">
          <div class="arch-item-card-header">
            <span>⭐ Star Icon</span>
          </div>
          <input type="text" class="arch-input inp-icon-label" value="Feature" placeholder="Text" />
          <input type="text" class="arch-input inp-icon-url" value="https://" placeholder="https://..." />
        </div>
      </div>

      <button type="button" class="arch-btn" id="btn-add-icon-item" style="margin-top: 8px; width: 100%; font-size: 12px; font-weight: 600;">
        + Add new icon
      </button>

      <div class="arch-form-row--split" style="margin-top: 12px;">
        <label class="arch-form-label-sub">Icon size</label>
        ${this.renderStepper('stp-ico-size', 24, 16, 64, 4)}
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Icon spacing</label>
        ${this.renderStepper('stp-ico-spacing', 10, 4, 30, 2)}
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Align</label>
        ${this.renderAlignment('grp-ico-align', 'center', false)}
      </div>
    `;

    this.bindStepper(container, 'stp-ico-size', (val) => {
      target.querySelectorAll('svg, img').forEach((icon) => {
        (icon as HTMLElement).style.width = `${val}px`;
        (icon as HTMLElement).style.height = `${val}px`;
      });
      this.events.onChange();
    });

    this.bindAlignment(container, 'grp-ico-align', (val) => {
      target.style.textAlign = val;
      this.events.onChange();
    });
  }

  private renderMenuElementControls(container: HTMLElement, info: SelectedElementInfo): void {
    const target = info.unit || info.element;
    const links = Array.from(target.querySelectorAll<HTMLAnchorElement>('a'));

    container.innerHTML = `
      <div class="arch-sub-heading">MENU ITEMS (${links.length || 3})</div>
      <div id="menu-items-list" style="display: flex; flex-direction: column; gap: 8px;">
        ${(links.length > 0 ? links : [{ textContent: 'Home', href: '#' }, { textContent: 'About', href: '#' }, { textContent: 'Contact', href: '#' }])
          .map(
            (item, idx) => `
            <div class="arch-item-card">
              <div class="arch-item-card-header">
                <span>Item #${idx + 1}</span>
                <button type="button" class="arch-btn arch-btn--danger btn-del-menu" style="padding: 2px 6px; font-size: 10px;">✕</button>
              </div>
              <input type="text" class="arch-input inp-menu-text" value="${item.textContent || ''}" placeholder="Label" />
              <input type="text" class="arch-input inp-menu-href" value="${(item as any).href || '#'}" placeholder="https://..." />
            </div>
          `
          )
          .join('')}
      </div>

      <button type="button" class="arch-btn" id="btn-add-menu-item" style="margin-top: 8px; width: 100%; font-size: 12px; font-weight: 600;">
        + Add new item
      </button>

      <div class="arch-form-row--split" style="margin-top: 12px;">
        <label class="arch-form-label-sub">Layout</label>
        <div class="arch-segmented-group grp-menu-layout">
          <button type="button" class="arch-segmented-btn is-active" data-layout="row">Horizontal</button>
          <button type="button" class="arch-segmented-btn" data-layout="column">Vertical</button>
        </div>
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Font size</label>
        ${this.renderStepper('stp-menu-size', 13, 10, 24, 1)}
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Text color</label>
        ${this.renderColorPicker('swatch-menu-color', 'txt-menu-color', '#4b5563')}
      </div>
    `;

    this.bindStepper(container, 'stp-menu-size', (val) => {
      target.querySelectorAll('a').forEach((a) => {
        a.style.fontSize = `${val}px`;
      });
      this.events.onChange();
    });

    this.bindColorPicker(container, 'swatch-menu-color', 'txt-menu-color', (val, isCommit) => {
      target.querySelectorAll('a').forEach((a) => {
        a.style.color = val;
      });
      if (isCommit !== false) this.events.onChange();
    });
  }

  private renderHtmlElementControls(container: HTMLElement, info: SelectedElementInfo): void {
    const target = info.unit || info.element;
    const htmlCode = target.innerHTML || '<!-- Custom HTML -->';

    container.innerHTML = `
      <div class="arch-sub-heading">HTML CODE</div>
      <div class="arch-form-group">
        <textarea class="arch-code-editor" id="inp-html-code" rows="8">${htmlCode}</textarea>
      </div>
      <div style="font-size: 11px; color: #6b7280; line-height: 1.4; background: #f9fafb; padding: 8px; border-radius: 4px; border: 1px solid #e5e7eb;">
        💡 Raw HTML elements render directly inside the email table structure.
      </div>
    `;

    const codeInp = container.querySelector<HTMLTextAreaElement>('#inp-html-code')!;
    codeInp.addEventListener('input', () => {
      target.innerHTML = codeInp.value;
      this.events.onChange();
    });
  }

  private renderStickerGifElementControls(container: HTMLElement, info: SelectedElementInfo, isGif: boolean): void {
    const target = info.unit || info.element;
    const img = target.querySelector<HTMLImageElement>('img') || (target.tagName.toLowerCase() === 'img' ? (target as HTMLImageElement) : null);
    const src = img?.src || '';
    const alt = img?.alt || '';

    container.innerHTML = `
      <div class="arch-sub-heading">${isGif ? 'GIF' : 'STICKER'} URL</div>
      <div class="arch-form-group">
        <div class="arch-url-group">
          <span class="arch-url-prefix">Url</span>
          <input type="text" class="arch-url-input" id="inp-sg-src" value="${src}" placeholder="https://..." />
        </div>
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Auto width</label>
        <label class="arch-toggle-switch">
          <input type="checkbox" id="chk-sg-auto-width" checked />
          <span class="arch-toggle-slider"></span>
        </label>
      </div>

      <div class="arch-form-row--split">
        <label class="arch-form-label-sub">Align</label>
        ${this.renderAlignment('grp-sg-align', 'center', false)}
      </div>

      <div class="arch-form-group">
        <label class="arch-form-label">Alt text</label>
        <input type="text" class="arch-input" id="inp-sg-alt" value="${alt}" placeholder="Description" />
      </div>
    `;

    const srcInp = container.querySelector<HTMLInputElement>('#inp-sg-src')!;
    srcInp.addEventListener('input', () => {
      if (img) img.src = srcInp.value;
      this.events.onChange();
    });

    this.bindAlignment(container, 'grp-sg-align', (val) => {
      target.style.textAlign = val;
      this.events.onChange();
    });
  }

  private renderSectionElementControls(container: HTMLElement, info: SelectedElementInfo): void {
    this.rowInspector.renderSectionElementControls(container, info);
  }

  /**
   * Renders global newsletter settings.
   */
  private renderDocumentSettings(doc: EmailDocument): void {
    this.documentInspector.renderDocumentSettings(doc);
  }

  private renderBlockSettings(block: BlockNode): void {
    this.element.innerHTML = `
      <div class="arch-editor__section-label">Block Properties (${block.type.toUpperCase()})</div>
      <div id="inspector-fields"></div>
      <div class="arch-form-group" style="margin-top: 18px;">
        <button class="arch-btn arch-btn--danger" id="btn-inspector-delete" type="button" style="width: 100%;">
          Delete Block
        </button>
      </div>
    `;

    this.element.querySelector('#btn-inspector-delete')?.addEventListener('click', () => {
      if (this.events.onRemoveBlock) {
        this.events.onRemoveBlock(block.id);
      }
    });

    const fieldsContainer = this.element.querySelector<HTMLElement>('#inspector-fields');
    if (!fieldsContainer) return;

    if (block.type === 'heading' || block.type === 'text') {
      const isHeading = block.type === 'heading';
      fieldsContainer.innerHTML = `
        <div class="arch-form-group">
          <label class="arch-form-label">Text Content</label>
          <textarea class="arch-textarea" id="inp-block-text"></textarea>
        </div>
        <div class="arch-form-group">
          <label class="arch-form-label">Font Size</label>
          <input type="text" class="arch-input" id="inp-font-size" placeholder="${isHeading ? '24px' : '16px'}">
        </div>
        <div class="arch-form-group">
          <label class="arch-form-label">Text Color</label>
          <input type="color" class="arch-input" id="inp-color">
        </div>
        <div class="arch-form-group">
          <label class="arch-form-label">Alignment</label>
          <select class="arch-select" id="inp-align">
            <option value="left">Left</option>
            <option value="center">Center</option>
            <option value="right">Right</option>
          </select>
        </div>
      `;

      const textInp = fieldsContainer.querySelector<HTMLTextAreaElement>('#inp-block-text')!;
      textInp.value = block.content.text || '';
      textInp.addEventListener('input', (e) => {
        block.content.text = (e.target as HTMLTextAreaElement).value;
        this.events.onChange();
      });

      const sizeInp = fieldsContainer.querySelector<HTMLInputElement>('#inp-font-size')!;
      sizeInp.value = block.style.fontSize || (isHeading ? '24px' : '16px');
      sizeInp.addEventListener('change', (e) => {
        block.style.fontSize = (e.target as HTMLInputElement).value;
        this.events.onChange();
      });

      const colorInp = fieldsContainer.querySelector<HTMLInputElement>('#inp-color')!;
      colorInp.value = toHexColor(block.style.color, isHeading ? '#0f172a' : '#475569');
      colorInp.addEventListener('input', (e) => {
        block.style.color = (e.target as HTMLInputElement).value;
        this.events.onChange();
      });

      const alignSel = fieldsContainer.querySelector<HTMLSelectElement>('#inp-align')!;
      alignSel.value = block.style.textAlign || 'left';
      alignSel.addEventListener('change', (e) => {
        block.style.textAlign = (e.target as HTMLSelectElement).value as any;
        this.events.onChange();
      });
    } else if (block.type === 'button') {
      fieldsContainer.innerHTML = `
        <div class="arch-form-group">
          <label class="arch-form-label">Button Label</label>
          <input type="text" class="arch-input" id="inp-btn-label">
        </div>
        <div class="arch-form-group">
          <label class="arch-form-label">Target URL</label>
          <input type="text" class="arch-input" id="inp-btn-url" placeholder="https://...">
        </div>
        <div class="arch-form-group">
          <label class="arch-form-label">Button Color</label>
          <input type="color" class="arch-input" id="inp-btn-bg">
        </div>
        <div class="arch-form-group">
          <label class="arch-form-label">Text Color</label>
          <input type="color" class="arch-input" id="inp-btn-color">
        </div>
      `;

      const labelInp = fieldsContainer.querySelector<HTMLInputElement>('#inp-btn-label')!;
      labelInp.value = block.content.label || 'Click Here';
      labelInp.addEventListener('input', (e) => {
        block.content.label = (e.target as HTMLInputElement).value;
        this.events.onChange();
      });

      const urlInp = fieldsContainer.querySelector<HTMLInputElement>('#inp-btn-url')!;
      urlInp.value = block.content.url || '';
      urlInp.addEventListener('change', (e) => {
        block.content.url = (e.target as HTMLInputElement).value;
        this.events.onChange();
      });

      const bgInp = fieldsContainer.querySelector<HTMLInputElement>('#inp-btn-bg')!;
      bgInp.value = toHexColor(block.style.backgroundColor, '#2563eb');
      bgInp.addEventListener('input', (e) => {
        block.style.backgroundColor = (e.target as HTMLInputElement).value;
        this.events.onChange();
      });

      const colorInp = fieldsContainer.querySelector<HTMLInputElement>('#inp-btn-color')!;
      colorInp.value = toHexColor(block.style.color, '#ffffff');
      colorInp.addEventListener('input', (e) => {
        block.style.color = (e.target as HTMLInputElement).value;
        this.events.onChange();
      });
    } else if (block.type === 'image') {
      fieldsContainer.innerHTML = `
        <div class="arch-form-group">
          <label class="arch-form-label">Image URL</label>
          <input type="text" class="arch-input" id="inp-img-src" placeholder="https://...">
        </div>
        <div class="arch-form-group">
          <label class="arch-form-label">Alt Text</label>
          <input type="text" class="arch-input" id="inp-img-alt" placeholder="Description of image">
        </div>
      `;

      const srcInp = fieldsContainer.querySelector<HTMLInputElement>('#inp-img-src')!;
      srcInp.value = block.content.src || '';
      srcInp.addEventListener('change', (e) => {
        block.content.src = (e.target as HTMLInputElement).value;
        this.events.onChange();
      });

      const altInp = fieldsContainer.querySelector<HTMLInputElement>('#inp-img-alt')!;
      altInp.value = block.content.alt || '';
      altInp.addEventListener('input', (e) => {
        block.content.alt = (e.target as HTMLInputElement).value;
        this.events.onChange();
      });
    }
  }

  public destroy(): void {
    this.element.remove();
  }
}
