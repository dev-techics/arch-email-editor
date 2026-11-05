/**
 * Document Inspector Submodule
 * Global email settings: canvas width, alignment, background color,
 * content area background, typography defaults, and preheader metadata.
 */

import { EmailDocument } from '../../types';
import {
  toHexColor,
  renderStepper,
  bindStepper,
  renderColorPicker,
  bindColorPicker
} from './InspectorControls';

export interface DocumentInspectorEvents {
  onChange: (isDocumentSetting?: boolean) => void;
  getIframe?: () => HTMLIFrameElement | null;
}

export class DocumentInspector {
  private element: HTMLElement;
  private events: DocumentInspectorEvents;
  private docAccordionOpen: Record<string, boolean> = {
    'design-settings': true,
    'typography-settings': false,
    'metadata': false
  };

  constructor(element: HTMLElement, events: DocumentInspectorEvents) {
    this.element = element;
    this.events = events;
  }

  public renderDocumentSettings(doc: EmailDocument): void {
    const contentAlign = doc.settings.contentAlign || 'center';
    const contentBg = toHexColor(doc.settings.contentBackgroundColor, '#ffffff');
    const docBg = toHexColor(doc.settings.backgroundColor, '#f4f4f7');
    const textColor = toHexColor(doc.settings.textColor, '#334155');
    const linkColor = toHexColor(doc.settings.linkColor, '#7747ff');
    const fontWeight = doc.settings.fontWeight || 'normal';
    const lineHeight = doc.settings.lineHeight || '1.5';
    const letterSpacing = parseInt(doc.settings.letterSpacing || '0', 10) || 0;
    const preheader = doc.settings.preheader || '';
    const widthNum = parseInt(doc.settings.contentWidth, 10) || 600;
    const defaultFont = doc.settings.fontFamily || 'Arial, sans-serif';

    const isDesignOpen = this.docAccordionOpen['design-settings'] !== false;
    const isTypoOpen = this.docAccordionOpen['typography-settings'] !== false;
    const isMetaOpen = this.docAccordionOpen['metadata'] !== false;

    this.element.innerHTML = `
      <div class="arch-prop-header">
        <div class="arch-prop-title">DOCUMENT SETTINGS</div>
        <div class="arch-prop-actions">
          <span style="font-size: 10px; padding: 2px 8px; background: #ede9fe; color: #7747ff; border-radius: 12px; font-weight: 700; letter-spacing: 0.04em;">
            GLOBAL
          </span>
        </div>
      </div>

      <div class="arch-accordion">
        <!-- Accordion 1: General Canvas Styles -->
        <div class="arch-accordion-header" data-toggle="design-settings">
          <span>EMAIL CANVAS</span>
          <span class="arch-accordion-arrow">${isDesignOpen ? '▲' : '▼'}</span>
        </div>
        <div class="arch-accordion-body ${isDesignOpen ? '' : 'is-hidden'}" id="sec-design-settings" style="padding: 0; gap: 0;">
          <!-- Content Area Width -->
          <div class="arch-rge-row">
            <label class="arch-rge-label">Content area width</label>
            <div style="display: flex; align-items: center; gap: 6px;">
              ${renderStepper('stp-doc-width', widthNum, 320, 1200, 10)}
              <span class="arch-slider-badge" id="val-doc-width" style="display: none;">${doc.settings.contentWidth}</span>
            </div>
            <input type="range" class="arch-range" id="inp-doc-width-range" min="480" max="900" step="10" value="${Math.min(900, Math.max(480, widthNum))}" style="display: none;" />
            <input type="text" class="arch-input" id="inp-doc-width" value="${doc.settings.contentWidth}" style="display: none;" />
          </div>

          <!-- Content Area Alignment -->
          <div class="arch-rge-row">
            <label class="arch-rge-label">Content alignment</label>
            <div class="arch-segmented-group" id="grp-doc-align">
              <button type="button" class="arch-segmented-icon-btn ${contentAlign === 'left' ? 'is-active' : ''}" data-align="left" title="Align Left">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="17" y1="10" x2="3" y2="10"/><line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="14" x2="3" y2="14"/><line x1="17" y1="18" x2="3" y2="18"/></svg>
              </button>
              <button type="button" class="arch-segmented-icon-btn ${contentAlign === 'center' ? 'is-active' : ''}" data-align="center" title="Align Center">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="10" x2="6" y2="10"/><line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="14" x2="3" y2="14"/><line x1="18" y1="18" x2="6" y2="18"/></svg>
              </button>
            </div>
            <select class="arch-select" id="inp-doc-align" style="display: none;">
              <option value="left" ${contentAlign === 'left' ? 'selected' : ''}>Left</option>
              <option value="center" ${contentAlign === 'center' ? 'selected' : ''}>Center</option>
            </select>
          </div>

          <!-- Background Color -->
          <div class="arch-rge-row">
            <label class="arch-rge-label">Background color</label>
            ${renderColorPicker('inp-doc-bg', 'txt-doc-bg', docBg)}
          </div>

          <!-- Content Area Background Color -->
          <div class="arch-rge-row">
            <label class="arch-rge-label">Content area background</label>
            ${renderColorPicker('inp-doc-content-bg', 'txt-doc-content-bg', contentBg)}
          </div>

          <!-- Background Image Switch -->
          <div class="arch-rge-row">
            <label class="arch-rge-label">Background image</label>
            <label class="arch-toggle-switch">
              <input type="checkbox" id="chk-doc-bg-img" />
              <span class="arch-toggle-slider"></span>
            </label>
          </div>
          <div class="arch-rge-row" id="row-doc-bg-url" style="display: none;">
            <label class="arch-rge-label">Image URL</label>
            <div class="arch-url-group" style="width: 160px;">
              <input type="text" class="arch-input" id="inp-doc-bg-url" placeholder="https://..." style="height: 100%; border: none; font-size: 12px; width: 100%;" />
            </div>
          </div>
        </div>

        <!-- Accordion 2: Typography Settings -->
        <div class="arch-accordion-header" data-toggle="typography-settings">
          <span>DEFAULT TYPOGRAPHY</span>
          <span class="arch-accordion-arrow">${isTypoOpen ? '▲' : '▼'}</span>
        </div>
        <div class="arch-accordion-body ${isTypoOpen ? '' : 'is-hidden'}" id="sec-typography-settings" style="padding: 0; gap: 0;">
          <!-- Default Font Family -->
          <div class="arch-rge-row">
            <label class="arch-rge-label">Font family</label>
            <select class="arch-rge-select" id="inp-doc-font">
              <option value="Arial, sans-serif" ${defaultFont.includes('Arial') ? 'selected' : ''}>Arial</option>
              <option value="Helvetica, Arial, sans-serif" ${defaultFont.includes('Helvetica') ? 'selected' : ''}>Helvetica</option>
              <option value="Georgia, serif" ${defaultFont.includes('Georgia') ? 'selected' : ''}>Georgia</option>
              <option value="'Lucida Sans Unicode', sans-serif" ${defaultFont.includes('Lucida Sans') ? 'selected' : ''}>Lucida Sans</option>
              <option value="Tahoma, sans-serif" ${defaultFont.includes('Tahoma') ? 'selected' : ''}>Tahoma</option>
              <option value="'Times New Roman', Times, serif" ${defaultFont.includes('Times New Roman') ? 'selected' : ''}>Times New Roman</option>
              <option value="'Trebuchet MS', sans-serif" ${defaultFont.includes('Trebuchet MS') ? 'selected' : ''}>Trebuchet MS</option>
              <option value="Verdana, sans-serif" ${defaultFont.includes('Verdana') ? 'selected' : ''}>Verdana</option>
              <option value="system-ui, -apple-system, sans-serif" ${defaultFont.includes('system-ui') ? 'selected' : ''}>System Sans</option>
            </select>
          </div>

          <!-- Font Weight -->
          <div class="arch-rge-row">
            <label class="arch-rge-label">Font weight</label>
            <select class="arch-rge-select" id="sel-doc-weight">
              <option value="normal" ${fontWeight === 'normal' || fontWeight === '400' ? 'selected' : ''}>Regular</option>
              <option value="600" ${fontWeight === '600' ? 'selected' : ''}>Semi Bold</option>
              <option value="bold" ${fontWeight === 'bold' || fontWeight === '700' ? 'selected' : ''}>Bold</option>
              <option value="300" ${fontWeight === '300' ? 'selected' : ''}>Light</option>
            </select>
          </div>

          <!-- Default Text Color -->
          <div class="arch-rge-row">
            <label class="arch-rge-label">Text color</label>
            ${renderColorPicker('inp-doc-text-color', 'txt-doc-text-color', textColor)}
          </div>

          <!-- Link Color -->
          <div class="arch-rge-row">
            <label class="arch-rge-label">Link color</label>
            ${renderColorPicker('inp-doc-link-color', 'txt-doc-link-color', linkColor)}
          </div>

          <!-- Line Height -->
          <div class="arch-rge-row">
            <label class="arch-rge-label">Line height</label>
            <select class="arch-rge-select" id="sel-doc-lh">
              <option value="1.1" ${lineHeight === '1.1' ? 'selected' : ''}>≡ 1.1</option>
              <option value="1.2" ${lineHeight === '1.2' ? 'selected' : ''}>≡ 1.2</option>
              <option value="1.3" ${lineHeight === '1.3' ? 'selected' : ''}>≡ 1.3</option>
              <option value="1.4" ${lineHeight === '1.4' ? 'selected' : ''}>≡ 1.4</option>
              <option value="1.5" ${lineHeight === '1.5' ? 'selected' : ''}>≡ 1.5</option>
              <option value="1.7" ${lineHeight === '1.7' ? 'selected' : ''}>≡ 1.7</option>
              <option value="2.0" ${lineHeight === '2.0' ? 'selected' : ''}>≡ 2.0</option>
            </select>
          </div>

          <!-- Letter Spacing -->
          <div class="arch-rge-row">
            <label class="arch-rge-label">Letter spacing</label>
            ${renderStepper('stp-doc-spacing', letterSpacing, -2, 10, 1)}
          </div>
        </div>

        <!-- Accordion 3: METADATA -->
        <div class="arch-accordion-header" data-toggle="metadata">
          <span>EMAIL METADATA</span>
          <span class="arch-accordion-arrow">${isMetaOpen ? '▲' : '▼'}</span>
        </div>
        <div class="arch-accordion-body ${isMetaOpen ? '' : 'is-hidden'}" id="sec-metadata" style="padding: 0; gap: 0;">
          <div class="arch-rge-row" style="flex-direction: column; align-items: stretch; gap: 8px; min-height: auto; padding: 14px 18px;">
            <label class="arch-rge-label" style="font-weight: 500;">Preheader (Preview Text)</label>
            <input type="text" class="arch-input" id="inp-doc-preheader" placeholder="Inbox summary snippet..." value="${preheader}" style="width: 100%; box-sizing: border-box;" />
            <span style="font-size: 11px; color: #9ca3af; line-height: 1.3;">
              Summary text shown next to the subject line in subscribers' inbox previews.
            </span>
          </div>
          <div class="arch-rge-row">
            <label class="arch-rge-label">Language</label>
            <select class="arch-rge-select" id="sel-doc-lang">
              <option value="en">English (en)</option>
              <option value="es">Spanish (es)</option>
              <option value="fr">French (fr)</option>
              <option value="de">German (de)</option>
              <option value="it">Italian (it)</option>
              <option value="pt">Portuguese (pt)</option>
            </select>
          </div>
        </div>
      </div>
    `;

    // 1. Content Area Width (Stepper + Range Slider + Hidden Input Sync)
    const rangeInp = this.element.querySelector<HTMLInputElement>('#inp-doc-width-range');
    const badge = this.element.querySelector<HTMLElement>('#val-doc-width');
    const widthInp = this.element.querySelector<HTMLInputElement>('#inp-doc-width');
    const stpInp = this.element.querySelector<HTMLInputElement>('#stp-doc-width');

    const setWidth = (num: number) => {
      const clamped = Math.max(320, Math.min(1200, num));
      const strVal = `${clamped}px`;
      const prevWidth = parseInt(doc.settings.contentWidth, 10) || 600;
      if (widthInp) widthInp.value = strVal;
      if (badge) badge.textContent = strVal;
      if (rangeInp) rangeInp.value = String(Math.min(900, Math.max(480, clamped)));
      if (stpInp) stpInp.value = String(clamped);
      doc.settings.contentWidth = strVal;

      const ifr = this.element.ownerDocument.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
      const ifrDoc = ifr?.contentDocument;
      if (ifrDoc?.body) {
        const prevWidthStr = String(prevWidth);
        const prevWidthPx = `${prevWidth}px`;

        // 1. Update all table.row-content elements (modular section rows)
        const rowContentTables = ifrDoc.body.querySelectorAll<HTMLElement>('table.row-content');
        rowContentTables.forEach((tbl) => {
          tbl.style.width = strVal;
          tbl.setAttribute('width', String(clamped));
          if (tbl.style.maxWidth) {
            tbl.style.maxWidth = strVal;
          }
        });

        // 2. Update container tables (BeeFree, Stripo, starter, and custom templates)
        const containerTables = ifrDoc.body.querySelectorAll<HTMLElement>(
          'table.email-container, table.content-table, table.main-container, table.container, table.content, table.email-content, table.layout-container, table.wrapper-inner'
        );
        containerTables.forEach((tbl) => {
          tbl.setAttribute('width', String(clamped));
          if (tbl.style.maxWidth) {
            tbl.style.maxWidth = strVal;
          }
          if (tbl.style.width && !tbl.style.width.includes('%')) {
            tbl.style.width = strVal;
          }
        });

        // 3. Update tables explicitly matching prevWidth
        const matchedTables = ifrDoc.body.querySelectorAll<HTMLElement>(
          `table[width="${prevWidthStr}"], table[width="${prevWidthPx}"]`
        );
        matchedTables.forEach((tbl) => {
          tbl.setAttribute('width', String(clamped));
          if (tbl.style.maxWidth === prevWidthPx || tbl.style.maxWidth) {
            tbl.style.maxWidth = strVal;
          }
          if (tbl.style.width && !tbl.style.width.includes('%')) {
            tbl.style.width = strVal;
          }
        });

        // 4. Update elements with explicit inline max-width matching prevWidthPx or width matching prevWidth
        ifrDoc.body.querySelectorAll<HTMLElement>('*').forEach((el) => {
          const isCol = el.classList.contains('column') || el.tagName.toLowerCase() === 'td';
          if (el.style.maxWidth === prevWidthPx) {
            el.style.maxWidth = strVal;
          }
          if (!isCol) {
            if (el.style.width === prevWidthPx) {
              el.style.width = strVal;
            }
            if (el.getAttribute('width') === prevWidthStr) {
              el.setAttribute('width', String(clamped));
            }
          }
        });

        // 5. Update Outlook MSO conditional comments
        const walker = ifrDoc.createTreeWalker(ifrDoc, NodeFilter.SHOW_COMMENT, null);
        let commentNode: Comment | null;
        while ((commentNode = walker.nextNode() as Comment | null)) {
          if (
            commentNode.nodeValue &&
            (commentNode.nodeValue.includes(`width="${prevWidthStr}"`) ||
              commentNode.nodeValue.includes(`width: ${prevWidthPx}`) ||
              commentNode.nodeValue.includes(`width="${prevWidth}"`))
          ) {
            commentNode.nodeValue = commentNode.nodeValue
              .replace(new RegExp(`width=["']?${prevWidthStr}["']?`, 'g'), `width="${clamped}"`)
              .replace(new RegExp(`width:\\s*${prevWidthStr}px`, 'g'), `width: ${clamped}px`);
          }
        }
      }

      this.events.onChange(true);
    };

    bindStepper(this.element, 'stp-doc-width', (val) => {
      setWidth(val);
    });

    rangeInp?.addEventListener('input', (e) => {
      const num = parseInt((e.target as HTMLInputElement).value, 10);
      setWidth(num);
    });

    widthInp?.addEventListener('change', (e) => {
      const val = (e.target as HTMLInputElement).value;
      const parsed = parseInt(val, 10);
      if (!isNaN(parsed)) {
        setWidth(parsed);
      }
    });

    // 2. Alignment Toggle Group Sync (Icon Buttons + Select + Doc Settings)
    const alignSel = this.element.querySelector<HTMLSelectElement>('#inp-doc-align');
    const alignBtns = this.element.querySelectorAll<HTMLButtonElement>('#grp-doc-align [data-align]');

    const setAlign = (val: 'left' | 'center') => {
      doc.settings.contentAlign = val;
      const ifr = this.element.ownerDocument.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
      const ifrDoc = ifr?.contentDocument;
      if (ifrDoc?.body) {
        const marginVal = val === 'center' ? '0 auto' : '0';
        const tables = ifrDoc.body.querySelectorAll<HTMLElement>(
          'table.row-content, table.email-container, table.content-table, table.main-container, table.container'
        );
        tables.forEach((tbl) => {
          tbl.setAttribute('align', val);
          tbl.style.margin = marginVal;
        });

        const wrapperTds = ifrDoc.body.querySelectorAll<HTMLElement>('td.content-cell, td.email-cell');
        wrapperTds.forEach((td) => {
          td.setAttribute('align', val);
          td.style.textAlign = val;
        });
      }
      this.events.onChange(true);
    };

    alignBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-align') as 'left' | 'center';
        alignBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
        if (alignSel) alignSel.value = val;
        setAlign(val);
      });
    });

    alignSel?.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value as 'left' | 'center';
      alignBtns.forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-align') === val));
      setAlign(val);
    });

    // 3. Background Color Sync
    bindColorPicker(this.element, 'inp-doc-bg', 'txt-doc-bg', (val, isCommit) => {
      doc.settings.backgroundColor = val;
      const ifr = this.element.ownerDocument.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
      const ifrDoc = ifr?.contentDocument;
      if (ifrDoc?.body) {
        ifrDoc.body.style.backgroundColor = val;
        const wrappers = ifrDoc.body.querySelectorAll<HTMLElement>('table.email-body, table.wrapper, table[width="100%"]');
        wrappers.forEach((w) => {
          w.style.backgroundColor = val;
          w.setAttribute('bgcolor', val);
        });
      }
      if (isCommit !== false) {
        this.events.onChange(true);
      }
    });

    // 4. Content Area Background Color Sync
    bindColorPicker(this.element, 'inp-doc-content-bg', 'txt-doc-content-bg', (val, isCommit) => {
      doc.settings.contentBackgroundColor = val;
      const ifr = this.element.ownerDocument.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
      const ifrDoc = ifr?.contentDocument;
      if (ifrDoc?.body) {
        const currWidth = parseInt(doc.settings.contentWidth, 10) || 600;
        const contentTables = ifrDoc.body.querySelectorAll<HTMLElement>(
          `table.email-container, table.content-table, table.row-content, table[width="${currWidth}"], table[width="600"]`
        );
        contentTables.forEach((tbl) => {
          tbl.style.backgroundColor = val;
          tbl.setAttribute('bgcolor', val);
        });
      }
      if (isCommit !== false) {
        this.events.onChange(true);
      }
    });

    // 5. Background Image Toggle Switch
    const bgImgChk = this.element.querySelector<HTMLInputElement>('#chk-doc-bg-img');
    const bgImgRow = this.element.querySelector<HTMLElement>('#row-doc-bg-url');
    bgImgChk?.addEventListener('change', () => {
      if (bgImgRow) {
        bgImgRow.style.display = bgImgChk.checked ? 'flex' : 'none';
      }
    });

    // 6. Default Font Family
    const fontSel = this.element.querySelector<HTMLSelectElement>('#inp-doc-font');
    fontSel?.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value;
      doc.settings.fontFamily = val;
      const ifr = this.element.ownerDocument.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
      const ifrDoc = ifr?.contentDocument;
      if (ifrDoc?.body) {
        ifrDoc.body.style.fontFamily = val;
      }
      this.events.onChange(true);
    });

    // 7. Font Weight Sync
    const weightSel = this.element.querySelector<HTMLSelectElement>('#sel-doc-weight');
    weightSel?.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value;
      doc.settings.fontWeight = val;
      const ifr = this.element.ownerDocument.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
      const ifrDoc = ifr?.contentDocument;
      if (ifrDoc?.body) {
        ifrDoc.body.style.fontWeight = val;
      }
      this.events.onChange(true);
    });

    // 8. Text Color Sync
    bindColorPicker(this.element, 'inp-doc-text-color', 'txt-doc-text-color', (val, isCommit) => {
      doc.settings.textColor = val;
      const ifr = this.element.ownerDocument.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
      const ifrDoc = ifr?.contentDocument;
      if (ifrDoc?.body) {
        ifrDoc.body.style.color = val;
      }
      if (isCommit !== false) {
        this.events.onChange(true);
      }
    });

    // 9. Link Color Sync
    bindColorPicker(this.element, 'inp-doc-link-color', 'txt-doc-link-color', (val, isCommit) => {
      doc.settings.linkColor = val;
      const ifr = this.element.ownerDocument.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
      const ifrDoc = ifr?.contentDocument;
      if (ifrDoc?.body) {
        ifrDoc.body.querySelectorAll<HTMLElement>('a').forEach((a) => {
          a.style.color = val;
        });
        let linkStyleTag = ifrDoc.getElementById('arch-doc-link-style');
        if (!linkStyleTag) {
          linkStyleTag = ifrDoc.createElement('style');
          linkStyleTag.id = 'arch-doc-link-style';
          ifrDoc.head.appendChild(linkStyleTag);
        }
        linkStyleTag.textContent = `a { color: ${val} !important; }`;
      }
      if (isCommit !== false) {
        this.events.onChange(true);
      }
    });

    // 10. Line Height Sync
    const lhSel = this.element.querySelector<HTMLSelectElement>('#sel-doc-lh');
    lhSel?.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value;
      doc.settings.lineHeight = val;
      const ifr = this.element.ownerDocument.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
      const ifrDoc = ifr?.contentDocument;
      if (ifrDoc?.body) {
        ifrDoc.body.style.lineHeight = val;
      }
      this.events.onChange(true);
    });

    // 11. Letter Spacing Sync
    bindStepper(this.element, 'stp-doc-spacing', (val) => {
      const spacingVal = `${val}px`;
      doc.settings.letterSpacing = spacingVal;
      const ifr = this.element.ownerDocument.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
      const ifrDoc = ifr?.contentDocument;
      if (ifrDoc?.body) {
        ifrDoc.body.style.letterSpacing = spacingVal;
      }
      this.events.onChange(true);
    });

    // 12. Preheader Input
    const preheaderInp = this.element.querySelector<HTMLInputElement>('#inp-doc-preheader');
    preheaderInp?.addEventListener('input', (e) => {
      doc.settings.preheader = (e.target as HTMLInputElement).value;
      const ifr = this.events.getIframe?.();
      const ifrDoc = ifr?.contentDocument;
      if (ifrDoc) {
        let preEl = ifrDoc.querySelector<HTMLElement>('#arch-doc-preheader');
        if (!preEl) {
          preEl = ifrDoc.createElement('div');
          preEl.id = 'arch-doc-preheader';
          preEl.style.cssText = 'display:none;font-size:1px;color:#333333;line-height:1px;max-height:0px;max-width:0px;opacity:0;overflow:hidden;';
          ifrDoc.body?.prepend(preEl);
        }
        preEl.textContent = doc.settings.preheader || '';
      }
      this.events.onChange(true);
    });

    // 13. Accordion Collapsible Toggles with persistent open/close memory
    this.element.querySelectorAll<HTMLElement>('.arch-accordion-header[data-toggle]').forEach((header) => {
      header.addEventListener('click', () => {
        const targetId = header.getAttribute('data-toggle');
        if (!targetId) return;
        const body = this.element.querySelector<HTMLElement>(`#sec-${targetId}`);
        const arrow = header.querySelector<HTMLElement>('.arch-accordion-arrow');
        if (body) {
          const isHidden = body.classList.toggle('is-hidden');
          this.docAccordionOpen[targetId] = !isHidden;
          if (arrow) arrow.textContent = isHidden ? '▼' : '▲';
        }
      });
    });
  }
}
