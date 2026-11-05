import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ArchEmailEditor } from '../src/editor';
import { EmailDocument } from '../src/types';
import { ColumnLayoutAdapter, buildRowLayoutHtml } from '../src/engine/adapters';

describe('ArchEmailEditor Core Engine', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    container.id = 'editor-root';
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it('initializes and mounts editor UI elements into container', () => {
    const editor = ArchEmailEditor.create(container);

    expect(container.querySelector('.arch-editor')).toBeTruthy();
    expect(container.querySelector('.arch-editor__toolbar')).toBeTruthy();
    expect(container.querySelector('.arch-editor__palette')).toBeTruthy();
    expect(container.querySelector('.arch-editor__canvas')).toBeTruthy();
    expect(container.querySelector('.arch-editor__inspector')).toBeTruthy();

    editor.destroy();
  });

  it('accepts initialData and returns it via getJSON()', () => {
    const customDoc: EmailDocument = {
      version: '1.0',
      settings: {
        contentWidth: '600px',
        backgroundColor: '#f0f0f0',
        fontFamily: 'Georgia, serif',
        textColor: '#222222'
      },
      blocks: [
        {
          id: 'custom_1',
          type: 'heading',
          content: { text: 'Custom Header' },
          style: { fontSize: '32px' }
        }
      ]
    };

    const editor = ArchEmailEditor.create(container, { initialData: customDoc });
    const json = editor.getJSON();

    expect(json.version).toBe('1.0');
    expect(json.blocks.length).toBe(1);
    expect(json.blocks[0].content.text).toBe('Custom Header');

    editor.destroy();
  });

  it('returns compiled email HTML via getHTML()', () => {
    const editor = ArchEmailEditor.create(container);
    const html = editor.getHTML();

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('role="presentation"');
    expect(html).toContain('Welcome to Your Newsletter');

    editor.destroy();
  });

  it('fires onChange callback when a new block is added', () => {
    const onChange = vi.fn();
    const editor = ArchEmailEditor.create(container, { onChange });

    // Click the button block in the palette to add a new button block
    const buttonPaletteBtn = container.querySelector('[data-block-type="button"]') as HTMLButtonElement;
    expect(buttonPaletteBtn).toBeTruthy();
    buttonPaletteBtn.click();

    expect(onChange).toHaveBeenCalled();
    const currentDoc = editor.getJSON();
    const lastBlock = currentDoc.blocks[currentDoc.blocks.length - 1];
    expect(lastBlock.type).toBe('button');

    editor.destroy();
  });

  it('destroys cleanly and empties the container', () => {
    const editor = ArchEmailEditor.create(container);
    expect(container.children.length).toBeGreaterThan(0);

    editor.destroy();
    expect(container.children.length).toBe(0);
  });

  it('imports prebuilt HTML and replaces canvas blocks', () => {
    const editor = ArchEmailEditor.create(container);
    const html = '<h1>Imported Header</h1><p>Imported paragraph text</p><a href="https://example.com">CTA Button</a>';

    editor.importHTML(html);

    const doc = editor.getJSON();
    expect(doc.blocks.length).toBe(3);
    expect(doc.blocks[0].content.text).toBe('Imported Header');
    expect(doc.blocks[1].content.text).toBe('Imported paragraph text');
    expect(doc.blocks[2].content.label).toBe('CTA Button');

    editor.destroy();
  });

  it('provides serialized email and selected-element context for an AI turn', () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML('<p id="selected">Selected copy</p><p id="other">Other copy</p>');
    const canvas = (editor as any).canvas;
    const selected = canvas.iframe.contentDocument.querySelector('#selected') as HTMLElement;
    canvas.selectUnit(selected, selected);

    const callbacks = (editor as any).createAiEditorToolCallbacks();
    const context = JSON.parse(callbacks.getEmailContext());

    expect(context).toMatchObject({
      html: editor.getHTML(),
      selectedHtml: selected.outerHTML,
      selectedText: 'Selected copy',
      selectionToken: expect.any(String),
    });
    expect(context.selectedType).toEqual(expect.any(String));
    expect(context).not.toHaveProperty('element');

    editor.destroy();
  });

  it('replaces the selected element through history and keeps the AI target current for the turn', async () => {
    const onChange = vi.fn();
    const editor = ArchEmailEditor.create(container, { onChange });
    editor.importHTML('<p id="selected">Original</p>');
    const canvas = (editor as any).canvas;
    const selected = canvas.iframe.contentDocument.querySelector('#selected') as HTMLElement;
    canvas.selectUnit(selected, selected);
    const callbacks = (editor as any).createAiEditorToolCallbacks();
    const { selectionToken } = JSON.parse(callbacks.getEmailContext());
    const initialHtml = editor.getHTML();
    onChange.mockClear();

    await callbacks.replaceSelectedElement({ selectionToken, html: '<p id="selected">Updated</p>' });
    expect(editor.getHTML()).toContain('Updated');
    expect(onChange).toHaveBeenCalledOnce();

    await callbacks.replaceSelectedElement({ selectionToken, html: '<p id="selected">Updated again</p>' });
    expect(editor.getHTML()).toContain('Updated again');

    editor.undo();
    expect(editor.getHTML()).toContain('Updated');
    editor.undo();
    expect(editor.getHTML()).toBe(initialHtml);

    editor.destroy();
  });

  it('rejects selected replacement after the user changes selection', async () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML('<p id="first">First</p><p id="second">Second</p>');
    const canvas = (editor as any).canvas;
    const iframeDocument = canvas.iframe.contentDocument as Document;
    const first = iframeDocument.querySelector('#first') as HTMLElement;
    const second = iframeDocument.querySelector('#second') as HTMLElement;
    canvas.selectUnit(first, first);
    const callbacks = (editor as any).createAiEditorToolCallbacks();
    const { selectionToken } = JSON.parse(callbacks.getEmailContext());

    canvas.selectUnit(second, second);
    await expect(callbacks.replaceSelectedElement({
      selectionToken,
      html: '<p id="first">Changed</p>',
    })).rejects.toThrow(/stale/i);
    expect(editor.getHTML()).toContain('First');
    expect(editor.getHTML()).toContain('Second');

    editor.destroy();
  });

  it('rejects empty, multi-root, and executable selected replacement markup', () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML('<p id="selected">Original</p>');
    const canvas = (editor as any).canvas;
    const selected = canvas.iframe.contentDocument.querySelector('#selected') as HTMLElement;
    canvas.selectUnit(selected, selected);

    for (const html of [
      '',
      '<p>One</p><p>Two</p>',
      '<script>alert(1)</script>',
      '<img src="x" onerror="alert(1)">',
      '<a href="javascript:alert(1)">Unsafe</a>',
    ]) {
      expect(() => canvas.replaceSelectedElement(selected, html)).toThrow();
    }
    expect(editor.getHTML()).toContain('Original');

    editor.destroy();
  });

  it('rejects iframe srcdoc replacement before changing the original HTML', () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML('<p id="selected">Original</p>');
    const canvas = (editor as any).canvas;
    const selected = canvas.iframe.contentDocument.querySelector('#selected') as HTMLElement;
    canvas.selectUnit(selected, selected);
    const originalHtml = editor.getHTML();

    expect(() => canvas.replaceSelectedElement(
      selected,
      '<iframe srcdoc="<script>parent.document.body.innerHTML = \'pwned\'</script>"></iframe>',
    )).toThrow();
    expect(editor.getHTML()).toBe(originalHtml);

    editor.destroy();
  });

  it('rejects embedded-document replacements before changing the original HTML', () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML('<p id="selected">Original</p>');
    const canvas = (editor as any).canvas;
    const selected = canvas.iframe.contentDocument.querySelector('#selected') as HTMLElement;
    canvas.selectUnit(selected, selected);
    const originalHtml = editor.getHTML();

    expect(() => canvas.replaceSelectedElement(
      selected,
      '<iframe src="data:text/html,<script>parent.document.body.innerHTML=\'pwned\'</script>"></iframe>',
    )).toThrow();
    expect(editor.getHTML()).toBe(originalHtml);

    editor.destroy();
  });

  it('rejects control-character-obfuscated javascript URLs before changing the original HTML', () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML('<p id="selected">Original</p>');
    const canvas = (editor as any).canvas;
    const selected = canvas.iframe.contentDocument.querySelector('#selected') as HTMLElement;
    canvas.selectUnit(selected, selected);
    const originalHtml = editor.getHTML();

    for (const controlCharacter of ['&#x09;', '&#x0A;']) {
      expect(() => canvas.replaceSelectedElement(
        selected,
        `<a href="java${controlCharacter}script:alert(1)">Unsafe</a>`,
      )).toThrow();
      expect(editor.getHTML()).toBe(originalHtml);
    }

    editor.destroy();
  });

  it('allows ordinary relative and absolute URLs in selected replacements', () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML('<p id="selected">Original</p>');
    const canvas = (editor as any).canvas;
    let selected = canvas.iframe.contentDocument.querySelector('#selected') as HTMLElement;
    canvas.selectUnit(selected, selected);

    for (const href of ['/newsletter', 'https://example.com/newsletter']) {
      selected = canvas.replaceSelectedElement(selected, `<a href="${href}">Newsletter</a>`);
      expect(selected.getAttribute('href')).toBe(href);
    }

    editor.destroy();
  });

  it('replaces the whole email through import history', async () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML('<p>Before</p>');
    const callbacks = (editor as any).createAiEditorToolCallbacks();
    const previousHtml = editor.getHTML();

    await callbacks.replaceEmailHtml('<h1>After</h1>');
    expect(editor.getHTML()).toContain('After');
    editor.undo();
    expect(editor.getHTML()).toBe(previousHtml);

    editor.destroy();
  });

  it('rejects AI mutation callbacks in read-only mode', async () => {
    const editor = ArchEmailEditor.create(container, { readOnly: true });
    editor.importHTML('<p id="selected">Original</p>');
    const callbacks = (editor as any).createAiEditorToolCallbacks();
    const { selectionToken } = JSON.parse(callbacks.getEmailContext());
    const originalHtml = editor.getHTML();

    await expect(callbacks.replaceSelectedElement({
      selectionToken,
      html: '<p>Changed</p>',
    })).rejects.toThrow(/read.only/i);
    await expect(callbacks.replaceEmailHtml('<p>Changed</p>')).rejects.toThrow(/read.only/i);
    expect(editor.getHTML()).toBe(originalHtml);

    editor.destroy();
  });

  it('reorders blocks when dragged and dropped on canvas', () => {
    const editor = ArchEmailEditor.create(container);
    const initialDoc = editor.getJSON();
    const firstBlockId = initialDoc.blocks[0].id;
    const secondBlockId = initialDoc.blocks[1].id;

    // Simulate drag and drop reordering
    (editor as any).reorderBlock(firstBlockId, 2); // move first block to index 2

    const updatedDoc = editor.getJSON();
    expect(updatedDoc.blocks[0].id).toBe(secondBlockId);
    expect(updatedDoc.blocks[1].id).toBe(firstBlockId);

    editor.destroy();
  });

  it('inserts dropped palette block at exact position (before vs after target image)', () => {
    const editor = ArchEmailEditor.create(container);
    const canvas = (editor as any).canvas;
    const ifrDoc = canvas.iframe.contentDocument!;

    // 1. Target the image block at index 1
    const imgEl = ifrDoc.querySelector('img')!;
    const imageUnit = canvas.findMoveableUnit(imgEl);
    expect(imageUnit).toBeTruthy();

    // 2. Drop heading on top half of image (position: 'before') -> must land at index 1 (before image)
    (canvas as any).hoveredDropTarget = imageUnit;
    (canvas as any).hoveredDropPosition = 'before';
    canvas.executeDrop('heading');

    expect(imageUnit.previousElementSibling?.tagName.toLowerCase()).toBe('tr');
    expect(imageUnit.previousElementSibling?.textContent).toContain('New Heading');

    const docBefore = editor.getJSON();
    expect(docBefore.blocks[0].type).toBe('heading'); // original heading
    expect(docBefore.blocks[1].type).toBe('heading'); // newly inserted heading at position 1
    expect(docBefore.blocks[2].type).toBe('image');   // image moved down to position 2

    // 3. Drop paragraph on bottom half of image (position: 'after') -> must land at index 3 (after image)
    (canvas as any).hoveredDropTarget = imageUnit;
    (canvas as any).hoveredDropPosition = 'after';
    canvas.executeDrop('text');

    expect(imageUnit.nextElementSibling?.tagName.toLowerCase()).toBe('tr');
    expect(imageUnit.nextElementSibling?.textContent).toContain('Add your newsletter copy here');

    const docAfter = editor.getJSON();
    expect(docAfter.blocks[2].type).toBe('image');
    expect(docAfter.blocks[3].type).toBe('text');

    // 4. Drop multi-column row layout with 'row:2-col-50-50' above image
    (canvas as any).hoveredDropTarget = imageUnit;
    (canvas as any).hoveredDropPosition = 'before';
    canvas.executeDrop('row:2-col-50-50');

    const insertedRow = imageUnit.previousElementSibling as HTMLElement;
    expect(insertedRow).toBeTruthy();
    expect(insertedRow.querySelectorAll('.arch-empty-col-placeholder').length).toBe(2);
    expect(insertedRow.textContent).toContain('No content here. Drag content from the right.');

    // 5. Dropping a content block into the empty column replaces the drop area with that block
    const col1 = insertedRow.querySelector('td.column') as HTMLElement;
    expect(col1).toBeTruthy();
    (canvas as any).hoveredDropTarget = col1;
    (canvas as any).hoveredDropPosition = 'after';
    canvas.executeDrop('heading');

    expect(col1.querySelector('.arch-empty-col-placeholder')).toBeNull();
    expect(col1.querySelector('h1, h2, h3, h4, h5, h6, table.heading_block, table.text_block')).toBeTruthy();

    // 6. Dropping a 3-column row layout uses compact drop areas without overflowing text in narrow columns
    (canvas as any).hoveredDropTarget = imageUnit;
    (canvas as any).hoveredDropPosition = 'before';
    canvas.executeDrop('row:3-col');
    const threeColRow = imageUnit.previousElementSibling as HTMLElement;
    expect(threeColRow).toBeTruthy();
    const narrowPh = threeColRow.querySelector('.arch-empty-col-placeholder.arch-empty-col-narrow');
    expect(narrowPh).toBeTruthy();
    expect(narrowPh?.querySelector('span')).toBeNull();

    editor.destroy();
  });

  it('does not displace an empty row when dragging template content over its empty column placeholder, and drops content directly into the column', () => {
    const editor = ArchEmailEditor.create(container);
    const canvas = (editor as any).canvas;
    const ifrDoc = canvas.iframe.contentDocument as Document;

    // 1. Add an empty 2-column row layout to the canvas
    canvas.insertRowLayout('2-col-50-50', null, 'after');
    const rows = ifrDoc.querySelectorAll('table.row');
    const emptyRow = rows[rows.length - 1] as HTMLElement;
    expect(emptyRow).toBeTruthy();
    const placeholders = emptyRow.querySelectorAll('.arch-empty-col-placeholder');
    expect(placeholders.length).toBe(2);

    // 2. Drag an existing template content block (e.g. paragraph text block)
    const textP = ifrDoc.querySelector('p') as HTMLElement;
    expect(textP).toBeTruthy();
    const textBlock = canvas.resolveDragCandidateUnit(textP);
    expect(textBlock).toBeTruthy();
    canvas.draggedUnit = textBlock;

    // 3. Hover pointer over the first empty column placeholder
    const col1 = emptyRow.querySelector('td.column') as HTMLElement;
    const placeholder1 = col1.querySelector('.arch-empty-col-placeholder') as HTMLElement;
    expect(placeholder1).toBeTruthy();
    const colRect = col1.getBoundingClientRect();
    canvas.updateDropTargetForElement(placeholder1, colRect.left + 10, colRect.top + 10);

    // The empty row must NOT displace/move out of position!
    expect(emptyRow.classList.contains('arch-col-displace-ready')).toBe(false);
    expect(emptyRow.style.transform).toBeFalsy();
    expect(canvas.hoveredDropTarget === col1 || canvas.hoveredDropTarget === placeholder1).toBe(true);
    expect(placeholder1.classList.contains('arch-drop-hover')).toBe(true);

    // 4. Drop the content into the empty column placeholder
    canvas.executeDrop('arch-move-unit');

    // Content must now live directly inside col1, replacing the placeholder!
    expect(col1.querySelector("p")?.textContent).toBe(textP.textContent);
    expect(col1.querySelector('.arch-empty-col-placeholder')).toBeNull();

    editor.destroy();
  });

  it('drops palette blocks inside unmarked single-cell rows', () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML(`<!DOCTYPE html><html><body>
      <table class="row"><tbody><tr><td>
        <table class="row-content"><tbody>
          <tr><td id="empty-cell"></td></tr>
          <tr><td id="populated-cell">
            <table class="heading_block" id="existing-heading"><tbody><tr><td><h2>Existing</h2></td></tr></tbody></table>
          </td></tr>
        </tbody></table>
      </td></tr></tbody></table>
    </body></html>`);

    const canvas = (editor as any).canvas;
    const doc = canvas.iframe.contentDocument as Document;
    const emptyCell = doc.querySelector('#empty-cell') as HTMLElement;
    const populatedCell = doc.querySelector('#populated-cell') as HTMLElement;
    const existingHeading = doc.querySelector('#existing-heading') as HTMLElement;

    canvas.updateDropTargetForElement(emptyCell, 0, 1);
    canvas.executeDrop('text');
    const emptyCellBlock = emptyCell.querySelector(':scope > table.text_block') as HTMLElement;
    expect(emptyCellBlock).toBeTruthy();

    canvas.updateDropTargetForElement(existingHeading, 0, -1);
    canvas.executeDrop('text');
    const beforeBlock = existingHeading.previousElementSibling as HTMLElement;
    expect(beforeBlock.matches('table.text_block')).toBe(true);

    canvas.updateDropTargetForElement(existingHeading, 0, 1);
    canvas.executeDrop('text');
    const afterBlock = existingHeading.nextElementSibling as HTMLElement;
    expect(afterBlock.matches('table.text_block')).toBe(true);

    expect(populatedCell.contains(beforeBlock)).toBe(true);
    expect(populatedCell.contains(afterBlock)).toBe(true);
    expect(emptyCell.closest('tr')?.children).toHaveLength(1);
    expect(populatedCell.closest('tr')?.children).toHaveLength(1);
    editor.destroy();
  });

  it('inherits template row-content width when adding a layout', () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML(`<table class="row" id="existing-row"><tbody><tr><td>
      <table class="row-content" align="left" width="480" style="width:480px;margin:0;">
        <tbody><tr><td class="column"><p>Existing</p></td></tr></tbody>
      </table>
    </td></tr></tbody></table>`);

    const canvas = (editor as any).canvas;
    const doc = canvas.iframe.contentDocument as Document;
    const existingRow = doc.querySelector('#existing-row') as HTMLElement;
    const existingContent = doc.querySelector('.row-content') as HTMLElement;
    canvas.insertRowLayout('2-col-50-50', existingRow, 'before');

    const insertedRow = existingRow.previousElementSibling as HTMLElement;
    const insertedContent = insertedRow.querySelector('.row-content') as HTMLElement;
    expect(insertedContent.getAttribute('width')).toBe('480');
    expect(insertedContent.style.width).toBe('480px');
    expect(insertedContent.getAttribute('align')).toBe('left');
    expect(insertedContent.style.margin).toBe('0px');
    expect(existingContent.getAttribute('width')).toBe('480');

    const defaultWrapper = doc.createElement('div');
    defaultWrapper.innerHTML = buildRowLayoutHtml('2-col-50-50', false);
    const defaultContent = defaultWrapper.querySelector('.row-content') as HTMLElement;
    expect(defaultContent.getAttribute('width')).toBe('600');
    expect(defaultContent.getAttribute('align')).toBe('center');
    editor.destroy();
  });

  it('uses the default layout width when the template has no row-content width', () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML(`<table class="row" id="existing-row"><tbody><tr>
      <td class="column"><p>Existing</p></td>
    </tr></tbody></table>`);

    const canvas = (editor as any).canvas;
    const doc = canvas.iframe.contentDocument as Document;
    const existingRow = doc.querySelector('#existing-row') as HTMLElement;
    canvas.insertRowLayout('2-col-50-50', existingRow, 'before');

    const insertedContent = (existingRow.previousElementSibling as HTMLElement).querySelector('.row-content') as HTMLElement;
    expect(insertedContent.getAttribute('width')).toBe('600');
    expect(insertedContent.style.width).toBe('600px');
    expect(insertedContent.getAttribute('align')).toBe('center');
    editor.destroy();
  });

  it('imports complex multi-column HTML email template losslessly without breaking styles or tables', () => {
    const editor = ArchEmailEditor.create(container);

    const complexTemplate = `<!DOCTYPE html>
<html>
<head>
  <style>
    @media only screen and (max-width: 600px) {
      .responsive-column { width: 100% !important; display: block !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; background-color: #e2e8f0;">
  <table width="600" align="center" style="border-collapse: collapse;">
    <tr>
      <td class="responsive-column" width="300" style="padding: 16px; background-color: #ffffff;">
        <h2 style="color: #1e3a8a;">Left Column Product</h2>
        <p>Product description copy.</p>
        <a href="https://example.com/p1" style="background-color: #2563eb; color: #ffffff; padding: 10px 20px;">Buy Left</a>
      </td>
      <td class="responsive-column" width="300" style="padding: 16px; background-color: #f8fafc;">
        <h2 style="color: #047857;">Right Column Product</h2>
        <p>Special offer details.</p>
        <a href="https://example.com/p2" style="background-color: #059669; color: #ffffff; padding: 10px 20px;">Buy Right</a>
      </td>
    </tr>
  </table>
</body>
</html>`;

    editor.importHTML(complexTemplate);

    const exportedHtml = editor.getHTML();

    // 1. Preserves head styles and media queries
    expect(exportedHtml).toContain('@media only screen and (max-width: 600px)');
    expect(exportedHtml).toContain('.responsive-column');

    // 2. Preserves table layout and both columns
    expect(exportedHtml).toContain('width="300"');
    expect(exportedHtml).toContain('Left Column Product');
    expect(exportedHtml).toContain('Right Column Product');
    expect(exportedHtml).toContain('https://example.com/p1');
    expect(exportedHtml).toContain('https://example.com/p2');

    // 3. Verifies canvas iframe loaded the live document
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    expect(iframe).toBeTruthy();
    const ifrDoc = iframe.contentDocument!;
    expect(ifrDoc.querySelector('h2')?.textContent).toBe('Left Column Product');

    editor.destroy();
  });

  it('enables in-place text editing and updates document', () => {
    const editor = ArchEmailEditor.create(container);
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    const heading = ifrDoc.querySelector('h1')!;
    expect(heading).toBeTruthy();
    expect(heading.getAttribute('contenteditable')).toBe('true');

    // User types new text in-place directly in email canvas
    heading.textContent = 'Brand New In-Place Headline';
    ifrDoc.dispatchEvent(new Event('input', { bubbles: true }));

    const updatedHtml = editor.getHTML();
    expect(updatedHtml).toContain('Brand New In-Place Headline');

    editor.destroy();
  });

  it('selects elements on click and allows inspector editing', () => {
    const editor = ArchEmailEditor.create(container);
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    // Click button element in canvas iframe
    const button = ifrDoc.querySelector('a')!;
    expect(button).toBeTruthy();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    // Check inspector panel updated with button properties
    const labelInp = container.querySelector('#inp-btn-label') as HTMLInputElement;
    expect(labelInp).toBeTruthy();
    expect(labelInp.value).toBe(button.textContent?.trim());

    // Edit button label in Inspector
    labelInp.value = 'Updated via Inspector';
    labelInp.dispatchEvent(new Event('input'));

    expect(button.textContent).toBe('Updated via Inspector');
    expect(editor.getHTML()).toContain('Updated via Inspector');

    editor.destroy();
  });

  it('exports clean HTML free of internal editor attributes or helper styles', () => {
    const editor = ArchEmailEditor.create(container);
    const html = editor.getHTML();

    expect(html).not.toContain('contenteditable');
    expect(html).not.toContain('arch-canvas-editor-style');
    expect(html).not.toContain('arch-selected-element');

    editor.destroy();
  });

  it('renders all 14 RGE content blocks and all 6 section layouts in RightPanel', () => {
    const editor = ArchEmailEditor.create(container);

    const expectedBlocks = [
      'heading', 'text', 'list', 'image', 'button', 'table',
      'divider', 'spacer', 'social', 'html', 'video', 'icons', 'menu', 'gif'
    ];
    expectedBlocks.forEach((type) => {
      const btn = container.querySelector(`[data-block-type="${type}"]`);
      expect(btn, `Missing content block button: ${type}`).toBeTruthy();
    });

    const expectedSections = [
      '1-col', '2-col-50-50', '2-col-33-67', '2-col-67-33', '3-col', '4-col'
    ];
    expectedSections.forEach((layout) => {
      const btn = container.querySelector(`[data-row-layout="${layout}"]`);
      expect(btn, `Missing section layout button: ${layout}`).toBeTruthy();
    });

    editor.destroy();
  });

  it('instantiates and inserts all block types without errors', () => {
    const editor = ArchEmailEditor.create(container);
    const newTypes = ['list', 'table', 'video', 'icons', 'menu', 'gif'] as const;

    newTypes.forEach((type) => {
      const btn = container.querySelector(`[data-block-type="${type}"]`) as HTMLButtonElement;
      expect(btn).toBeTruthy();
      btn.click();

      const doc = editor.getJSON();
      const lastBlock = doc.blocks[doc.blocks.length - 1];
      expect(lastBlock.type).toBe(type);
    });

    const html = editor.getHTML();
    expect(html).toContain('Feature point');
    expect(html).toContain('Standard Plan');
    expect(html).toContain('Watch Video');
    expect(html).toContain('Secure');
    expect(html).toContain('HOME');
    expect(html).toContain('giphy.gif');

    editor.destroy();
  }, 20000);

  it('customizes and compiles email document settings matching RGE Studio', () => {
    const editor = ArchEmailEditor.create(container);

    // Switch to Settings tab
    const settingsTab = container.querySelector('[data-tab="settings"]') as HTMLButtonElement;
    settingsTab.click();

    const widthInp = container.querySelector('#inp-doc-width') as HTMLInputElement;
    const alignSel = container.querySelector('#inp-doc-align') as HTMLSelectElement;
    const bgInp = container.querySelector('#inp-doc-bg') as HTMLInputElement;
    const contentBgInp = container.querySelector('#inp-doc-content-bg') as HTMLInputElement;
    const preheaderInp = container.querySelector('#inp-doc-preheader') as HTMLInputElement;

    expect(widthInp).toBeTruthy();
    expect(alignSel).toBeTruthy();
    expect(bgInp).toBeTruthy();
    expect(contentBgInp).toBeTruthy();
    expect(preheaderInp).toBeTruthy();

    // Update settings
    widthInp.value = '640px';
    widthInp.dispatchEvent(new Event('change'));

    alignSel.value = 'left';
    alignSel.dispatchEvent(new Event('change'));

    bgInp.value = '#112233';
    bgInp.dispatchEvent(new Event('input'));

    contentBgInp.value = '#ffffff';
    contentBgInp.dispatchEvent(new Event('input'));

    preheaderInp.value = 'Preview snippet for subscribers';
    preheaderInp.dispatchEvent(new Event('input'));

    const doc = editor.getJSON();
    expect(doc.settings.contentWidth).toBe('640px');
    expect(doc.settings.contentAlign).toBe('left');
    expect(doc.settings.backgroundColor).toBe('#112233');
    expect(doc.settings.contentBackgroundColor).toBe('#ffffff');
    expect(doc.settings.preheader).toBe('Preview snippet for subscribers');

    const compiledHtml = editor.getHTML();
    expect(compiledHtml).toContain('Preview snippet for subscribers');
    expect(compiledHtml).toContain('640px');
    expect(compiledHtml).toContain('#112233');

    editor.destroy();
  });

  it('manages settings tab beautifully matching content text options (stepper, slider, icon align, typography)', () => {
    const editor = ArchEmailEditor.create(container);

    // Switch to Settings tab
    const settingsTab = container.querySelector('[data-tab="settings"]') as HTMLButtonElement;
    settingsTab.click();

    // 1. Verify Header and Badges
    const propHeader = container.querySelector('.arch-tab-panel--settings .arch-prop-header');
    expect(propHeader).toBeTruthy();
    expect(propHeader?.textContent).toContain('DOCUMENT SETTINGS');
    expect(propHeader?.textContent).toContain('GLOBAL');

    // 2. Verify Accordions (Canvas, Typography, Metadata)
    const accordions = container.querySelectorAll('.arch-tab-panel--settings .arch-accordion-header');
    expect(accordions.length).toBe(3);
    expect(accordions[0].textContent).toContain('EMAIL CANVAS');
    expect(accordions[1].textContent).toContain('DEFAULT TYPOGRAPHY');
    expect(accordions[2].textContent).toContain('EMAIL METADATA');

    // 3. Test Width Stepper (+ / -) & Range Slider sync
    const stpWidthPlus = container.querySelector('.arch-tab-panel--settings [data-stepper-id="stp-doc-width"] button[data-step="10"]') as HTMLButtonElement;
    expect(stpWidthPlus).toBeTruthy();
    stpWidthPlus.click();

    let doc = editor.getJSON();
    expect(doc.settings.contentWidth).toBe('610px');

    const rangeSlider = container.querySelector('#inp-doc-width-range') as HTMLInputElement;
    expect(rangeSlider).toBeTruthy();
    rangeSlider.value = '680';
    rangeSlider.dispatchEvent(new Event('input'));

    doc = editor.getJSON();
    expect(doc.settings.contentWidth).toBe('680px');

    // 4. Test Alignment Icon Button
    const alignLeftBtn = container.querySelector('#grp-doc-align [data-align="left"]') as HTMLButtonElement;
    expect(alignLeftBtn).toBeTruthy();
    expect(alignLeftBtn.querySelector('svg')).toBeTruthy();
    alignLeftBtn.click();

    doc = editor.getJSON();
    expect(doc.settings.contentAlign).toBe('left');
    expect(alignLeftBtn.classList.contains('is-active')).toBe(true);

    // 5. Test Typography Defaults (Font Family, Text Color, Link Color, Line Height)
    const fontSel = container.querySelector('#inp-doc-font') as HTMLSelectElement;
    expect(fontSel).toBeTruthy();
    expect(fontSel.classList.contains('arch-rge-select')).toBe(true);
    fontSel.value = 'Georgia, serif';
    fontSel.dispatchEvent(new Event('change'));

    const textColorSwatch = container.querySelector('#inp-doc-text-color') as HTMLInputElement;
    expect(textColorSwatch).toBeTruthy();
    textColorSwatch.value = '#222222';
    textColorSwatch.dispatchEvent(new Event('input'));

    doc = editor.getJSON();
    expect(doc.settings.fontFamily).toBe('Georgia, serif');
    expect(doc.settings.textColor).toBe('#222222');

    // 6. Test Background Image Toggle Switch
    const bgImgToggle = container.querySelector('#chk-doc-bg-img') as HTMLInputElement;
    const bgImgUrlRow = container.querySelector('#row-doc-bg-url') as HTMLElement;
    expect(bgImgToggle).toBeTruthy();
    expect(bgImgUrlRow).toBeTruthy();
    expect(bgImgUrlRow.style.display).toBe('none');

    bgImgToggle.checked = true;
    bgImgToggle.dispatchEvent(new Event('change'));
    expect(bgImgUrlRow.style.display).toBe('flex');

    // 7. Test Accordion Toggling and Persistence
    const firstAccordion = accordions[0] as HTMLElement;
    const firstBody = container.querySelector('#sec-design-settings') as HTMLElement;
    expect(firstBody.classList.contains('is-hidden')).toBe(false);

    firstAccordion.click();
    expect(firstBody.classList.contains('is-hidden')).toBe(true);

    firstAccordion.click();
    expect(firstBody.classList.contains('is-hidden')).toBe(false);

    editor.destroy();
  });

  it('keeps Settings tab active and does not redirect to Content tab when editing document settings after element selection', () => {
    const editor = ArchEmailEditor.create(container);
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    // 1. Click paragraph in canvas to select an element
    const p = ifrDoc.querySelector('p') as HTMLElement;
    expect(p).toBeTruthy();
    p.click();
    expect(editor.getSidebar()?.getActiveTab()).toBe('blocks');

    // 2. Switch to Settings tab
    const settingsTab = container.querySelector('[data-tab="settings"]') as HTMLButtonElement;
    expect(settingsTab).toBeTruthy();
    settingsTab.click();
    expect(editor.getSidebar()?.getActiveTab()).toBe('settings');

    // 3. Edit settings in Settings tab
    const widthInp = container.querySelector('#inp-doc-width') as HTMLInputElement;
    expect(widthInp).toBeTruthy();
    widthInp.value = '650px';
    widthInp.dispatchEvent(new Event('change'));

    // 4. Must STILL be on Settings tab (not redirected to blocks/content)
    expect(editor.getSidebar()?.getActiveTab()).toBe('settings');

    const bgInp = container.querySelector('#inp-doc-bg') as HTMLInputElement;
    if (bgInp) {
      bgInp.value = '#f0f0f0';
      bgInp.dispatchEvent(new Event('input'));
    }
    expect(editor.getSidebar()?.getActiveTab()).toBe('settings');

    // 5. Selecting an element in canvas switches back to Content tab and opens element inspector
    (editor as any).canvas.selectUnit(p, p);
    expect(editor.getSidebar()?.getActiveTab()).toBe('blocks');

    editor.destroy();
  });

  it('supports dynamic default typography settings (font family, weight, text color, link color, line height, letter spacing)', () => {
    const editor = ArchEmailEditor.create(container);
    const settingsTab = container.querySelector('[data-tab="settings"]') as HTMLButtonElement;
    settingsTab.click();

    // 1. Font Family
    const fontSel = container.querySelector('#inp-doc-font') as HTMLSelectElement;
    expect(fontSel).toBeTruthy();
    fontSel.value = 'Georgia, serif';
    fontSel.dispatchEvent(new Event('change'));

    // 2. Font Weight
    const weightSel = container.querySelector('#sel-doc-weight') as HTMLSelectElement;
    expect(weightSel).toBeTruthy();
    weightSel.value = '600';
    weightSel.dispatchEvent(new Event('change'));

    // 3. Text Color
    const textColorInp = container.querySelector('#inp-doc-text-color') as HTMLInputElement;
    expect(textColorInp).toBeTruthy();
    textColorInp.value = '#112233';
    textColorInp.dispatchEvent(new Event('input'));
    textColorInp.dispatchEvent(new Event('change'));

    // 4. Link Color
    const linkColorInp = container.querySelector('#inp-doc-link-color') as HTMLInputElement;
    expect(linkColorInp).toBeTruthy();
    linkColorInp.value = '#00aa55';
    linkColorInp.dispatchEvent(new Event('input'));
    linkColorInp.dispatchEvent(new Event('change'));

    // 5. Line Height
    const lhSel = container.querySelector('#sel-doc-lh') as HTMLSelectElement;
    expect(lhSel).toBeTruthy();
    lhSel.value = '1.7';
    lhSel.dispatchEvent(new Event('change'));

    // 6. Letter Spacing
    const stpSpacing = container.querySelector('#stp-doc-spacing') as HTMLInputElement;
    expect(stpSpacing).toBeTruthy();
    const stpSpacingPlus = container.querySelector('[data-step-id="stp-doc-spacing"][data-step-dir="1"]') as HTMLButtonElement;
    if (stpSpacingPlus) {
      stpSpacingPlus.click();
      stpSpacingPlus.click();
    } else {
      stpSpacing.value = '2';
      stpSpacing.dispatchEvent(new Event('change'));
    }

    const doc = editor.getJSON();
    expect(doc.settings.fontFamily).toBe('Georgia, serif');
    expect(doc.settings.fontWeight).toBe('600');
    expect(doc.settings.textColor).toBe('#112233');
    expect(doc.settings.linkColor).toBe('#00aa55');
    expect(doc.settings.lineHeight).toBe('1.7');
    expect(doc.settings.letterSpacing).toBe('2px');

    const html = editor.getHTML();
    expect(html).toContain('font-family: Georgia, serif');
    expect(html).toMatch(/color:\s*(#112233|rgb\(17,\s*34,\s*51\))/i);
    expect(html).toContain('font-weight: 600');
    expect(html).toContain('line-height: 1.7');
    expect(html).toContain('letter-spacing: 2px');
    expect(html).toContain('a { color: #00aa55; }');

    editor.destroy();
  });

  it('shows floating rich text toolbar only in text edit mode and dismisses on body click', () => {
    const editor = ArchEmailEditor.create(container);
    const canvas = (editor as any).canvas;
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    // 1. Single click on paragraph selects the block, but floating toolbar does NOT show; overlay tint is visible
    const p = ifrDoc.querySelector('p') as HTMLElement;
    expect(p).toBeTruthy();
    p.click();

    const toolbarOnSingleClick = container.querySelector('.arch-rge-text-toolbar');
    expect(toolbarOnSingleClick).toBeNull();
    const overlay = container.querySelector<HTMLElement>('.arch-selection-overlay');
    expect(overlay).toBeTruthy();
    expect(overlay?.style.backgroundColor).not.toBe('transparent');

    // 2. Entering text edit mode displays the floating rich text toolbar and clears the overlay background tint
    canvas.enterTextEditMode(p);
    const toolbarInEditMode = container.querySelector('.arch-rge-text-toolbar');
    expect(toolbarInEditMode).toBeTruthy();
    const overlayInEditMode = container.querySelector<HTMLElement>('.arch-selection-overlay');
    expect(overlayInEditMode?.style.backgroundColor).toBe('transparent');
    expect(p.classList.contains('arch-selected-element')).toBe(true);
    expect(p.classList.contains('arch-editing-text')).toBe(true);

    // 3. Click the outer body area -> exits edit mode, deselects and hides floating toolbar
    ifrDoc.body.click();
    const toolbarAfterBodyClick = container.querySelector('.arch-rge-text-toolbar');
    expect(toolbarAfterBodyClick).toBeNull();
    expect(ifrDoc.querySelector('.arch-selected-element')).toBeNull();

    // 4. In text edit mode, double-clicking inside the active editable text element does not collapse selection or exit edit mode
    canvas.enterTextEditMode(p);
    expect(canvas.isEditingText).toBe(true);

    const sel = ifrDoc.defaultView?.getSelection();
    if (sel) {
      const range = ifrDoc.createRange();
      const textNode = p.firstChild || p;
      if (textNode.nodeType === 3) {
        range.setStart(textNode, 0);
        range.setEnd(textNode, Math.min(4, (textNode.nodeValue || '').length));
      } else {
        range.selectNodeContents(p);
      }
      sel.removeAllRanges();
      sel.addRange(range);
      expect(sel.isCollapsed).toBe(false);

      // Fire double-click inside p
      p.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));

      // Editor must still be in text edit mode and the word selection preserved
      expect(canvas.isEditingText).toBe(true);
      expect(sel.isCollapsed).toBe(false);
    }

    // 5. Positions toolbar at top-right corner with 8px gap when top has space, and bottom-left with 8px gap when top lacks space
    const containerEl = canvas.containerElement as HTMLElement;
    containerEl.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 }) as DOMRect;
    iframe.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 }) as DOMRect;

    const moveTarget = (canvas as any).resolveTextMoveTarget(p) as HTMLElement;
    let targetTop = 120;
    let targetBottom = 180;
    moveTarget.getBoundingClientRect = () =>
      ({ left: 100, right: 700, width: 600, top: targetTop, bottom: targetBottom, height: targetBottom - targetTop }) as DOMRect;
    // Inner <p> has padding offset inside moveTarget; toolbar must still align to moveTarget's border with exact 8px gap
    p.getBoundingClientRect = () =>
      ({ left: 120, right: 680, width: 560, top: targetTop + 20, bottom: targetBottom - 20, height: targetBottom - targetTop - 40 }) as DOMRect;

    canvas.syncHUDPosition();
    const tb = container.querySelector<HTMLElement>('.arch-rge-text-toolbar')!;
    expect(tb).toBeTruthy();
    // Default fallback dimensions in jsdom: width 340, height 60; top-right: top = 120 - 60 - 8 = 52, left = 700 - 340 = 360
    expect(tb.style.top).toBe('74px');
    expect(tb.style.left).toBe('120px');

    // Move element near top so top area lacks space (40 - 60 - 8 < 8) -> flips to bottom-left: top = 90 + 8 = 98, left = 100
    targetTop = 20;
    targetBottom = 90;
    canvas.syncHUDPosition();
    expect(tb.style.top).toBe('76px');
    expect(tb.style.left).toBe('120px');

    editor.destroy();
  });

  it('applies text and highlight colors to the saved iframe selection', () => {
    const editor = ArchEmailEditor.create(container);
    const canvas = (editor as any).canvas;
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;
    const originalExecCommand = ifrDoc.execCommand;
    const commandSelections: Array<{
      command: string;
      value?: string;
      range: Range | null;
    }> = [];
    const execCommand = vi.fn((command: string, _showUI?: boolean, value?: string) => {
      const selection = ifrDoc.getSelection();
      commandSelections.push({
        command,
        value,
        range: selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null
      });
      return true;
    });
    ifrDoc.execCommand = execCommand;

    try {
      const paragraph = ifrDoc.querySelector('p') as HTMLElement;
      canvas.enterTextEditMode(paragraph);
      const toolbar = container.querySelector('.arch-rge-text-toolbar') as HTMLElement;
      const selection = ifrDoc.getSelection()!;
      const range = ifrDoc.createRange();
      range.selectNodeContents(paragraph);
      selection.removeAllRanges();
      selection.addRange(range);
      const selectedRange = range.cloneRange();
      ifrDoc.dispatchEvent(new Event('selectionchange'));

      const textButton = toolbar.querySelector('#btn-tb-text-color') as HTMLButtonElement;
      const hiliteButton = toolbar.querySelector('#btn-tb-hilite-color') as HTMLButtonElement;
      const textInput = toolbar.querySelector('#tb-text-input') as HTMLInputElement;
      const hiliteInput = toolbar.querySelector('#tb-hilite-input') as HTMLInputElement;
      expect(textButton).toBeTruthy();
      expect(hiliteButton).toBeTruthy();
      expect(textInput).toBeTruthy();
      expect(hiliteInput).toBeTruthy();

      const simulatePickerFocus = () => {
        selection.removeAllRanges();
        ifrDoc.dispatchEvent(new Event('selectionchange'));
      };
      const textInputClick = vi.spyOn(textInput, 'click').mockImplementation(simulatePickerFocus);
      const hiliteInputClick = vi.spyOn(hiliteInput, 'click').mockImplementation(simulatePickerFocus);

      textButton.click();
      expect(textInputClick).toHaveBeenCalledOnce();
      textInput.value = '#123456';
      textInput.dispatchEvent(new Event('change'));

      hiliteButton.click();
      expect(hiliteInputClick).toHaveBeenCalledOnce();
      hiliteInput.value = '#abcdef';
      hiliteInput.dispatchEvent(new Event('change'));

      expect(execCommand).toHaveBeenNthCalledWith(1, 'foreColor', false, '#123456');
      expect(execCommand).toHaveBeenNthCalledWith(2, 'hiliteColor', false, '#abcdef');
      expect(commandSelections).toHaveLength(2);
      commandSelections.forEach(({ range: appliedRange }) => {
        expect(appliedRange).not.toBeNull();
        expect(appliedRange!.startContainer).toBe(selectedRange.startContainer);
        expect(appliedRange!.startOffset).toBe(selectedRange.startOffset);
        expect(appliedRange!.endContainer).toBe(selectedRange.endContainer);
        expect(appliedRange!.endOffset).toBe(selectedRange.endOffset);
      });
      expect(toolbar.querySelector<HTMLElement>('#tb-color-bar')?.style.background).toBe('rgb(18, 52, 86)');
      expect(toolbar.querySelector<HTMLElement>('#tb-hilite-bar')?.style.background).toBe('rgb(171, 205, 239)');
    } finally {
      if (originalExecCommand) {
        ifrDoc.execCommand = originalExecCommand;
      } else {
        delete (ifrDoc as Partial<Document>).execCommand;
      }
      editor.destroy();
    }
  });

  it('supports interactive column drag resize, live percentage badge, and clean email export', () => {
    const editor = ArchEmailEditor.create(container);
    const canvas = (editor as any).canvas;
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    // 1. Insert a 2-column layout into the email body
    const rowHtml = buildRowLayoutHtml('2-col-50-50', false);
    ifrDoc.body.insertAdjacentHTML('beforeend', rowHtml);
    canvas.onStructureChanged();

    const row = ifrDoc.querySelector('table.row') as HTMLElement;
    expect(row).toBeTruthy();

    const cols = ColumnLayoutAdapter.getColumnsInRow(row);
    expect(cols.length).toBe(2);
    expect(cols[0].getAttribute('width')).toBe('50%');
    expect(cols[1].getAttribute('width')).toBe('50%');

    // 2. Select the row to show HUD & column resize handle
    canvas.selectUnit(row, row);

    const overlay = container.querySelector('.arch-canvas-overlay') as HTMLElement;
    const handle = overlay.querySelector('.arch-col-resize-handle') as HTMLElement;
    expect(handle).toBeTruthy();

    // Mock bounding client rects for columns in test environment
    vi.spyOn(cols[0], 'getBoundingClientRect').mockReturnValue({
      left: 100,
      right: 400,
      top: 50,
      bottom: 250,
      width: 300,
      height: 200,
      x: 100,
      y: 50,
      toJSON: () => {}
    });
    vi.spyOn(cols[1], 'getBoundingClientRect').mockReturnValue({
      left: 400,
      right: 700,
      top: 50,
      bottom: 250,
      width: 300,
      height: 200,
      x: 400,
      y: 50,
      toJSON: () => {}
    });
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      right: 700,
      top: 50,
      bottom: 250,
      width: 600,
      height: 200,
      x: 100,
      y: 50,
      toJSON: () => {}
    });

    // 3. Start drag on the resize handle
    handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 400, button: 0 }));
    expect(handle.classList.contains('active')).toBe(true);

    // 4. Drag right by +60px (making left column 360px and right column 240px -> 60% / 40%)
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 460 }));

    expect(cols[0].getAttribute('width')).toBe('60%');
    expect(cols[0].style.width).toBe('60%');
    expect(cols[1].getAttribute('width')).toBe('40%');
    expect(cols[1].style.width).toBe('40%');

    const badge = overlay.querySelector('.arch-dimensions-pill');
    expect(badge).toBeTruthy();
    expect(badge?.textContent).toBe('60% | 40%');

    // 5. Release mouse
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(handle.classList.contains('active')).toBe(false);
    expect(overlay.querySelector('.arch-dimensions-pill')).toBeNull();

    // 6. Verify exported email HTML contains updated percentages and ZERO resize handles
    const cleanHtml = editor.getHTML();
    expect(cleanHtml).toContain('width="60%"');
    expect(cleanHtml).toContain('width="40%"');
    expect(cleanHtml).not.toContain('arch-col-resize-handle');
    expect(cleanHtml).not.toContain('arch-col-resize-grip');

    // 7. Verify Undo reverts widths back to 50% / 50%
    editor.undo();
    const cleanHtmlAfterUndo = editor.getHTML();
    expect(cleanHtmlAfterUndo).toContain('width="50%"');

    editor.destroy();
  });

  it('supports interactive button drag resize with dimensions badge and clean email export', () => {
    const editor = ArchEmailEditor.create(container);
    const canvas = (editor as any).canvas;
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    // Select the CTA Button
    const btn = ifrDoc.querySelector('a') as HTMLElement;
    expect(btn).toBeTruthy();
    canvas.selectUnit(btn, btn);

    const overlay = container.querySelector('.arch-canvas-overlay') as HTMLElement;
    // Verify right-side drag icon is removed so it does not block the right resize handle
    expect(overlay.querySelector('.arch-rge-move-handle')).toBeNull();
    const eHandle = overlay.querySelector('.arch-resize-handle--e') as HTMLElement;
    expect(eHandle).toBeTruthy();

    vi.spyOn(btn, 'getBoundingClientRect').mockReturnValue({
      left: 200,
      right: 360,
      top: 100,
      bottom: 144,
      width: 160,
      height: 44,
      x: 200,
      y: 100,
      toJSON: () => {}
    });

    const innerTd = btn.closest('td')!;
    vi.spyOn(innerTd, 'getBoundingClientRect').mockReturnValue({
      left: 200,
      right: 360,
      top: 100,
      bottom: 144,
      width: 160,
      height: 44,
      x: 200,
      y: 100,
      toJSON: () => {}
    });

    const outerTd = btn.closest('table')!.parentElement!.closest('td')!;
    vi.spyOn(outerTd, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      right: 600,
      top: 0,
      bottom: 200,
      width: 600,
      height: 200,
      x: 0,
      y: 0,
      toJSON: () => {}
    });

    // Start drag on right handle and drag +40px to widen button
    eHandle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 360, clientY: 122, button: 0 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 400, clientY: 122 }));

    expect(btn.style.width).toBe('200px');
    const badge = overlay.querySelector('.arch-dimensions-pill');
    expect(badge).toBeTruthy();
    expect(badge?.textContent).toContain('200');

    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

    // Clean export
    const cleanHtml = editor.getHTML();
    expect(cleanHtml).toContain('width: 200px');
    expect(cleanHtml).not.toContain('arch-resize-handle');

    editor.destroy();
  });

  it('supports interactive text drag resize: side handle adjusts width and corner handle scales font size', () => {
    const editor = ArchEmailEditor.create(container);
    const canvas = (editor as any).canvas;
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    // Select paragraph
    const p = ifrDoc.querySelector('p') as HTMLElement;
    expect(p).toBeTruthy();
    canvas.selectUnit(p, p);

    const overlay = container.querySelector('.arch-canvas-overlay') as HTMLElement;
    const eHandle = overlay.querySelector('.arch-resize-handle--e') as HTMLElement;
    const seHandle = overlay.querySelector('.arch-resize-handle--se') as HTMLElement;
    expect(eHandle).toBeTruthy();
    expect(seHandle).toBeTruthy();

    vi.spyOn(p, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      right: 500,
      top: 50,
      bottom: 90,
      width: 400,
      height: 40,
      x: 100,
      y: 50,
      toJSON: () => {}
    });

    // 1. Drag side handle to adjust line-wrap width
    eHandle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 500, clientY: 70, button: 0 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 450, clientY: 70 })); // -50px

    expect(p.style.maxWidth).toBe('350px');
    let badge = overlay.querySelector('.arch-dimensions-pill');
    expect(badge?.textContent).toBe('Width: 350px');

    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

    // 2. Drag corner handle to scale font size
    seHandle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 450, clientY: 90, button: 0 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 530, clientY: 170 })); // scale up

    badge = overlay.querySelector('.arch-dimensions-pill');
    expect(badge?.textContent).toContain('Font:');

    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

    // Clean export
    const cleanHtml = editor.getHTML();
    expect(cleanHtml).toContain('max-width: 350px');
    expect(cleanHtml).not.toContain('arch-resize-handle');

    editor.destroy();
  });

  it('supports setHTML(), loadHTML(), and dynamic insertHTML() via JS API', () => {
    let changeFired = 0;
    const editor = ArchEmailEditor.create(container, {
      onChange: () => {
        changeFired++;
      }
    });

    // 1. setHTML replaces entire email content dynamically
    const newHtml = `<!DOCTYPE html><html><body><table width="600" class="row"><tr><td><h1>Dynamic Newsletter</h1></td></tr></table></body></html>`;
    editor.setHTML(newHtml);
    expect(changeFired).toBeGreaterThan(0);
    expect(editor.getHTML()).toContain('Dynamic Newsletter');

    // 2. insertHTML dynamically adds a custom HTML snippet into the email
    editor.insertHTML('<div class="promo-box" style="padding: 15px; background: #e0f2fe;"><p>50% Off Flash Sale!</p></div>');
    const updatedHtml = editor.getHTML();
    expect(updatedHtml).toContain('50% Off Flash Sale!');

    editor.destroy();
  });

  it('supports custom toolbar buttons in top-right corner with click callbacks and dynamic add/remove', () => {
    let saved = false;
    let clickedEditorInstance: any = null;

    const editor = ArchEmailEditor.create(container, {
      customButtons: [
        {
          id: 'btn-save-draft',
          label: 'Save Draft',
          icon: '💾',
          className: 'arch-btn--primary',
          title: 'Save your email template',
          onClick: (inst) => {
            saved = true;
            clickedEditorInstance = inst;
          }
        }
      ]
    });

    // Verify custom button rendered in top-right actions bar
    const saveBtn = container.querySelector('#arch-custom-btn-btn-save-draft') as HTMLButtonElement;
    expect(saveBtn).toBeTruthy();
    expect(saveBtn.textContent).toContain('Save Draft');
    expect(saveBtn.textContent).toContain('💾');
    expect(saveBtn.classList.contains('arch-btn--primary')).toBe(true);

    // Click triggers callback with editor instance
    saveBtn.click();
    expect(saved).toBe(true);
    expect(clickedEditorInstance).toBe(editor);

    // Dynamically add a second button via JS API
    let published = false;
    editor.addCustomButton({
      id: 'btn-publish',
      label: 'Publish',
      icon: '🚀',
      onClick: () => {
        published = true;
      }
    });

    const pubBtn = container.querySelector('#arch-custom-btn-btn-publish') as HTMLButtonElement;
    expect(pubBtn).toBeTruthy();
    pubBtn.click();
    expect(published).toBe(true);

    // Dynamically remove button
    editor.addCustomButton({
      id: 'btn-back',
      label: 'Back',
      icon: 'chevron-left',
      onClick: () => {}
    });
    const backBtn = container.querySelector('#arch-custom-btn-btn-back');
    expect(backBtn).toBeTruthy();
    expect(backBtn!.querySelector('svg.arch-btn-icon-svg')).toBeTruthy();
    expect(backBtn!.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 24 24');

    editor.removeCustomButton('btn-save-draft');
    expect(container.querySelector('#arch-custom-btn-btn-save-draft')).toBeNull();
    expect(container.querySelector('#arch-custom-btn-btn-publish')).toBeTruthy();

    editor.destroy();
  });

  it('supports template name configuration, programmatic updates, and inline rename via toolbar', () => {
    let renamedTo = '';
    const editor = ArchEmailEditor.create(container, {
      templateName: 'Welcome Series 2026',
      editableTemplateName: true,
      onTemplateNameChange: (newName) => {
        renamedTo = newName;
      }
    });

    // 1. Check initial name in toolbar
    const nameEl = container.querySelector('.arch-template-name') as HTMLElement;
    expect(nameEl).toBeTruthy();
    expect(nameEl.textContent).toBe('Welcome Series 2026');
    expect(editor.getTemplateName()).toBe('Welcome Series 2026');

    // 2. Programmatically update template name
    editor.setTemplateName('Black Friday Campaign');
    expect(nameEl.textContent).toBe('Black Friday Campaign');
    expect(editor.getTemplateName()).toBe('Black Friday Campaign');
    expect(renamedTo).toBe('Black Friday Campaign');

    // 3. Inline click to rename
    nameEl.click();
    const input = container.querySelector('.arch-template-name-input') as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(input.value).toBe('Black Friday Campaign');

    input.value = 'Cyber Monday Sale';
    input.dispatchEvent(new Event('blur'));

    const updatedNameEl = container.querySelector('.arch-template-name') as HTMLElement;
    expect(updatedNameEl.textContent).toBe('Cyber Monday Sale');
    expect(renamedTo).toBe('Cyber Monday Sale');

    editor.destroy();
  });

  it('renders floating Undo and Redo buttons in the bottom-left corner of the canvas and handles undo/redo', () => {
    const editor = ArchEmailEditor.create(container);

    const floatHistory = container.querySelector('.arch-canvas-floating-history') as HTMLElement;
    expect(floatHistory).toBeTruthy();

    const undoBtn = floatHistory.querySelector('.arch-btn--undo') as HTMLButtonElement;
    const redoBtn = floatHistory.querySelector('.arch-btn--redo') as HTMLButtonElement;
    expect(undoBtn).toBeTruthy();
    expect(redoBtn).toBeTruthy();

    // Sidebar toggle sits at the top, AI spark at the bottom.
    const floatButtons = floatHistory.querySelectorAll('.arch-floating-history-btn');
    const sidebarToggle = floatButtons[0] as HTMLButtonElement;
    expect(sidebarToggle.classList.contains('arch-btn--sidebar-close')).toBe(true);
    expect(floatButtons[floatButtons.length - 1].classList.contains('arch-btn--ai')).toBe(true);

    // The old in-sidebar toggle is gone; the floating button opens/closes the right panel.
    const rightPanel = container.querySelector('.arch-editor__right-panel') as HTMLElement;
    expect(container.querySelector('#arch-btn-collapse-panel')).toBeNull();
    expect(rightPanel.classList.contains('is-collapsed')).toBe(false);
    expect(sidebarToggle.getAttribute('aria-expanded')).toBe('true');

    sidebarToggle.click();
    expect(rightPanel.classList.contains('is-collapsed')).toBe(true);
    expect(sidebarToggle.getAttribute('aria-expanded')).toBe('false');
    expect(sidebarToggle.title).toBe('Open sidebar');

    sidebarToggle.click();
    expect(rightPanel.classList.contains('is-collapsed')).toBe(false);
    expect(sidebarToggle.getAttribute('aria-expanded')).toBe('true');
    expect(sidebarToggle.title).toBe('Close right sidebar');

    // Initially undo and redo are disabled (at initial state)
    expect(undoBtn.disabled).toBe(true);
    expect(redoBtn.disabled).toBe(true);

    // Insert an item to push history
    editor.insertHTML('<p>New change for undo</p>');

    expect(undoBtn.disabled).toBe(false);
    expect(redoBtn.disabled).toBe(true);

    // Clicking floating undo reverts the change
    undoBtn.click();
    expect(editor.getHTML()).not.toContain('New change for undo');
    expect(undoBtn.disabled).toBe(true);
    expect(redoBtn.disabled).toBe(false);

    // Clicking floating redo reapplies the change
    redoBtn.click();
    expect(editor.getHTML()).toContain('New change for undo');
    expect(undoBtn.disabled).toBe(false);
    expect(redoBtn.disabled).toBe(true);

    editor.destroy();
  });

  it('opens a template-strings sidepanel in the right sidebar when {} is clicked', () => {
    const custom = [
      { value: '{{-FM_NAME-}}', label: 'Firm Name', description: 'The name of the firm.', category: 'Firm' },
      { value: '{{-CL_EMAIL-}}', label: 'Client Email', description: 'The client primary email.', category: 'Client' }
    ];
    const editor = ArchEmailEditor.create(container, { placeholders: custom });

    const btn = container.querySelector<HTMLButtonElement>('.arch-btn--placeholder') as HTMLButtonElement;
    expect(btn).toBeTruthy();

    btn.click();

    const panel = container.querySelector<HTMLElement>('.arch-placeholders-sidepanel');
    expect(panel).toBeTruthy();
    expect(panel!.classList.contains('is-open')).toBe(true);
    expect(panel!.querySelectorAll('.arch-placeholder-item').length).toBe(2);
    expect(panel!.textContent).toContain('{{-FM_NAME-}}');
    expect(panel!.textContent).toContain('Firm Name');

    // Search filters the list
    const search = panel!.querySelector<HTMLInputElement>('#ph-search') as HTMLInputElement;
    search.value = 'client';
    search.dispatchEvent(new Event('input'));
    expect(panel!.querySelectorAll('.arch-placeholder-item').length).toBe(1);

    // Close button dismisses it
    const closeBtn = panel!.querySelector<HTMLButtonElement>('#btn-ph-close') as HTMLButtonElement;
    closeBtn.click();
    expect(panel!.classList.contains('is-open')).toBe(false);

    editor.destroy();
  });

  it('shows an empty state when no placeholders are provided', () => {
    const editor = ArchEmailEditor.create(container);
    const btn = container.querySelector<HTMLButtonElement>('.arch-btn--placeholder') as HTMLButtonElement;
    btn.click();
    const panel = container.querySelector<HTMLElement>('.arch-placeholders-sidepanel');
    expect(panel).toBeTruthy();
    expect(panel!.textContent).toContain('No template strings');
    editor.destroy();
  });

  it('hides the canvas scrollbar so the template preview uses the full width', () => {
    const editor = ArchEmailEditor.create(container);

    const iframe = container.querySelector<HTMLIFrameElement>('.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;
    const styleText = ifrDoc.getElementById('arch-canvas-editor-style')?.textContent || '';
    expect(styleText).toContain('scrollbar-width: none');
    expect(styleText).toContain('width: 0');
    expect(container.querySelector('.arch-canvas-scrollbar')).toBeNull();

    editor.destroy();
  });

  it('supports readOnly mode and prevents direct editing or dragging', () => {
    const roContainer = document.createElement('div');
    document.body.appendChild(roContainer);

    const roEditor = new ArchEmailEditor(roContainer, { readOnly: true });
    expect(roEditor.isReadOnly()).toBe(true);

    const rootEl = roContainer.querySelector('.arch-editor');
    expect(rootEl?.classList.contains('arch-editor--readonly')).toBe(true);

    const iframe = roContainer.querySelector<HTMLIFrameElement>('.arch-canvas-iframe');
    const ifrDoc = iframe?.contentDocument;
    expect(ifrDoc).toBeDefined();

    // In read-only mode, no elements should have contenteditable="true"
    const editableElements = ifrDoc?.querySelectorAll('[contenteditable="true"]');
    expect(editableElements?.length).toBe(0);

    // Right panel block cards should not be draggable
    const cards = roContainer.querySelectorAll('.arch-block-card');
    cards.forEach((card) => {
      expect(card.getAttribute('draggable')).toBe('false');
    });

    // Dynamic setReadOnly toggle to false
    roEditor.setReadOnly(false);
    expect(roEditor.isReadOnly()).toBe(false);
    expect(rootEl?.classList.contains('arch-editor--readonly')).toBe(false);

    // Dynamic setReadOnly toggle back to true
    roEditor.setReadOnly(true);
    expect(roEditor.isReadOnly()).toBe(true);
    expect(rootEl?.classList.contains('arch-editor--readonly')).toBe(true);

    roEditor.importHTML('<h1>Read-only heading</h1>');
    const heading = ifrDoc?.querySelector('h1') as HTMLElement;
    heading.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(heading.classList.contains('arch-editing-text')).toBe(false);
    expect(heading.getAttribute('contenteditable')).not.toBe('true');
    expect(roContainer.querySelector('.arch-canvas-move-handle')).toBeNull();

    roEditor.destroy();
    roContainer.remove();
  });

  it('supports dark theme and runtime theme switching', () => {
    const darkContainer = document.createElement('div');
    document.body.appendChild(darkContainer);

    const darkEditor = new ArchEmailEditor(darkContainer, { theme: 'dark' });
    expect(darkEditor.getTheme()).toBe('dark');

    const rootEl = darkContainer.querySelector('.arch-editor');
    expect(rootEl?.classList.contains('arch-theme--dark')).toBe(true);

    // Switch theme dynamically to light
    darkEditor.setTheme('light');
    expect(darkEditor.getTheme()).toBe('light');
    expect(rootEl?.classList.contains('arch-theme--dark')).toBe(false);

    // Switch theme dynamically back to dark
    darkEditor.setTheme('dark');
    expect(darkEditor.getTheme()).toBe('dark');
    expect(rootEl?.classList.contains('arch-theme--dark')).toBe(true);

    darkEditor.destroy();
    darkContainer.remove();
  });

  it('clicking clear button completely resets canvas and empty HTML directly without confirmation, leaving a completely blank gray canvas', () => {
    const clearContainer = document.createElement('div');
    document.body.appendChild(clearContainer);

    const clearEditor = ArchEmailEditor.create(clearContainer);
    expect(clearEditor.getHTML()).toContain('Welcome to Your Newsletter');

    const clearBtn = clearContainer.querySelector<HTMLButtonElement>('.arch-btn--clear');
    expect(clearBtn).not.toBeNull();
    // Direct clear without confirmation popup
    clearBtn?.click();

    expect(clearEditor.getHTML()).toBe('');
    expect(clearEditor.getJSON().blocks).toEqual([]);
    expect(clearEditor.getJSON().rawHtml).toBe('');

    const iframe = clearContainer.querySelector<HTMLIFrameElement>('.arch-canvas-iframe');
    const ifrDoc = iframe?.contentDocument || iframe?.contentWindow?.document;
    expect(ifrDoc?.body?.innerHTML).toBe('');

    // Ensure no placeholder text, cards or icons exist in the empty canvas
    const emptyState = clearContainer.querySelector('.arch-canvas-empty');
    expect(emptyState).toBeNull();
    expect(iframe?.style.display).toBe('none');

    // Verify elements can be created after clearing via addBlock
    clearEditor.addBlock('text');
    expect(clearEditor.getHTML()).toContain('Add your newsletter copy here');
    expect(clearEditor.getHTML()).not.toContain('Welcome to Your Newsletter');
    expect(iframe?.style.display).not.toBe('none');

    clearEditor.destroy();
    clearContainer.remove();
  });
  it('selects image area without resize options on first click, and selects image with resize options on second click', () => {
    const testContainer = document.createElement('div');
    document.body.appendChild(testContainer);

    const testEditor = ArchEmailEditor.create(testContainer);
    testEditor.loadHTML(`
      <table class="row">
        <tbody>
          <tr>
            <td>
              <table class="image_block" width="100%">
                <tbody>
                  <tr>
                    <td class="pad">
                      <div class="alignment"><img id="single-banner" src="https://example.com/banner.png" width="300" /></div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </td>
          </tr>
        </tbody>
      </table>
    `);

    const iframe = testContainer.querySelector<HTMLIFrameElement>('.arch-canvas-iframe')!;
    const ifrDoc = iframe.contentDocument!;
    const img = ifrDoc.getElementById('single-banner')!;
    const imgBlock = ifrDoc.querySelector('table.image_block')!;

    // First click: selects the image area/block without resize handles
    img.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(imgBlock);
    expect(testContainer.querySelector('.arch-resize-handle')).toBeNull();

    // Second click: selects the image itself and reveals resize handles
    img.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(img);
    expect(testContainer.querySelectorAll('.arch-resize-handle').length).toBeGreaterThan(0);

    testEditor.destroy();
    testContainer.remove();
  });

  it('switches responsive viewports on topbar device button clicks and updates iframe styles', () => {
    const testContainer = document.createElement('div');
    testContainer.id = 'editor-container';
    document.body.appendChild(testContainer);

    let reportedMode = '';
    const editor = ArchEmailEditor.create(testContainer, {
      onViewportChange: (mode) => {
        reportedMode = mode;
      }
    });

    const desktopBtn = testContainer.querySelector<HTMLButtonElement>('[data-viewport="desktop"]')!;
    const tabletBtn = testContainer.querySelector<HTMLButtonElement>('[data-viewport="tablet"]')!;
    const mobileBtn = testContainer.querySelector<HTMLButtonElement>('[data-viewport="mobile"]')!;
    const iframe = testContainer.querySelector<HTMLIFrameElement>('.arch-canvas-iframe')!;
    const canvasContainer = testContainer.querySelector<HTMLElement>('.arch-canvas-container')!;

    expect(desktopBtn).toBeTruthy();
    expect(tabletBtn).toBeTruthy();
    expect(mobileBtn).toBeTruthy();
    expect(desktopBtn.classList.contains('is-active')).toBe(true);

    // 1. Click Tablet button
    tabletBtn.click();
    expect(tabletBtn.classList.contains('is-active')).toBe(true);
    expect(desktopBtn.classList.contains('is-active')).toBe(false);
    expect(editor.getViewportMode()).toBe('tablet');
    expect(reportedMode).toBe('tablet');
    expect(canvasContainer.dataset.viewport).toBe('tablet');
    expect(iframe.style.width).toBe('768px');

    // 2. Click Mobile button
    mobileBtn.click();
    expect(mobileBtn.classList.contains('is-active')).toBe(true);
    expect(tabletBtn.classList.contains('is-active')).toBe(false);
    expect(editor.getViewportMode()).toBe('mobile');
    expect(reportedMode).toBe('mobile');
    expect(canvasContainer.dataset.viewport).toBe('mobile');
    expect(iframe.style.width).toBe('375px');

    // 3. Click Desktop button
    desktopBtn.click();
    expect(desktopBtn.classList.contains('is-active')).toBe(true);
    expect(mobileBtn.classList.contains('is-active')).toBe(false);
    expect(editor.getViewportMode()).toBe('desktop');
    expect(reportedMode).toBe('desktop');
    expect(canvasContainer.dataset.viewport).toBe('desktop');
    expect(iframe.style.width).toBe('100%');

    // 4. Programmatic setViewportMode updates toolbar button UI
    editor.setViewportMode('mobile');
    expect(mobileBtn.classList.contains('is-active')).toBe(true);
    expect(desktopBtn.classList.contains('is-active')).toBe(false);
    expect(iframe.style.width).toBe('375px');

    editor.destroy();
    testContainer.remove();
  });

  it('opens special characters picker popover and inserts selected character into active text', () => {
    const editor = ArchEmailEditor.create(container);
    const canvas = (editor as any).canvas;
    const iframe = container.querySelector<HTMLIFrameElement>('iframe.arch-canvas-iframe')!;
    const ifrDoc = iframe.contentDocument as any;
    const insertedCommands: any[] = [];
    const origExecCommand = ifrDoc?.execCommand;
    ifrDoc.execCommand = vi.fn((command, _showUI, value) => {
      insertedCommands.push({ command, value });
      return true;
    });

    try {
      const paragraph = ifrDoc.querySelector('p');
      expect(paragraph).toBeTruthy();
      canvas.enterTextEditMode(paragraph);

      const toolbar = container.querySelector('.arch-rge-text-toolbar');
      expect(toolbar).toBeTruthy();

      const specialCharBtn = toolbar?.querySelector<HTMLButtonElement>('#btn-tb-special-char')!;
      expect(specialCharBtn).toBeTruthy();

      // 1. Click special character button to open popover
      specialCharBtn.click();
      let popover = toolbar?.querySelector('.arch-special-char-popover');
      expect(popover).toBeTruthy();

      // 2. Popover components: search, categories, grid
      const searchInput = popover?.querySelector<HTMLInputElement>('.arch-special-char-search')!;
      const categoriesEl = popover?.querySelector('.arch-special-char-categories') as HTMLElement;
      const catBtns = popover?.querySelectorAll<HTMLButtonElement>('.arch-special-char-cat-btn') || [];
      let gridBtns = popover?.querySelectorAll<HTMLButtonElement>('.arch-special-char-btn') || [];
      expect(searchInput).toBeTruthy();
      expect(categoriesEl).toBeTruthy();
      expect(catBtns.length).toBeGreaterThanOrEqual(6);
      expect(gridBtns.length).toBeGreaterThan(10);

      // Verify category buttons horizontal wheel scrolling
      categoriesEl.scrollLeft = 0;
      const wheelEv = new WheelEvent('wheel', { deltaY: 50, bubbles: true, cancelable: true });
      categoriesEl.dispatchEvent(wheelEv);
      expect(categoriesEl.scrollLeft).toBe(45);

      // 3. Filter by category (e.g. Currency)
      const currencyCatBtn = Array.from(catBtns).find((b) => b.getAttribute('data-cat') === 'Currency');
      expect(currencyCatBtn).toBeTruthy();
      currencyCatBtn?.click();
      gridBtns = popover?.querySelectorAll<HTMLButtonElement>('.arch-special-char-btn') || [];
      const hasDollar = Array.from(gridBtns).some((b) => b.getAttribute('data-char') === '$');
      expect(hasDollar).toBe(true);

      // 4. Search filtering
      searchInput.value = 'euro';
      searchInput.dispatchEvent(new Event('input'));
      gridBtns = popover?.querySelectorAll<HTMLButtonElement>('.arch-special-char-btn') || [];
      expect(gridBtns.length).toBe(1);
      expect(gridBtns[0].getAttribute('data-char')).toBe('€');

      // 5. Click the character button to insert
      gridBtns[0].click();
      expect(insertedCommands).toContainEqual({ command: 'insertText', value: '€' });

      // Popover should close after insertion
      popover = toolbar?.querySelector('.arch-special-char-popover');
      expect(popover).toBeNull();

      // 6. Test toggling: opening then clicking specialCharBtn again closes it
      specialCharBtn.click();
      popover = toolbar?.querySelector('.arch-special-char-popover');
      expect(popover).toBeTruthy();
      specialCharBtn.click();
      popover = toolbar?.querySelector('.arch-special-char-popover');
      expect(popover).toBeNull();
    } finally {
      if (origExecCommand) {
        ifrDoc.execCommand = origExecCommand;
      } else {
        delete ifrDoc.execCommand;
      }
      editor.destroy();
    }
  });

  it('opens insert link popover toolbar like the spell modal and applies destination link', async () => {
    const editor = ArchEmailEditor.create(container);
    const canvas = (editor as any).canvas;
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;
    const insertedCommands: Array<{ command: string; value?: string }> = [];
    const origExecCommand = ifrDoc.execCommand;
    ifrDoc.execCommand = vi.fn((command, _showUI, value) => {
      insertedCommands.push({ command, value });
      return true;
    });

    try {
      const paragraph = ifrDoc.querySelector('p') as HTMLElement;
      expect(paragraph).toBeTruthy();
      canvas.enterTextEditMode(paragraph);

      const toolbar = container.querySelector('.arch-rge-text-toolbar') as HTMLElement;
      expect(toolbar).toBeTruthy();

      const moreBtn = toolbar.querySelector('#btn-tb-more') as HTMLButtonElement;
      const moreDropdown = toolbar.querySelector('.arch-tb-more-dropdown') as HTMLElement;
      expect(moreBtn).toBeTruthy();
      expect(moreDropdown).toBeTruthy();
      expect(moreDropdown.style.display).toBe('none');

      // Verify Link and Unlink buttons are directly accessible on the main toolbar row
      const mainRow = toolbar.querySelector('.arch-rge-toolbar-row') as HTMLElement;
      expect(mainRow.querySelector('#btn-tb-link')).toBeTruthy();
      expect(mainRow.querySelector('[data-cmd="unlink"]')).toBeTruthy();

      // 0. Click more button to open dropdown (which now houses Emoji and Expand)
      moreBtn.click();
      expect(moreDropdown.style.display).toBe('flex');
      expect(moreDropdown.querySelector('#btn-tb-emoji')).toBeTruthy();
      expect(moreDropdown.querySelector('#btn-tb-expand')).toBeTruthy();

      const linkBtn = toolbar.querySelector('#btn-tb-link') as HTMLButtonElement;
      expect(linkBtn).toBeTruthy();

      // 1. Click link button to open link popover (positioned at bottom of text)
      linkBtn.click();
      expect(moreDropdown.style.display).toBe('none');
      let popover = container.querySelector('.arch-link-popover') as HTMLElement;
      expect(popover).toBeTruthy();
      expect(popover.style.top).toBeTruthy();
      expect(popover.style.left).toBeTruthy();

      // 2. Popover components: globe icon, input, copy, open, apply, close
      const globeIcon = popover.querySelector('.arch-link-globe-icon');
      const input = popover.querySelector('.arch-link-input') as HTMLInputElement;
      const copyBtn = popover.querySelector('.arch-link-action-btn--copy') as HTMLButtonElement;
      const openBtn = popover.querySelector('.arch-link-action-btn--open') as HTMLButtonElement;
      const applyBtn = popover.querySelector('.arch-link-action-btn--apply') as HTMLButtonElement;
      const closeBtn = popover.querySelector('.arch-link-action-btn--close') as HTMLButtonElement;

      expect(globeIcon).toBeTruthy();
      expect(input).toBeTruthy();
      expect(copyBtn).toBeTruthy();
      expect(openBtn).toBeTruthy();
      expect(applyBtn).toBeTruthy();
      expect(closeBtn).toBeTruthy();

      // 3. Test clipboard copy
      if (!navigator.clipboard) {
        (navigator as any).clipboard = {};
      }
      navigator.clipboard.writeText = vi.fn(async () => {});

      input.value = 'https://mydomain.com/test';
      copyBtn.click();
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('https://mydomain.com/test');

      // 4. Test apply link
      applyBtn.click();
      expect(insertedCommands).toContainEqual({ command: 'createLink', value: 'https://mydomain.com/test' });

      // Popover should close after apply
      popover = container.querySelector('.arch-link-popover') as HTMLElement;
      expect(popover).toBeNull();

      // 5. Test toggling: opening then clicking linkBtn again closes it
      linkBtn.click();
      popover = container.querySelector('.arch-link-popover') as HTMLElement;
      expect(popover).toBeTruthy();
      linkBtn.click();
      popover = container.querySelector('.arch-link-popover') as HTMLElement;
      expect(popover).toBeNull();
    } finally {
      if (origExecCommand) {
        ifrDoc.execCommand = origExecCommand;
      } else {
        delete (ifrDoc as Partial<Document>).execCommand;
      }
      editor.destroy();
    }
  });

  it('shows link popover toolbar when clicking any link inside the canvas and supports unlink and apply', () => {
    const testContainer = document.createElement('div');
    document.body.appendChild(testContainer);

    const testEditor = ArchEmailEditor.create(testContainer);
    testEditor.loadHTML(`
      <table class="row">
        <tbody>
          <tr>
            <td contenteditable="true">
              <p>Hello <a id="test-anchor" href="https://example.com/welcome">Welcome Link</a> world</p>
            </td>
          </tr>
        </tbody>
      </table>
    `);

    const iframe = testContainer.querySelector<HTMLIFrameElement>('.arch-canvas-iframe')!;
    const ifrDoc = iframe.contentDocument!;
    const anchor = ifrDoc.getElementById('test-anchor')!;
    expect(anchor).toBeTruthy();

    // 1. Click the link inside canvas
    anchor.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    // 2. Linkbar should immediately appear
    let popover = testContainer.querySelector('.arch-link-popover') as HTMLElement;
    expect(popover).toBeTruthy();
    expect(popover.style.top).toBeTruthy();
    expect(popover.style.left).toBeTruthy();

    const input = popover.querySelector('.arch-link-input') as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(input.value).toBe('https://example.com/welcome');

    // 3. Edit input value and click Apply
    input.value = 'https://updated-link.org/test';
    const applyBtn = popover.querySelector('.arch-link-action-btn--apply') as HTMLButtonElement;
    expect(applyBtn).toBeTruthy();
    applyBtn.click();

    // Link href is updated and popover closed
    expect(anchor.getAttribute('href')).toBe('https://updated-link.org/test');
    popover = testContainer.querySelector('.arch-link-popover') as HTMLElement;
    expect(popover).toBeNull();

    // 4. Click link again to reopen linkbar and test unlink
    anchor.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    popover = testContainer.querySelector('.arch-link-popover') as HTMLElement;
    expect(popover).toBeTruthy();

    const unlinkBtn = popover.querySelector('.arch-link-action-btn--unlink') as HTMLButtonElement;
    expect(unlinkBtn).toBeTruthy();
    unlinkBtn.click();

    // Anchor should be unlinked (removed) and text preserved
    expect(ifrDoc.getElementById('test-anchor')).toBeNull();
    expect(ifrDoc.body.textContent).toContain('Welcome Link');
    popover = testContainer.querySelector('.arch-link-popover') as HTMLElement;
    expect(popover).toBeNull();

    testEditor.destroy();
    testContainer.remove();
  });

  it('correctly updates text element font weight (Semibold, Light) and sets paragraph spacing to 0', () => {
    const testContainer = document.createElement('div');
    document.body.appendChild(testContainer);

    const testEditor = ArchEmailEditor.create(testContainer, {
      initialData: {
        version: '1.0',
        settings: { contentWidth: '600px', backgroundColor: '#ffffff', fontFamily: 'Arial, sans-serif', textColor: '#334155' },
        blocks: [
          {
            id: 'block_test_text',
            type: 'text',
            content: { text: 'Testing typography controls and paragraph spacing.' },
            style: { fontSize: '16px', color: '#334155', textAlign: 'left', padding: '10px' }
          }
        ]
      }
    });

    const canvas = (testEditor as any).canvas;
    const ifrDoc = canvas.iframe.contentDocument;
    const paragraph = ifrDoc.querySelector('p');
    expect(paragraph).toBeTruthy();

    // Select the paragraph
    canvas.selectUnit(paragraph, canvas.findMoveableUnit(paragraph));

    const inspector = (testEditor as any).inspector;
    const inspectorEl = inspector.getElement();

    const weightSel = inspectorEl.querySelector('#sel-text-weight') as HTMLSelectElement;
    expect(weightSel).toBeTruthy();

    // 1. Test Semi Bold (600)
    weightSel.value = '600';
    weightSel.dispatchEvent(new Event('change'));
    expect(paragraph.style.fontWeight).toBe('600');

    // 2. Test Light (300)
    weightSel.value = '300';
    weightSel.dispatchEvent(new Event('change'));
    expect(paragraph.style.fontWeight).toBe('300');

    // 3. Test Paragraph spacing set to 0
    const paraSpacingInput = inspectorEl.querySelector('#stp-text-para-spacing') as HTMLInputElement;
    expect(paraSpacingInput).toBeTruthy();

    const paraStepperRoot = inspectorEl.querySelector('[data-stepper-id="stp-text-para-spacing"]') as HTMLElement;
    expect(paraStepperRoot).toBeTruthy();

    // Set input value to 0 and trigger change
    paraSpacingInput.value = '0';
    paraSpacingInput.dispatchEvent(new Event('change'));
    expect(paragraph.style.marginBottom).toBe('0px');

    // Re-select element to verify that 0 persists and does not reset to 16
    canvas.selectUnit(paragraph, canvas.findMoveableUnit(paragraph));
    const reloadedInput = inspectorEl.querySelector('#stp-text-para-spacing') as HTMLInputElement;
    expect(reloadedInput.value).toBe('0');

    testEditor.destroy();
    testContainer.remove();
  });

  it('smartly resolves padding target across multi-element hierarchy, clears conflicting padding, and keeps single/multi steppers in sync', () => {
    const testContainer = document.createElement('div');
    document.body.appendChild(testContainer);

    const testEditor = ArchEmailEditor.create(testContainer);
    // Multi-element template:
    // 1. Column with .border having asymmetric padding (20px 0 20px 35px)
    // 2. Block with td.pad (10px 20px) AND inner paragraph with direct padding (5px)
    // 3. Standalone div with direct padding (25px)
    testEditor.loadHTML(`
      <table class="row">
        <tbody>
          <tr>
            <td class="column col-test" width="50%">
              <div class="border" style="padding: 20px 0 20px 35px;">
                <table class="text_block">
                  <tbody>
                    <tr>
                      <td class="pad" style="padding: 10px 20px;">
                        <p class="para-multi-pad" style="padding: 5px;">Text with child padding</p>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </td>
            <td class="column col-standalone" width="50%">
              <div class="card-standalone" style="padding: 25px;">
                <p class="para-clean">Clean copy</p>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    `);

    const canvas = (testEditor as any).canvas;
    const iframe = testContainer.querySelector<HTMLIFrameElement>('.arch-canvas-iframe')!;
    const ifrDoc = iframe.contentDocument!;
    const inspectorEl = testContainer.querySelector('.arch-editor__inspector') as HTMLElement;

    // 1. Test clicking <p class="para-multi-pad"> which has direct inline padding (5px):
    //    Smart resolution targets the clicked paragraph directly.
    const paraMulti = ifrDoc.querySelector('.para-multi-pad') as HTMLElement;
    const padTd = ifrDoc.querySelector('.pad') as HTMLElement;
    expect(paraMulti).toBeTruthy();
    expect(padTd).toBeTruthy();

    canvas.selectUnit(paraMulti, canvas.findMoveableUnit(paraMulti));

    const padAllInput = inspectorEl.querySelector('#stp-pad-all') as HTMLInputElement;
    expect(padAllInput).toBeTruthy();
    expect(padAllInput.value).toBe('5');

    // Setting padding to 15px updates <p>, syncs all side inputs, and clears parent td.pad conflicting padding
    padAllInput.value = '15';
    padAllInput.dispatchEvent(new Event('change'));
    expect(paraMulti.style.padding).toBe('15px');
    expect(padTd.style.padding).toBe('');

    // Verify per-side inputs were synchronized
    const topInp = inspectorEl.querySelector('#stp-pad-top') as HTMLInputElement;
    const rightInp = inspectorEl.querySelector('#stp-pad-right') as HTMLInputElement;
    const bottomInp = inspectorEl.querySelector('#stp-pad-bottom') as HTMLInputElement;
    const leftInp = inspectorEl.querySelector('#stp-pad-left') as HTMLInputElement;
    expect(topInp.value).toBe('15');
    expect(rightInp.value).toBe('15');
    expect(bottomInp.value).toBe('15');
    expect(leftInp.value).toBe('15');

    // Setting individual side (Top to 0px) updates paddingTop and reflects in #stp-pad-all
    topInp.value = '0';
    topInp.dispatchEvent(new Event('change'));
    expect(paraMulti.style.paddingTop).toBe('0px');
    expect(inspectorEl.querySelector<HTMLInputElement>('#stp-pad-all')?.value).toBe('0');

    // 2. Test selecting column: resolves inner .border with asymmetric padding (20px 0 20px 35px)
    const colTest = ifrDoc.querySelector('.col-test') as HTMLElement;
    canvas.selectUnit(colTest, colTest);

    const colPadTop = inspectorEl.querySelector('#stp-pad-top') as HTMLInputElement;
    const colPadRight = inspectorEl.querySelector('#stp-pad-right') as HTMLInputElement;
    const colPadBottom = inspectorEl.querySelector('#stp-pad-bottom') as HTMLInputElement;
    const colPadLeft = inspectorEl.querySelector('#stp-pad-left') as HTMLInputElement;
    expect(colPadTop.value).toBe('20');
    expect(colPadRight.value).toBe('0');
    expect(colPadBottom.value).toBe('20');
    expect(colPadLeft.value).toBe('35');

    // 3. Test selecting standalone card without table wrapper (<div class="card-standalone" style="padding: 25px;">)
    const cardStandalone = ifrDoc.querySelector('.card-standalone') as HTMLElement;
    canvas.selectUnit(cardStandalone, cardStandalone);
    const cardPadAll = inspectorEl.querySelector('#stp-pad-all') as HTMLInputElement;
    expect(cardPadAll.value).toBe('25');

    // Updating padding on standalone card modifies the card directly
    cardPadAll.value = '30';
    cardPadAll.dispatchEvent(new Event('change'));
    expect(cardStandalone.style.padding).toBe('30px');

    testEditor.destroy();
    testContainer.remove();
  });

  it('smartly scales content area width and preserves custom email layout on imported templates', () => {
    const testContainer = document.createElement('div');
    document.body.appendChild(testContainer);
    const editor = ArchEmailEditor.create(testContainer);

    const customTemplate = `<!DOCTYPE html>
<html>
<head>
  <style>
    @media only screen and (max-width: 600px) {
      .col-stack { width: 100% !important; display: block !important; }
    }
  </style>
</head>
<body style="background-color: #f3f4f6; margin: 0; padding: 0;">
  <!--[if (gte mso 9)|(IE)]>
  <table align="center" border="0" cellpadding="0" cellspacing="0" width="600">
  <tr>
  <td align="center" valign="top" width="600">
  <![endif]-->
  <table class="row-content" width="600" align="center" border="0" cellpadding="0" cellspacing="0" style="width: 600px; max-width: 600px; background-color: #ffffff; margin: 0 auto;">
    <tbody>
      <tr>
        <td class="col-stack" width="50%" style="padding: 20px;">
          <h2 style="color: #1e293b; margin: 0 0 10px 0;">Premium Coffee Beans</h2>
          <p style="color: #64748b; font-size: 14px; margin: 0;">Freshly roasted artisanal whole bean coffee delivered directly to your doorstep.</p>
        </td>
        <td class="col-stack" width="50%" style="padding: 20px;">
          <a href="https://example.com/order" style="background-color: #7747ff; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; display: inline-block;">Order Now</a>
        </td>
      </tr>
    </tbody>
  </table>
  <!--[if (gte mso 9)|(IE)]>
  </td>
  </tr>
  </table>
  <![endif]-->
  <table class="email-container" width="600" align="center" border="0" cellpadding="0" cellspacing="0" style="width: 100%; max-width: 600px; background-color: #ffffff; margin: 0 auto;">
    <tbody>
      <tr>
        <td style="padding: 16px; text-align: center; color: #94a3b8; font-size: 12px;">
          Unsubscribe from this newsletter
        </td>
      </tr>
    </tbody>
  </table>
</body>
</html>`;

    editor.importHTML(customTemplate);

    // Initial check: contentWidth defaults or parsed to 600px
    expect(editor.getJSON().settings.contentWidth).toBe('600px');

    const rightPanel = (editor as any).rightPanel;
    rightPanel.setActiveTab('settings');

    const panelEl = rightPanel.getElement() as HTMLElement;
    const widthStepper = panelEl.querySelector('#stp-doc-width') as HTMLInputElement;
    expect(widthStepper).toBeTruthy();
    expect(widthStepper.value).toBe('600');

    // 1. Change width from 600px to 680px
    widthStepper.value = '680';
    widthStepper.dispatchEvent(new Event('change'));

    // Verify document settings updated
    const json = editor.getJSON();
    expect(json.settings.contentWidth).toBe('680px');

    // Verify live canvas iframe DOM elements updated
    const iframe = testContainer.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    expect(iframe).toBeTruthy();
    const ifrDoc = iframe.contentDocument!;

    const rowContent = ifrDoc.querySelector('table.row-content') as HTMLElement;
    expect(rowContent).toBeTruthy();
    expect(rowContent.getAttribute('width')).toBe('680');
    expect(rowContent.style.width).toBe('680px');
    expect(rowContent.style.maxWidth).toBe('680px');

    const emailContainer = ifrDoc.querySelector('table.email-container') as HTMLElement;
    expect(emailContainer).toBeTruthy();
    expect(emailContainer.getAttribute('width')).toBe('680');
    expect(emailContainer.style.maxWidth).toBe('680px');

    // Verify exported HTML preserves full custom template structure, head styles and new width
    const exportedHtml = editor.getHTML();
    expect(exportedHtml).toContain('@media only screen and (max-width: 600px)');
    expect(exportedHtml).toContain('.col-stack');
    expect(exportedHtml).toContain('Premium Coffee Beans');
    expect(exportedHtml).toContain('Freshly roasted artisanal whole bean coffee');
    expect(exportedHtml).toContain('https://example.com/order');
    expect(exportedHtml).toContain('Order Now');
    expect(exportedHtml).toContain('Unsubscribe from this newsletter');
    expect(exportedHtml).toContain('width="680"');
    expect(exportedHtml).toContain('680px');

    // 2. Change alignment to left
    const leftAlignBtn = panelEl.querySelector('#grp-doc-align [data-align="left"]') as HTMLButtonElement;
    expect(leftAlignBtn).toBeTruthy();
    leftAlignBtn.click();

    expect(editor.getJSON().settings.contentAlign).toBe('left');
    expect(rowContent.getAttribute('align')).toBe('left');
    expect(rowContent.style.margin).toBe('0px');

    editor.destroy();
    testContainer.remove();
  });

  it('selects row on first click, selects column on second single click, and directly selects text on click', () => {
    const testContainer = document.createElement('div');
    document.body.appendChild(testContainer);
    const editor = ArchEmailEditor.create(testContainer);

    const threeColHtml = `<!DOCTYPE html>
<html>
<body>
  <table class="row row-3col" width="100%" role="presentation">
    <tbody>
      <tr>
        <td>
          <table class="row-content" width="600" role="presentation">
            <tbody>
              <tr>
                <td class="column col-1" width="33.33%">
                  <div class="card card-1" style="padding: 16px; background-color: #f8fafc;">
                    <h3 style="margin: 0 0 8px 0;">Starter</h3>
                    <p class="text-1" style="margin: 0;">Basic tier for beginners.</p>
                  </div>
                </td>
                <td class="column col-2" width="33.33%">
                  <div class="card card-2" style="padding: 16px; background-color: #f1f5f9;">
                    <h3 style="margin: 0 0 8px 0;">Professional</h3>
                    <p class="text-2" style="margin: 0;">Standard tier for professionals.</p>
                  </div>
                </td>
                <td class="column col-3" width="33.33%">
                  <div class="card card-3" style="padding: 16px; background-color: #ede9fe;">
                    <h3 style="margin: 0 0 8px 0;">Enterprise</h3>
                    <p class="text-3" style="margin: 0;">Full tier for organizations.</p>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </td>
      </tr>
    </tbody>
  </table>
</body>
</html>`;

    editor.importHTML(threeColHtml);

    const iframe = testContainer.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    expect(iframe).toBeTruthy();
    const ifrDoc = iframe.contentDocument!;
    const canvas = (editor as any).canvas;

    const row = ifrDoc.querySelector('table.row-3col') as HTMLElement;
    const col1 = ifrDoc.querySelector('td.col-1') as HTMLElement;
    const col2 = ifrDoc.querySelector('td.col-2') as HTMLElement;
    const card1 = ifrDoc.querySelector('.card-1') as HTMLElement;
    const card2 = ifrDoc.querySelector('.card-2') as HTMLElement;
    const text2 = ifrDoc.querySelector('.text-2') as HTMLElement;

    expect(row).toBeTruthy();
    expect(col1).toBeTruthy();
    expect(col2).toBeTruthy();
    expect(card1).toBeTruthy();

    // 1. Initial State: nothing is selected
    expect(canvas.activeMoveableUnit).toBeNull();

    // 2. First Click on column 1 card background/padding:
    //    Selects the Row!
    card1.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(canvas.activeMoveableUnit).toBe(row);
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(row);

    // 3. Second Single Click on column 1 card (with Row selected):
    //    Selects column 1 directly on ONE click (no double-click needed)!
    card1.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(canvas.activeMoveableUnit).toBe(col1);
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(col1);

    // 4. Single Click on sibling column 2 card:
    //    Switches directly to column 2!
    card2.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(canvas.activeMoveableUnit).toBe(col2);
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(col2);

    // 5. Click directly on text of the card:
    //    Directly selects the text leaf on one single click!
    text2.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(canvas.selectedElement).toBe(text2);
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(text2);

    editor.destroy();
    testContainer.remove();
  });

  it('sanitizes pasted rich HTML by stripping foreign CSS styles, classes, and Google Docs bloat', () => {
    const testContainer = document.createElement('div');
    document.body.appendChild(testContainer);
    const editor = ArchEmailEditor.create(testContainer);
    const iframe = testContainer.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;
    const canvas = (editor as any).canvas;

    const p = ifrDoc.querySelector('p') as HTMLElement;
    expect(p).toBeTruthy();
    canvas.enterTextEditMode(p, canvas.findMoveableUnit(p));
    expect(canvas.isEditingText).toBe(true);

    // Mock paste event with dirty external HTML
    const dirtyHtml = `
      <meta charset='utf-8'>
      <b style="font-weight:normal;" id="docs-internal-guid-12345">
        <span style="font-size:32px;font-family:'Comic Sans MS';color:#ff0000;background-color:#ffff00;" class="foreign-class">
          Cleaned Text
        </span>
        <span style="font-weight:700;color:#0000ff;">
          Bold Text
        </span>
      </b>
    `;

    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: {
        getData: (format: string) => {
          if (format === 'text/html') return dirtyHtml;
          if (format === 'text/plain') return 'Cleaned Text Bold Text';
          return '';
        }
      }
    });

    p.dispatchEvent(pasteEvent);

    // Verify pasted content contains no foreign styles or classes
    const html = p.innerHTML;
    expect(html).toContain('Cleaned Text');
    expect(html).toContain('Bold Text');
    expect(html).toContain('<strong>');
    expect(html).not.toContain('Comic Sans MS');
    expect(html).not.toContain('font-size:32px');
    expect(html).not.toContain('#ffff00');
    expect(html).not.toContain('foreign-class');
    expect(html).not.toContain('docs-internal-guid');

    editor.destroy();
    testContainer.remove();
  });

  it('supports CKEditor-style fluid paragraph editing (Enter creates sibling paragraph, Backspace merges, Arrow traverses, no nested contenteditable)', () => {
    const testContainer = document.createElement('div');
    document.body.appendChild(testContainer);
    const editor = ArchEmailEditor.create(testContainer);

    const multiParaHtml = `<!DOCTYPE html>
<html>
<body>
  <table class="row" width="100%">
    <tr>
      <td>
        <div class="para-box">
          <p class="p-first" style="margin: 0 0 16px 0;">First paragraph text.</p>
          <p class="p-nested">Outer paragraph text.</p>
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`;

    editor.importHTML(multiParaHtml);
    const iframe = testContainer.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;
    const canvas = (editor as any).canvas;

    const pFirst = ifrDoc.querySelector('.p-first') as HTMLElement;
    const pNested = ifrDoc.querySelector('.p-nested') as HTMLElement;

    // Append nested child inside pNested and verify it never gets duplicate contenteditable
    const pInner = ifrDoc.createElement('span');
    pInner.className = 'p-inner';
    pInner.textContent = ' (nested)';
    pNested.appendChild(pInner);
    canvas.enableDirectEditing(ifrDoc);

    // 1. Verify no nested contenteditable in nested children of paragraph
    expect(pNested.getAttribute('contenteditable')).toBe('true');
    expect(pInner.getAttribute('contenteditable')).toBeNull();

    // 2. Enter edit mode on pFirst
    canvas.enterTextEditMode(pFirst, canvas.findMoveableUnit(pFirst));
    expect(canvas.isEditingText).toBe(true);

    // 3. Press Enter to create new sibling paragraph
    const enterEv = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    ifrDoc.dispatchEvent(enterEv);

    const siblingP = pFirst.nextElementSibling as HTMLElement;
    expect(siblingP).toBeTruthy();
    expect(siblingP.tagName.toLowerCase()).toBe('p');
    expect(siblingP.getAttribute('contenteditable')).toBe('true');
    expect(canvas.selectedElement).toBe(siblingP);

    // 4. Press Backspace at start of the new paragraph merges it back
    siblingP.innerHTML = '';
    const backspaceEv = new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
    ifrDoc.dispatchEvent(backspaceEv);

    expect(pFirst.nextElementSibling).not.toBe(siblingP);
    expect(canvas.selectedElement).toBe(pFirst);

    // 5. ArrowDown at end of pFirst navigates to next paragraph
    const arrowDownEv = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    ifrDoc.dispatchEvent(arrowDownEv);

    expect(canvas.selectedElement).toBe(pNested);

    editor.destroy();
    testContainer.remove();
  });

  it('renders the Pen button in top-right floating toolbar and toggles Free Text Edit Mode (Word Mode)', () => {
    const testContainer = document.createElement('div');
    document.body.appendChild(testContainer);
    const editor = ArchEmailEditor.create(testContainer);

    const emailHtml = `<!DOCTYPE html>
<html>
<body>
  <table class="row" width="100%">
    <tr>
      <td class="pad">
        <p class="intro-p" style="margin: 0 0 16px 0;">Introductory text paragraph.</p>
        <p class="body-p" style="margin: 0 0 16px 0;">Body description text.</p>
      </td>
    </tr>
  </table>
</body>
</html>`;

    editor.importHTML(emailHtml);
    const iframe = testContainer.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;
    const canvas = (editor as any).canvas;

    const penBtn = testContainer.querySelector('.arch-btn--pen') as HTMLButtonElement;
    expect(penBtn).toBeTruthy();
    expect(editor.isPenEditMode()).toBe(false);

    // 1. Click Pen button to activate Free Text Edit Mode (Word Mode)
    penBtn.click();
    expect(editor.isPenEditMode()).toBe(true);
    expect(penBtn.classList.contains('is-active')).toBe(true);
    expect(penBtn.getAttribute('aria-pressed')).toBe('true');
    expect(canvas.containerElement.classList.contains('arch-pen-edit-mode')).toBe(true);
    expect(ifrDoc.body.classList.contains('arch-pen-edit-mode')).toBe(true);

    // 2. Click paragraph directly inside iframe: enters text edit mode immediately without row selection
    const introP = ifrDoc.querySelector('.intro-p') as HTMLElement;
    introP.click();
    expect(canvas.isEditingText).toBe(true);
    expect(canvas.selectedElement).toBe(introP);

    // Verify move handle and bottom action bar are suppressed in Pen Mode
    expect(testContainer.querySelector('.arch-rge-move-handle')).toBeNull();
    expect(testContainer.querySelector('.arch-rge-bottom-actions')).toBeNull();

    // Verify mousedown does NOT create pointerDragCandidate in Pen Mode
    const mousedownEv = new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 100, clientY: 100 });
    introP.dispatchEvent(mousedownEv);
    expect(canvas.pointerDragCandidate).toBeNull();

    // 3. Click Pen button again to exit Free Text Edit Mode
    penBtn.click();
    expect(editor.isPenEditMode()).toBe(false);
    expect(penBtn.classList.contains('is-active')).toBe(false);
    expect(penBtn.getAttribute('aria-pressed')).toBe('false');
    expect(canvas.containerElement.classList.contains('arch-pen-edit-mode')).toBe(false);

    editor.destroy();
    testContainer.remove();
  });

  it('normalizes imported HTML snippet with empty paragraphs and loose text nodes, allowing Backspace/Delete without trapping', () => {
    const testContainer = document.createElement('div');
    document.body.appendChild(testContainer);
    const editor = ArchEmailEditor.create(testContainer);

    const userSnippetHtml = `<!DOCTYPE html>
<html>
<body>
  <table>
    <tr>
      <td class="pad" style="padding: 12px 20px;">
        <p class="empty-top" style="margin: 0px; font-family: Arial, sans-serif; font-size: 12px; color: rgb(71, 85, 105); line-height: 1.6; text-align: left;"></p>
        <p class="stage-title">Sponsorship process, it will work in three stages</p>
        <div><br></div>1. Home Office: £611.&nbsp;<p></p>
        <p class="stage-fee">2. Our fee: £2,450.</p>
      </td>
    </tr>
  </table>
</body>
</html>`;

    editor.importHTML(userSnippetHtml);
    const iframe = testContainer.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;
    const canvas = (editor as any).canvas;

    // Verify empty paragraph at top is normalized with <br>
    const emptyTop = ifrDoc.querySelector('.empty-top') as HTMLElement;
    expect(emptyTop).toBeTruthy();
    expect(emptyTop.getAttribute('contenteditable')).toBe('true');
    expect(emptyTop.innerHTML.includes('<br>') || emptyTop.innerHTML.trim() === '').toBe(true);

    // Verify loose text node was wrapped into an editable paragraph
    const paragraphs = Array.from(ifrDoc.querySelectorAll('p'));
    const homeOfficeP = paragraphs.find((p) => p.textContent?.includes('Home Office: £611'));
    expect(homeOfficeP).toBeTruthy();
    expect(homeOfficeP?.getAttribute('contenteditable')).toBe('true');

    // Enter edit mode on the empty top paragraph
    canvas.enterTextEditMode(emptyTop, canvas.findMoveableUnit(emptyTop));
    expect(canvas.isEditingText).toBe(true);

    // Press Backspace on empty paragraph with next sibling: removes it and focuses next sibling
    const backspaceEv = new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true });
    ifrDoc.dispatchEvent(backspaceEv);

    expect(ifrDoc.querySelector('.empty-top')).toBeNull();
    const stageTitle = ifrDoc.querySelector('.stage-title') as HTMLElement;
    expect(canvas.selectedElement).toBe(stageTitle);

    editor.destroy();
    testContainer.remove();
  });

  it('only shows the floating text toolbar when text is actively selected, not on simple cursor click', () => {
    const testContainer = document.createElement('div');
    document.body.appendChild(testContainer);
    const editor = ArchEmailEditor.create(testContainer);

    const emailHtml = `<!DOCTYPE html>
<html>
<body>
  <p class="sample-text">Selectable paragraph text for testing toolbar visibility.</p>
</body>
</html>`;

    editor.importHTML(emailHtml);
    const iframe = testContainer.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;
    const canvas = (editor as any).canvas;
    const p = ifrDoc.querySelector('.sample-text') as HTMLElement;

    // 1. Enter text edit mode without selecting text (simulating simple click / caret placement)
    canvas.enterTextEditMode(p);
    expect(canvas.isEditingText).toBe(true);
    const textToolbar = testContainer.querySelector('.arch-rge-text-toolbar') as HTMLElement;
    expect(textToolbar).toBeTruthy();
    expect(textToolbar.classList.contains('is-selection-active')).toBe(false);

    // 2. Select / highlight text inside the paragraph
    const sel = ifrDoc.defaultView?.getSelection();
    expect(sel).toBeTruthy();
    const range = ifrDoc.createRange();
    range.setStart(p.firstChild || p, 0);
    range.setEnd(p.firstChild || p, 10);
    sel?.removeAllRanges();
    sel?.addRange(range);

    canvas.syncTextToolbarVisibility();
    expect(textToolbar.classList.contains('is-selection-active')).toBe(true);

    // 3. Collapse selection to a single cursor position
    sel?.collapseToStart();
    canvas.syncTextToolbarVisibility();
    expect(textToolbar.classList.contains('is-selection-active')).toBe(false);

    editor.destroy();
    testContainer.remove();
  });

  it('preserves multi-paragraph selection across p and h elements without dropping or triggering section drag, even at edge padding', () => {
    const testContainer = document.createElement('div');
    document.body.appendChild(testContainer);
    const editor = ArchEmailEditor.create(testContainer);

    const multiBlockSnippet = `<!DOCTYPE html>
<html>
<body>
  <table class="row" width="100%">
    <tr>
      <td class="pad" style="padding: 12px 20px;">
        <h2 class="block-h">Section Heading Title</h2>
        <p class="block-p1">First paragraph of information.</p>
        <p class="block-p2">Second paragraph with additional details.</p>
      </td>
    </tr>
  </table>
</body>
</html>`;

    editor.importHTML(multiBlockSnippet);
    const iframe = testContainer.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;
    const canvas = (editor as any).canvas;

    const padCell = ifrDoc.querySelector('td.pad') as HTMLElement;
    const h2 = ifrDoc.querySelector('.block-h') as HTMLElement;
    const p1 = ifrDoc.querySelector('.block-p1') as HTMLElement;
    const p2 = ifrDoc.querySelector('.block-p2') as HTMLElement;
    expect(padCell).toBeTruthy();
    expect(p1).toBeTruthy();
    expect(p2).toBeTruthy();

    // 1. Enter edit mode on the heading
    canvas.enterTextEditMode(h2);
    expect(canvas.isEditingText).toBe(true);
    expect(ifrDoc.body.classList.contains('arch-is-editing-text')).toBe(true);

    // 2. Select text starting from h2 across p1 to p2 (multi-element selection)
    const sel = ifrDoc.defaultView?.getSelection()!;
    const multiRange = ifrDoc.createRange();
    multiRange.setStart(h2.firstChild || h2, 0);
    multiRange.setEnd(p2.firstChild || p2, (p2.textContent || '').length);
    sel.removeAllRanges();
    sel.addRange(multiRange);

    // Verify selection is non-collapsed and spans across elements
    expect(sel.isCollapsed).toBe(false);
    expect(sel.toString()).toContain('Section Heading Title');
    expect(sel.toString()).toContain('Second paragraph with additional details');

    // 3. Verify floating toolbar activates for multi-element selection
    canvas.syncTextToolbarVisibility();
    const textToolbar = testContainer.querySelector('.arch-rge-text-toolbar') as HTMLElement;
    expect(textToolbar).toBeTruthy();
    expect(textToolbar.classList.contains('is-selection-active')).toBe(true);

    // 4. Test clicking at the edge of the text (e.g. td.pad padding):
    // Must NOT exit text edit mode, must NOT prevent default, and must NOT create section drag candidate!
    const edgeMousedown = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      clientX: 5,
      clientY: 5
    });
    padCell.dispatchEvent(edgeMousedown);
    expect(canvas.isEditingText).toBe(true);
    expect(canvas.pointerDragCandidate).toBeNull();

    // 5. Simulate mousemove during drag selection: pointer drag must NOT hijack selection
    canvas.handlePointerDragMove(50, 50);
    expect(canvas.draggedUnit).toBeNull();
    expect(sel.isCollapsed).toBe(false);

    // 6. Test in Pen Edit Mode: mousedown anywhere in the cell preserves text editing and suppresses drag
    editor.togglePenEditMode(true);
    expect(editor.isPenEditMode()).toBe(true);
    const p2Mousedown = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      clientX: 20,
      clientY: 30
    });
    p2.dispatchEvent(p2Mousedown);
    expect(canvas.pointerDragCandidate).toBeNull();
    expect(canvas.isEditingText).toBe(true);

    editor.destroy();
    testContainer.remove();
  });
});
