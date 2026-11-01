import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { ArchEmailEditor } from '../src/editor';

describe('UI Customization: Topbar Buttons & Canvas Selection HUD', () => {
  let container: HTMLDivElement;
  let editor: ArchEmailEditor;

  beforeEach(() => {
    container = document.createElement('div');
    container.id = 'editor-test-container';
    document.body.appendChild(container);
    editor = new ArchEmailEditor(container);
  });

  afterEach(() => {
    editor.destroy();
    container.remove();
  });

  it('renders topbar right-side action buttons with required action classes and modern styling', () => {
    const actionsContainer = container.querySelector('.arch-editor__actions');
    expect(actionsContainer).not.toBeNull();

    const importBtn = actionsContainer?.querySelector('.arch-btn--import-html');
    const exportJsonBtn = actionsContainer?.querySelector('.arch-btn--export-json');
    const exportHtmlBtn = actionsContainer?.querySelector('.arch-btn--export-html');
    const clearBtn = actionsContainer?.querySelector('.arch-btn--clear');

    expect(importBtn).not.toBeNull();
    expect(exportJsonBtn).not.toBeNull();
    expect(exportHtmlBtn).not.toBeNull();
    expect(clearBtn).not.toBeNull();

    // Verify CSS rule in stylesheet specifies modern styling for topbar buttons
    const cssContent = readFileSync(resolve(__dirname, '../dist/arch-email-editor.css'), 'utf-8');
    expect(cssContent).toContain('.arch-editor .arch-editor__actions .arch-btn');
    expect(cssContent).toContain('.arch-editor .arch-editor__actions .arch-btn--primary');
  });

  it('shows a border and bottom-right action bar with component, delete, copy when an item is clicked', () => {
    const iframe = container.querySelector<HTMLIFrameElement>('.arch-canvas-iframe');
    expect(iframe).not.toBeNull();

    const ifrDoc = iframe?.contentDocument || iframe?.contentWindow?.document;
    expect(ifrDoc).toBeDefined();

    // Find a content element inside the iframe canvas (h1, p, img, or a)
    const targetBlock = ifrDoc?.querySelector<HTMLElement>('h1, h2, h3, p, img, a') || ifrDoc?.body?.querySelector<HTMLElement>('td');
    expect(targetBlock).not.toBeNull();

    // Click to select the item
    targetBlock?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    // Selected item must receive the border class
    const selectedEl = ifrDoc?.querySelector('.arch-selected-element');
    expect(selectedEl).not.toBeNull();

    // Overlay must render the bottom-left action bar with 3 options: comment, delete, copy
    const bottomActions = container.querySelector<HTMLElement>('.arch-rge-bottom-actions');
    expect(bottomActions).not.toBeNull();

    const componentBtn = bottomActions?.querySelector('.btn-rge-component');
    const deleteBtn = bottomActions?.querySelector('.btn-rge-del');
    const copyBtn = bottomActions?.querySelector('.btn-rge-dup');

    expect(componentBtn).not.toBeNull();
    expect(componentBtn?.getAttribute('title')).toBe('Component');
    expect(deleteBtn).not.toBeNull();
    expect(copyBtn).not.toBeNull();

    // All 3 icons must have white stroke
    const svgs = bottomActions?.querySelectorAll('svg') || [];
    expect(svgs.length).toBe(3);
    svgs.forEach((svg) => {
      expect(svg.getAttribute('stroke')).toBe('#ffffff');
    });

    // Verify CSS rule in stylesheet specifies white svg stroke/color for bottom actions
    const cssContent = readFileSync(resolve(__dirname, '../dist/arch-email-editor.css'), 'utf-8');
    expect(cssContent).toContain('.arch-rge-action-btn svg');
  });
  it('opens component sidepanel with preview and name input when component action is clicked', () => {
    const iframe = container.querySelector<HTMLIFrameElement>('.arch-canvas-iframe');
    const ifrDoc = iframe?.contentDocument || iframe?.contentWindow?.document;
    const targetBlock = ifrDoc?.querySelector<HTMLElement>('h1, h2, h3, p, img, a') || ifrDoc?.body?.querySelector<HTMLElement>('td');

    targetBlock?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    const bottomActions = container.querySelector<HTMLElement>('.arch-rge-bottom-actions');
    const componentBtn = bottomActions?.querySelector<HTMLButtonElement>('.btn-rge-component');
    expect(componentBtn).not.toBeNull();

    // Click the Component action button
    componentBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    // Assert sidepanel opened
    const sidepanel = container.querySelector<HTMLElement>('.arch-component-sidepanel');
    expect(sidepanel).not.toBeNull();

    // Verify preview iframe exists and contains the component HTML
    const previewIframe = sidepanel?.querySelector<HTMLIFrameElement>('#arch-component-preview-iframe');
    expect(previewIframe).not.toBeNull();
    const iframeBody = previewIframe?.contentDocument?.body?.innerHTML || '';
    expect(iframeBody.length).toBeGreaterThan(0);

    // Verify name input exists directly below preview in body
    const nameInput = sidepanel?.querySelector<HTMLInputElement>('.arch-component-body #inp-component-name');
    expect(nameInput).not.toBeNull();
    expect(nameInput?.value.length).toBeGreaterThan(0);

    // Verify close button dismisses sidepanel
    const closeBtn = sidepanel?.querySelector<HTMLButtonElement>('#btn-component-close');
    expect(closeBtn).not.toBeNull();
    closeBtn?.click();

    expect(sidepanel?.classList.contains('is-open')).toBe(false);
  });

  it('hides default action buttons when configured via actions or show* options', () => {
    const customContainer = document.createElement('div');
    document.body.appendChild(customContainer);

    const customEditor = new ArchEmailEditor(customContainer, {
      actions: {
        importHtml: false,
        exportJson: false,
        exportHtml: false,
        clear: false
      }
    });

    const actionsContainer = customContainer.querySelector('.arch-editor__actions');
    expect(actionsContainer).not.toBeNull();
    expect(actionsContainer?.querySelector('.arch-btn--import-html')).toBeNull();
    expect(actionsContainer?.querySelector('.arch-btn--export-json')).toBeNull();
    expect(actionsContainer?.querySelector('.arch-btn--export-html')).toBeNull();
    expect(actionsContainer?.querySelector('.arch-btn--clear')).toBeNull();

    // Test runtime toggling via setActions
    customEditor.setActions({ importHtml: true, clear: true });
    expect(customContainer.querySelector('.arch-btn--import-html')).not.toBeNull();
    expect(customContainer.querySelector('.arch-btn--clear')).not.toBeNull();
    expect(customContainer.querySelector('.arch-btn--export-json')).toBeNull();

    customEditor.destroy();
    customContainer.remove();
  });

  it('renders unified Export split dropdown button and toggles menu on click', () => {
    const exportDropdown = container.querySelector<HTMLElement>('.arch-export-dropdown');
    expect(exportDropdown).not.toBeNull();

    const mainBtn = exportDropdown?.querySelector<HTMLButtonElement>('.arch-export-main-btn');
    const triggerBtn = exportDropdown?.querySelector<HTMLButtonElement>('.arch-export-trigger-btn');
    const exportMenu = exportDropdown?.querySelector<HTMLElement>('.arch-export-menu');

    expect(mainBtn).not.toBeNull();
    expect(triggerBtn).not.toBeNull();
    expect(exportMenu).not.toBeNull();
    expect(exportMenu?.classList.contains('is-open')).toBe(false);

    // 1. Click main button toggles dropdown
    mainBtn?.click();
    expect(exportMenu?.classList.contains('is-open')).toBe(true);
    expect(triggerBtn?.classList.contains('is-active')).toBe(true);

    // 2. Click trigger button toggles dropdown closed
    triggerBtn?.click();
    expect(exportMenu?.classList.contains('is-open')).toBe(false);
    expect(triggerBtn?.classList.contains('is-active')).toBe(false);

    // 3. Open dropdown and click outside closes it
    mainBtn?.click();
    expect(exportMenu?.classList.contains('is-open')).toBe(true);
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(exportMenu?.classList.contains('is-open')).toBe(false);

    // 4. Dropdown options for Export HTML and Export JSON exist
    const htmlItem = exportMenu?.querySelector<HTMLButtonElement>('.arch-btn--export-html');
    const jsonItem = exportMenu?.querySelector<HTMLButtonElement>('.arch-btn--export-json');
    expect(htmlItem).not.toBeNull();
    expect(jsonItem).not.toBeNull();
    expect(htmlItem?.textContent?.trim()).toBe('Export HTML');
    expect(jsonItem?.textContent?.trim()).toBe('Export JSON');

    // 5. Clicking an option closes dropdown
    mainBtn?.click();
    expect(exportMenu?.classList.contains('is-open')).toBe(true);
    htmlItem?.click();
    expect(exportMenu?.classList.contains('is-open')).toBe(false);
  });

  it('opens slide-in Import sidepanel on Import button click with drag-drop and code paste', () => {
    const importBtn = container.querySelector<HTMLButtonElement>('.arch-btn--import-html');
    expect(importBtn).not.toBeNull();
    expect(importBtn?.textContent?.trim()).toBe('Import');

    // 1. Click Import button to open sidepanel
    importBtn?.click();

    const importPanel = container.querySelector<HTMLElement>('.arch-import-sidepanel');
    expect(importPanel).not.toBeNull();
    expect(importPanel?.classList.contains('is-open')).toBe(true);

    // 2. Check header, dropzone, and paste textarea
    const title = importPanel?.querySelector('.arch-prop-title');
    const dropzone = importPanel?.querySelector('.arch-import-dropzone');
    const textarea = importPanel?.querySelector<HTMLTextAreaElement>('#arch-import-textarea');
    const submitBtn = importPanel?.querySelector<HTMLButtonElement>('#btn-import-submit');
    const closeBtn = importPanel?.querySelector<HTMLButtonElement>('#btn-import-close');

    expect(title?.textContent).toBe('Import Template');
    expect(dropzone).not.toBeNull();
    expect(textarea).not.toBeNull();
    expect(submitBtn).not.toBeNull();

    // 3. Test pasting and importing valid HTML
    if (textarea && submitBtn) {
      textarea.value = '<table id="imported-test-table"><tr><td>Imported Content</td></tr></table>';
      submitBtn.click();
    }

    expect(editor.getHTML()).toContain('imported-test-table');

    // 4. Test close button closes panel
    importBtn?.click();
    expect(importPanel?.classList.contains('is-open')).toBe(true);
    closeBtn?.click();
    expect(importPanel?.classList.contains('is-open')).toBe(false);
  });

  it('renders image preview box and removes replace/effects buttons when image is selected', () => {
    const iframe = container.querySelector<HTMLIFrameElement>('.arch-canvas-iframe');
    const ifrDoc = iframe?.contentDocument || iframe?.contentWindow?.document;
    expect(ifrDoc).toBeDefined();

    // Find or create an img element inside iframe
    let imgEl = ifrDoc?.querySelector<HTMLImageElement>('img');
    if (!imgEl && ifrDoc?.body) {
      imgEl = ifrDoc.createElement('img');
      imgEl.src = 'https://example.com/sample.png';
      imgEl.alt = 'Sample image';
      ifrDoc.body.appendChild(imgEl);
    }

    expect(imgEl).not.toBeNull();
    imgEl?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    // Verify replace and apply effects buttons are completely removed
    const replaceBtn = container.querySelector('#btn-img-replace');
    const effectsBtn = container.querySelector('#btn-img-effects');
    expect(replaceBtn).toBeNull();
    expect(effectsBtn).toBeNull();

    // Verify image preview box is rendered
    const previewBox = container.querySelector('#arch-img-preview-box');
    expect(previewBox).not.toBeNull();

    const previewTag = container.querySelector<HTMLImageElement>('#arch-img-preview-tag');
    expect(previewTag).not.toBeNull();
    expect(container.querySelector('#inp-img-alt')?.closest('.arch-form-group')?.getAttribute('style') || '').toContain('padding: 12px 18px 12px');
    expect(container.querySelector('#inp-img-link')?.closest('.arch-form-group')?.getAttribute('style') || '').toContain('padding: 12px 18px 12px');

    // Changing the URL input updates the preview image
    const srcInput = container.querySelector<HTMLInputElement>('#inp-img-src');
    expect(srcInput).not.toBeNull();

    if (srcInput && previewTag) {
      srcInput.value = 'https://example.com/new-photo.jpg';
      srcInput.dispatchEvent(new Event('input'));
      expect(previewTag.src).toBe('https://example.com/new-photo.jpg');
    }

    // Verify upload notice is hidden initially and appears on upload option click
    const uploadOpt = container.querySelector<HTMLButtonElement>('#opt-img-upload');
    const notice = container.querySelector<HTMLElement>('#arch-img-upload-notice');
    expect(notice).not.toBeNull();
    expect(notice?.classList.contains('is-visible')).toBe(false);

    // Clicking upload option when upload is not setup triggers the warning notice
    uploadOpt?.click();
    expect(notice?.classList.contains('is-visible')).toBe(true);
    expect(notice?.textContent).toContain('Upload is not setup yet, check documentation.');

    // Clicking browse media when no assets sources added shows empty state design
    const browseOpt = container.querySelector<HTMLButtonElement>('#opt-img-browse');
    browseOpt?.click();

    const assetsPanel = container.querySelector('.arch-assets-sidepanel');
    expect(assetsPanel).not.toBeNull();

    const emptyState = assetsPanel?.querySelector('#arch-assets-empty-state');
    expect(emptyState).not.toBeNull();
    expect(emptyState?.textContent).toContain('No assets available');

    // Test functional Remove button
    const removeBtn = container.querySelector<HTMLButtonElement>('#btn-img-remove');
    expect(removeBtn).not.toBeNull();
    removeBtn?.click();
    expect(container.querySelector<HTMLInputElement>('#inp-img-src')?.value).toBe('');
    expect(container.querySelector('#arch-img-preview-box')?.classList.contains('is-empty')).toBe(true);

    // Test functional Crop button
    const curSrcInput = container.querySelector<HTMLInputElement>('#inp-img-src');
    if (curSrcInput) {
      curSrcInput.value = 'https://example.com/test-crop.jpg';
      curSrcInput.dispatchEvent(new Event('input'));
    }
    const cropBtn = container.querySelector<HTMLButtonElement>('#btn-img-crop');
    expect(cropBtn).not.toBeNull();
    cropBtn?.click();
    const cropModal = document.querySelector('#arch-crop-modal-overlay');
    expect(cropModal).not.toBeNull();
    const closeCropBtn = cropModal?.querySelector<HTMLButtonElement>('#btn-crop-modal-close');
    closeCropBtn?.click();
    expect(document.querySelector('#arch-crop-modal-overlay')).toBeNull();
  });

  it('renders Row Properties sidebar and ROW OPTIONS menu matching Text Properties layout, spacing and typography', () => {
    const iframe = container.querySelector<HTMLIFrameElement>('.arch-canvas-iframe');
    const ifrDoc = iframe?.contentDocument || iframe?.contentWindow?.document;
    expect(ifrDoc).toBeDefined();

    // Insert a standard email row into the canvas
    const rowHtml = `
      <table class="row" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="background-color: #f3f4f6;">
        <tbody>
          <tr>
            <td>
              <table class="row-content stack" align="center" width="600" style="background-color: #ffffff; width: 600px; margin: 0 auto; padding: 10px;">
                <tbody>
                  <tr>
                    <td class="column column-1" width="100%" style="vertical-align: top;">
                      <p>Row Content</p>
                    </td>
                  </tr>
                </tbody>
              </table>
            </td>
          </tr>
        </tbody>
      </table>
    `;
    ifrDoc!.body.insertAdjacentHTML('beforeend', rowHtml);
    const rowEl = ifrDoc!.querySelector<HTMLElement>('table.row')!;
    expect(rowEl).toBeTruthy();

    // Select the row
    (editor as any).canvas.selectUnit(rowEl, rowEl);

    // Inspector title should say ROW PROPERTIES
    const propTitle = container.querySelector('.arch-prop-title');
    expect(propTitle?.textContent).toBe('ROW PROPERTIES');

    // Bottom options accordion should dynamically say ROW OPTIONS
    const optHeader = container.querySelector('#hdr-block-options span');
    expect(optHeader?.textContent).toBe('ROW OPTIONS');

    // Row settings should use .arch-rge-row and .arch-rge-label matching text properties
    const rgeRows = container.querySelectorAll('#inspector-element-fields .arch-rge-row');
    expect(rgeRows.length).toBeGreaterThanOrEqual(5);

    const labels = Array.from(container.querySelectorAll('#inspector-element-fields .arch-rge-label')).map(
      (l) => l.textContent?.trim()
    );
    expect(labels).toContain('Row background');
    expect(labels).toContain('Content background');
    expect(labels).toContain('Background image');
    expect(labels).toContain('Content area border');
    expect(labels).toContain('Vertical align');
    expect(labels).toContain('Stack on mobile');
    expect(labels).toContain('Column layout');

    // Column preset grid should render sleek visual buttons
    const presetBtns = container.querySelectorAll('.arch-col-preset-btn');
    expect(presetBtns.length).toBe(6);

    // ROW OPTIONS padding control adjusts .row-content table
    const rowContent = rowEl.querySelector<HTMLElement>('.row-content')!;
    const padAllInput = container.querySelector<HTMLInputElement>('#stp-pad-all');
    expect(padAllInput).toBeTruthy();
    padAllInput!.value = '35';
    padAllInput!.dispatchEvent(new Event('change'));
    expect(rowContent.style.padding).toBe('35px');

    // Row sidebar should also have Column properties section
    expect(labels).toContain('Column properties');
    const rowColPadInp = container.querySelector<HTMLInputElement>('#stp-subcol-pad');
    expect(rowColPadInp).toBeTruthy();
    rowColPadInp!.value = '16';
    rowColPadInp!.dispatchEvent(new Event('change'));
    const col1 = rowEl.querySelector<HTMLElement>('.column-1')!;
    expect(col1.style.padding).toBe('16px');
  });

  it('renders dedicated COLUMN PROPERTIES sidebar and handles column styles smartly', () => {
    const iframe = container.querySelector<HTMLIFrameElement>('.arch-canvas-iframe');
    const ifrDoc = iframe?.contentDocument || iframe?.contentWindow?.document;
    expect(ifrDoc).toBeDefined();

    const rowHtml = `
      <table class="row" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="background-color: #ffffff;">
        <tbody>
          <tr>
            <td>
              <table class="row-content" width="600" border="0" cellpadding="0" cellspacing="0" role="presentation">
                <tbody>
                  <tr>
                    <td class="column column-1" width="50%" style="vertical-align: top; background-color: #ffffff;">
                      <p>Col 1 Content</p>
                    </td>
                    <td class="column column-2" width="50%" style="vertical-align: top; background-color: #f8fafc;">
                      <p>Col 2 Content</p>
                    </td>
                  </tr>
                </tbody>
              </table>
            </td>
          </tr>
        </tbody>
      </table>
    `;
    ifrDoc!.body.innerHTML = rowHtml;

    const rowEl = ifrDoc!.body.querySelector<HTMLElement>('table.row')!;
    const col1El = rowEl.querySelector<HTMLElement>('.column-1')!;
    const col2El = rowEl.querySelector<HTMLElement>('.column-2')!;

    // Select the first column directly
    (editor as any).canvas.selectUnit(col1El, col1El);

    // Inspector title should say COLUMN PROPERTIES
    const propTitle = container.querySelector('.arch-prop-title');
    expect(propTitle?.textContent).toBe('COLUMN PROPERTIES');

    // Accordion should say COLUMN OPTIONS
    const optHeader = container.querySelector('#hdr-block-options span');
    expect(optHeader?.textContent).toBe('COLUMN OPTIONS');

    // Should render column labels
    const labels = Array.from(container.querySelectorAll('#inspector-element-fields .arch-rge-label')).map(
      (l) => l.textContent?.trim()
    );
    expect(labels).toContain('Column background');
    expect(labels).toContain('Column padding');
    expect(labels).toContain('Column border');
    expect(labels).toContain('Vertical align');

    // Test Column Background Color change
    const colBgHex = container.querySelector<HTMLInputElement>('#txt-col-bg')!;
    expect(colBgHex).toBeTruthy();
    colBgHex.value = '#e0e7ff';
    colBgHex.dispatchEvent(new Event('change'));
    expect(col1El.style.backgroundColor).toBe('rgb(224, 231, 255)');

    // Test Column Padding change
    const colPadInp = container.querySelector<HTMLInputElement>('#stp-col-pad')!;
    expect(colPadInp).toBeTruthy();
    colPadInp.value = '24';
    colPadInp.dispatchEvent(new Event('change'));
    expect(col1El.style.padding).toBe('24px');

    // Test Vertical Align change
    const midBtn = container.querySelector<HTMLButtonElement>('.grp-col-valign [data-col-valign="middle"]')!;
    expect(midBtn).toBeTruthy();
    midBtn.click();
    expect(col1El.style.verticalAlign).toBe('middle');

    // Test Sibling Column Switcher
    const switchCol2Btn = container.querySelector<HTMLButtonElement>('[data-switch-col="1"]')!;
    expect(switchCol2Btn).toBeTruthy();
    switchCol2Btn.click();

    // Now Column 2 should be active in inspector
    expect((editor as any).canvas.activeMoveableUnit).toBe(col2El);

    // Test "Select Row" parent navigation button
    const selectRowBtn = container.querySelector<HTMLButtonElement>('#btn-col-select-row')!;
    expect(selectRowBtn).toBeTruthy();
    selectRowBtn.click();

    // Inspector should now be back on ROW PROPERTIES
    const backRowTitle = container.querySelector('.arch-prop-title');
    expect(backRowTitle?.textContent).toBe('ROW PROPERTIES');
  });

});
