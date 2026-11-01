/**
 * Column Inspector Submodule
 * Customizes column-level properties: column background color, column padding,
 * borders & rounded corners, vertical alignment, and sibling column navigation.
 */

import { SelectedElementInfo } from '../../types';
import { ColumnLayoutAdapter } from '../../engine/adapters';
import {
  toHexColor,
  renderStepper,
  bindStepper,
  renderColorPicker,
  bindColorPicker
} from './InspectorControls';

export interface ColumnInspectorEvents {
  onChange: () => void;
  onSelectParent?: () => void;
  onSelectElementNode?: (el: HTMLElement) => void;
  onPaddingChange?: (val: number) => void;
}

export class ColumnInspector {
  private events: ColumnInspectorEvents;

  constructor(events: ColumnInspectorEvents) {
    this.events = events;
  }

  public renderColumnControls(container: HTMLElement, info: SelectedElementInfo): void {
    const targetCol = info.unit || info.element;
    const enclosingRow =
      targetCol.closest<HTMLElement>('table.row, section') ||
      targetCol.parentElement?.closest<HTMLElement>('table.row, table.row-content, tr') ||
      null;

    const allCols = enclosingRow ? ColumnLayoutAdapter.getColumnsInRow(enclosingRow) : [targetCol];
    const colIndex = allCols.indexOf(targetCol);
    const colNum = colIndex !== -1 ? colIndex + 1 : 1;
    const rawWidth = targetCol.style.width || targetCol.getAttribute('width') || '';

    // Smart box resolution: inner .border or .column-content or targetCol directly
    const innerBox = targetCol.querySelector<HTMLElement>('.border, .column-content');
    const targetBox = innerBox || targetCol;

    // Background color
    const colBg = toHexColor(
      targetBox.style.backgroundColor || targetCol.style.backgroundColor || info.backgroundColor,
      '#ffffff'
    );

    // Padding
    const parsedPad = targetBox.style.padding
      ? parseInt(targetBox.style.padding, 10)
      : targetCol.style.padding
      ? parseInt(targetCol.style.padding, 10)
      : NaN;
    const colPad = !isNaN(parsedPad) ? Math.max(0, parsedPad) : 0;

    // Borders
    const hasBorder =
      !!(targetBox.style.borderWidth && targetBox.style.borderWidth !== '0px') ||
      !!(targetCol.style.borderWidth && targetCol.style.borderWidth !== '0px');
    const borderStyle = targetBox.style.borderStyle || targetCol.style.borderStyle || 'solid';
    const borderWidth = parseInt(targetBox.style.borderWidth || targetCol.style.borderWidth, 10) || 1;
    const borderColor = toHexColor(targetBox.style.borderColor || targetCol.style.borderColor, '#e5e7eb');
    const borderRadius = parseInt(targetBox.style.borderRadius || targetCol.style.borderRadius, 10) || 0;

    // Vertical align
    const vAlign = (targetCol.style.verticalAlign || targetCol.getAttribute('valign') || 'top').toLowerCase();

    container.innerHTML = `
      <!-- Parent Row Navigation & Sibling Column Switcher -->
      <div class="arch-rge-row" style="background-color: #f8fafc; border-bottom: 1px solid #e2e8f0; padding: 10px 14px; gap: 8px;">
        <button type="button" class="arch-btn arch-btn--sm" id="btn-col-select-row" style="font-size: 11px; padding: 4px 8px; display: inline-flex; align-items: center; gap: 4px;">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="15 18 9 12 15 6"></polyline></svg>
          <span>Select Row</span>
        </button>
        <span style="font-size: 11px; font-weight: 600; color: #475569; margin-left: auto;">
          Column ${colNum} of ${allCols.length}${rawWidth ? ` (${rawWidth})` : ''}
        </span>
      </div>

      ${
        allCols.length > 1
          ? `
        <div class="arch-rge-row" style="padding: 8px 14px; border-bottom: 1px solid #f1f5f9;">
          <label class="arch-rge-label" style="font-size: 11px;">Switch column</label>
          <div class="arch-segmented-group grp-col-switcher">
            ${allCols
              .map(
                (_, idx) => `
              <button type="button" class="arch-segmented-btn ${idx === colIndex ? 'is-active' : ''}" data-switch-col="${idx}">
                Col ${idx + 1}
              </button>
            `
              )
              .join('')}
          </div>
        </div>
      `
          : ''
      }

      <!-- Column Background -->
      <div class="arch-rge-row">
        <label class="arch-rge-label">Column background</label>
        ${renderColorPicker('swatch-col-bg', 'txt-col-bg', colBg)}
      </div>

      <!-- Column Padding -->
      <div class="arch-rge-row">
        <label class="arch-rge-label">Column padding</label>
        ${renderStepper('stp-col-pad', colPad, 0, 100, 5)}
      </div>

      <!-- Column Borders -->
      <div class="arch-rge-row">
        <label class="arch-rge-label">Column border</label>
        <label class="arch-toggle-switch">
          <input type="checkbox" id="chk-col-border" ${hasBorder ? 'checked' : ''} />
          <span class="arch-toggle-slider"></span>
        </label>
      </div>

      <div id="col-border-controls" style="display: ${hasBorder ? 'block' : 'none'};">
        <div class="arch-rge-row">
          <label class="arch-rge-label">Border style</label>
          <select class="arch-rge-select" id="sel-col-border-style">
            <option value="solid" ${borderStyle === 'solid' ? 'selected' : ''}>Solid</option>
            <option value="dashed" ${borderStyle === 'dashed' ? 'selected' : ''}>Dashed</option>
            <option value="dotted" ${borderStyle === 'dotted' ? 'selected' : ''}>Dotted</option>
          </select>
        </div>

        <div class="arch-rge-row">
          <label class="arch-rge-label">Border width</label>
          ${renderStepper('stp-col-border-w', borderWidth, 1, 20, 1)}
        </div>

        <div class="arch-rge-row">
          <label class="arch-rge-label">Border color</label>
          ${renderColorPicker('swatch-col-border-col', 'txt-col-border-col', borderColor)}
        </div>

        <div class="arch-rge-row">
          <label class="arch-rge-label">Rounded corners</label>
          ${renderStepper('stp-col-radius', borderRadius, 0, 50, 1)}
        </div>
      </div>

      <!-- Vertical Alignment -->
      <div class="arch-rge-row">
        <label class="arch-rge-label">Vertical align</label>
        <div class="arch-segmented-group grp-col-valign">
          <button type="button" class="arch-segmented-btn ${vAlign === 'top' ? 'is-active' : ''}" data-col-valign="top">Top</button>
          <button type="button" class="arch-segmented-btn ${vAlign === 'middle' ? 'is-active' : ''}" data-col-valign="middle">Middle</button>
          <button type="button" class="arch-segmented-btn ${vAlign === 'bottom' ? 'is-active' : ''}" data-col-valign="bottom">Bottom</button>
        </div>
      </div>
    `;

    // 1. Parent Row navigation
    container.querySelector('#btn-col-select-row')?.addEventListener('click', () => {
      if (enclosingRow && this.events.onSelectElementNode) {
        this.events.onSelectElementNode(enclosingRow);
      } else if (this.events.onSelectParent) {
        this.events.onSelectParent();
      }
    });

    // 2. Sibling Column Switcher
    container.querySelectorAll<HTMLButtonElement>('[data-switch-col]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-switch-col') || '0', 10);
        if (allCols[idx] && this.events.onSelectElementNode) {
          this.events.onSelectElementNode(allCols[idx]);
        }
      });
    });

    // 3. Column Background Color
    bindColorPicker(container, 'swatch-col-bg', 'txt-col-bg', (val, isCommit) => {
      targetCol.style.backgroundColor = val;
      if (targetCol.tagName.toLowerCase() === 'td' || targetCol.tagName.toLowerCase() === 'th') {
        targetCol.setAttribute('bgcolor', val);
      }
      if (innerBox && innerBox.style.backgroundColor) {
        innerBox.style.backgroundColor = val;
      }
      if (isCommit !== false) this.events.onChange();
    });

    // 4. Column Padding
    bindStepper(container, 'stp-col-pad', (val) => {
      const padPx = `${Math.max(0, val)}px`;
      targetBox.style.padding = padPx;
      if (targetBox !== targetCol) {
        targetCol.style.padding = '';
      }
      // Keep smart padding input in sync
      const padAllInp = document.querySelector<HTMLInputElement>('#stp-pad-all');
      if (padAllInp) padAllInp.value = String(Math.max(0, val));
      this.events.onPaddingChange?.(val);
      this.events.onChange();
    });

    // 5. Column Border
    const chkBorder = container.querySelector<HTMLInputElement>('#chk-col-border');
    const borderControls = container.querySelector<HTMLElement>('#col-border-controls');
    const selBorderStyle = container.querySelector<HTMLSelectElement>('#sel-col-border-style');

    const applyBorder = (shouldCommit = true) => {
      if (chkBorder?.checked) {
        const style = selBorderStyle?.value || 'solid';
        const wInp = container.querySelector<HTMLInputElement>('#stp-col-border-w');
        const w = parseInt(wInp?.value || '1', 10) || 1;
        const colInp = container.querySelector<HTMLInputElement>('#txt-col-border-col');
        const col = colInp?.value || '#e5e7eb';
        targetBox.style.border = `${w}px ${style} ${col}`;
      } else {
        targetBox.style.border = 'none';
      }
      if (shouldCommit) {
        this.events.onChange();
      }
    };

    chkBorder?.addEventListener('change', () => {
      if (borderControls) borderControls.style.display = chkBorder.checked ? 'block' : 'none';
      applyBorder(true);
    });

    selBorderStyle?.addEventListener('change', () => {
      if (chkBorder?.checked) applyBorder(true);
    });

    bindStepper(container, 'stp-col-border-w', () => {
      if (chkBorder?.checked) applyBorder(true);
    });

    bindColorPicker(container, 'swatch-col-border-col', 'txt-col-border-col', (_val, isCommit) => {
      if (chkBorder?.checked) applyBorder(isCommit !== false);
    });

    bindStepper(container, 'stp-col-radius', (val) => {
      targetBox.style.borderRadius = `${val}px`;
      this.events.onChange();
    });

    // 6. Vertical Alignment
    const vAlignBtns = container.querySelectorAll<HTMLButtonElement>('.grp-col-valign button');
    vAlignBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-col-valign') || 'top';
        vAlignBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
        targetCol.style.verticalAlign = val;
        targetCol.setAttribute('valign', val);
        this.events.onChange();
      });
    });
  }
}
