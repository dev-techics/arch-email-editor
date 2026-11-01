import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ArchEmailEditor } from '../src/editor';
import { moveUnitToTarget, removeUnit, resolveCompatibleDropTarget } from '../src/engine/glue';

const SINGLE_CELL_ROW_FIXTURE = `<!DOCTYPE html><html><body>
  <table class="row"><tbody><tr><td>
    <table class="row-content"><tbody><tr><td id="empty-slot"></td></tr></tbody></table>
  </td></tr></tbody></table>
  <table class="row"><tbody><tr><td>
    <table class="row-content"><tbody><tr><td id="populated-slot">
      <table class="heading_block" id="existing"><tbody><tr><td><h2>Existing</h2></td></tr></tbody></table>
    </td></tr></tbody></table>
  </td></tr></tbody></table>
  <table class="row"><tbody><tr><td class="column">
    <table class="text_block" id="source"><tbody><tr><td><p>Move me</p></td></tr></tbody></table>
  </td></tr></tbody></table>
  <table class="row"><tbody><tr><td class="column">
    <table class="text_block" id="source-empty"><tbody><tr><td><p>Move me too</p></td></tr></tbody></table>
  </td></tr></tbody></table>
</body></html>`;

describe('Single-cell row drops', () => {
  it('resolves an empty unmarked cell as its drop slot and moves the block inside it', () => {
    const doc = new DOMParser().parseFromString(SINGLE_CELL_ROW_FIXTURE, 'text/html');
    const emptySlot = doc.querySelector('#empty-slot') as HTMLElement;
    const source = doc.querySelector('#source-empty') as HTMLElement;

    const target = resolveCompatibleDropTarget(source, emptySlot, true);

    expect(target).toBe(emptySlot);
    if (!target) throw new Error('Expected the empty cell to resolve as a drop slot');
    expect(moveUnitToTarget(source, target, 'after', true)).toBe(true);
    expect(emptySlot.contains(source)).toBe(true);
    expect(emptySlot.closest('table.row-content')?.querySelectorAll(':scope > tbody > tr')).toHaveLength(1);
  });

  it('keeps hovered block placement inside the cell without targeting wrapper cells', () => {
    const doc = new DOMParser().parseFromString(SINGLE_CELL_ROW_FIXTURE, 'text/html');
    const populatedSlot = doc.querySelector('#populated-slot') as HTMLElement;
    const source = doc.querySelector('#source') as HTMLElement;
    const sourceEmpty = doc.querySelector('#source-empty') as HTMLElement;
    const existing = doc.querySelector('#existing') as HTMLElement;

    const target = resolveCompatibleDropTarget(source, existing, true);

    expect(target).toBe(existing);
    if (!target) throw new Error('Expected the hovered block to remain the target');
    expect(moveUnitToTarget(source, target, 'after', true)).toBe(true);
    expect(existing.nextElementSibling).toBe(source);
    expect(populatedSlot.contains(source)).toBe(true);

    const innerBlockCell = existing.querySelector('td') as HTMLElement;
    expect(resolveCompatibleDropTarget(sourceEmpty, innerBlockCell, true)).toBe(existing);

    const outerWrapperCell = doc.querySelector('table.row-content')?.parentElement as HTMLElement;
    expect(resolveCompatibleDropTarget(sourceEmpty, outerWrapperCell, true)).not.toBe(outerWrapperCell);
    expect(populatedSlot.closest('table.row-content')?.querySelectorAll(':scope > tbody > tr')).toHaveLength(1);
  });
});

const PUMPKIN_EXCERPT = `<!DOCTYPE html>
<html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" lang="en">
<head>
  <style>
    @media(max-width:620px) {
      .row-2 .column-1 .block-2.paragraph_block td.pad>div {
        text-align: center !important;
        font-size: 32px !important;
      }
      .row-4 .column-1 .block-2.paragraph_block td.pad>div {
        text-align: left !important;
        font-size: 18px !important;
      }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#fdfafa;">
  <table class="nl-container" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation">
    <tbody>
      <tr>
        <td>
          <table class="row row-1" align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation">
            <tbody>
              <tr>
                <td>
                  <table class="row-content" align="center" width="600" style="width:600px;margin:0 auto;">
                    <tbody>
                      <tr>
                        <td class="column column-1" width="50%">
                          <table class="text_block block-1" width="100%" role="presentation">
                            <tr><td class="pad"><div>Left Header Text</div></td></tr>
                          </table>
                        </td>
                        <td class="column column-2" width="50%">
                          <table class="text_block block-1" width="100%" role="presentation">
                            <tr><td class="pad"><div>Right Header Text</div></td></tr>
                          </table>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
            </tbody>
          </table>

          <table class="row row-2" align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation">
            <tbody>
              <tr>
                <td>
                  <table class="row-content stack" align="center" width="600" style="width:600px;margin:0 auto;">
                    <tbody>
                      <tr>
                        <td class="column column-1" width="100%">
                          <table class="image_block block-1" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation">
                            <tr>
                              <td class="pad" style="padding:36px 0 24px;width:100%;">
                                <div class="alignment" align="center">
                                  <div style="max-width: 180px;">
                                    <a href="https://www.pumpkin.care/" target="_blank">
                                      <img src="https://example.com/logo.png" style="display: block; height: auto; border: 0; width: 100%;" width="180" alt="Pumpkin" title="Pumpkin">
                                    </a>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          </table>
                          <table class="paragraph_block block-2" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation">
                            <tr>
                              <td class="pad" style="padding:24px 48px;">
                                <div style="color:#1a000b;font-size:44px;text-align:center;">
                                  <p style="margin: 0;">Is <em>this</em> pet insurance plan right for Cinnamon?</p>
                                </div>
                              </td>
                            </tr>
                          </table>
                          <table class="button_block block-3" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation">
                            <tr>
                              <td class="pad" style="padding:10px 0 35px;text-align:center;">
                                <div class="alignment" align="center">
                                  <a href="https://www.pumpkin.care/quote" target="_blank" style="color:#1a000b;text-decoration:none;">
                                    <!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="https://www.pumpkin.care/quote" style="height:56px;width:242px;v-text-anchor:middle;" arcsize="108%" fillcolor="#eaff05"><v:stroke dashstyle="Solid" weight="1px" color="#1a000b"/><w:anchorlock/><v:textbox inset="0px,0px,0px,0px"><center dir="false" style="color:#1a000b;font-family:sans-serif;font-size:18px"><![endif]-->
                                    <span class="button" style="background-color: #eaff05; border-bottom: 1px solid #1a000b; border-left: 1px solid #1a000b; border-radius: 60px; border-right: 1px solid #1a000b; border-top: 1px solid #1a000b; color: #1a000b; display: inline-block; font-size: 18px; padding: 10px 35px; text-align: center;">
                                      <span style="word-break: break-word; line-height: 36px;"><strong>Get Cinnamon covered</strong></span>
                                    </span>
                                    <!--[if mso]></center></v:textbox></v:roundrect><![endif]-->
                                  </a>
                                </div>
                              </td>
                            </tr>
                          </table>
                          <table class="divider_block block-4" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation">
                            <tr>
                              <td class="pad" style="padding:5px 0;">
                                <div class="alignment" align="center">
                                  <table border="0" cellpadding="0" cellspacing="0" role="presentation" width="100%">
                                    <tr>
                                      <td class="divider_inner" style="font-size: 1px; line-height: 1px; border-top: 1px solid #1a000b;"><span>&#8202;</span></td>
                                    </tr>
                                  </table>
                                </div>
                              </td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
            </tbody>
          </table>

          <table class="row row-4" align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation">
            <tbody>
              <tr>
                <td>
                  <table class="row-content stack" align="center" width="600" style="width:600px;margin:0 auto;">
                    <tbody>
                      <tr>
                        <td class="column column-1" width="100%">
                          <table class="paragraph_block block-2" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation">
                            <tr>
                              <td class="pad"><p style="margin:0;">Row 4 existing paragraph</p></td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                    </tbody>
                  </table>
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

describe('Pro-Level HTML Email Layout & Customization Engine', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it('R1 & R4: sanitizes XSS payloads on import while preserving VML namespaces, MSO comments, and DOCTYPE', () => {
    const editor = ArchEmailEditor.create(container);
    const maliciousHtml = `<!DOCTYPE html>
<html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" lang="en">
<head>
  <script>window.__xssExecuted = true;</script>
  <meta http-equiv="refresh" content="0;url=javascript:alert(1)">
</head>
<body>
  <img src="https://example.com/cat.png" onerror="alert('xss')" onload="alert('xss')" />
  <a href="javascript:alert('xss')" onclick="steal()">Click</a>
</body>
</html>`;

    editor.importHTML(maliciousHtml);
    const out = editor.getHTML();

    expect((window as any).__xssExecuted).toBeUndefined();
    expect(out).not.toContain('<script');
    expect(out).not.toContain('onerror');
    expect(out).not.toContain('onload');
    expect(out).not.toContain('onclick');
    expect(out).not.toContain('javascript:');
    expect(out).toContain('xmlns:v="urn:schemas-microsoft-com:vml"');
    expect(out).toContain('xmlns:o="urn:schemas-microsoft-com:office:office"');

    editor.destroy();
  });

  it('R2: preserves Liquid / Handlebars loop tags inside tables without foster-parenting', () => {
    const editor = ArchEmailEditor.create(container);
    const liquidTableHtml = `<!DOCTYPE html>
<html>
<body>
  <table width="600" role="presentation">
    <tbody>
      {% for item in cart.items %}
      <tr>
        <td>{{ item.title }}</td>
        <td>{% if item.price > 10 && item.in_stock %}\${{ item.price }}{% endif %}</td>
      </tr>
      {% endfor %}
    </tbody>
  </table>
</body>
</html>`;

    editor.importHTML(liquidTableHtml);
    const out = editor.getHTML();

    // Verify {% for %} remained inside <tbody> and was not foster-parented above <table>
    const tbodyIdx = out.indexOf('<tbody');
    const forIdx = out.indexOf('{% for item in cart.items %}');
    const trIdx = out.indexOf('<tr');
    const endForIdx = out.indexOf('{% endfor %}');
    const closeTbodyIdx = out.indexOf('</tbody>');

    expect(tbodyIdx).toBeGreaterThan(-1);
    expect(forIdx).toBeGreaterThan(tbodyIdx);
    expect(trIdx).toBeGreaterThan(forIdx);
    expect(endForIdx).toBeGreaterThan(trIdx);
    expect(closeTbodyIdx).toBeGreaterThan(endForIdx);
    expect(out).toContain('item.price > 10 && item.in_stock');

    editor.destroy();
  });

  it('R13: edits compound button label, URL, and background color while keeping <span class="button"> and MSO <v:roundrect> intact', () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML(PUMPKIN_EXCERPT);

    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    // Click the compound button in row-2
    const btnSpan = ifrDoc.querySelector('.button_block .button') as HTMLElement;
    expect(btnSpan).toBeTruthy();
    btnSpan.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const labelInp = container.querySelector('#inp-btn-label') as HTMLInputElement;
    const urlInp = container.querySelector('#inp-btn-url') as HTMLInputElement;
    const bgInp = container.querySelector('#inp-btn-bg') as HTMLInputElement;

    expect(labelInp).toBeTruthy();
    expect(labelInp.value).toBe('Get Cinnamon covered');

    // Update label, URL, and background color
    labelInp.value = 'Fetch My Plan Now';
    labelInp.dispatchEvent(new Event('input'));

    urlInp.value = 'https://www.pumpkin.care/new-plan';
    urlInp.dispatchEvent(new Event('input'));

    bgInp.value = '#ff5500';
    bgInp.dispatchEvent(new Event('input'));

    const exported = editor.getHTML();

    // 1. Inner <span class="button"> and <strong> must STILL exist!
    expect(ifrDoc.querySelector('.button_block span.button strong')?.textContent).toBe('Fetch My Plan Now');
    expect(exported).toContain('class="button"');

    // 2. MSO <v:roundrect> comment must STILL exist and have updated href & fillcolor!
    expect(exported).toContain('v:roundrect');
    expect(exported).toContain('href="https://www.pumpkin.care/new-plan"');
    expect(exported).toContain('fillcolor="#ff5500"');

    editor.destroy();
  });

  it('keeps per-side padding inputs open after changing a side padding', () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML(PUMPKIN_EXCERPT);

    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    const textBlock = ifrDoc.querySelector('.text_block.block-1') as HTMLElement;
    textBlock.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const moreChk = container.querySelector('#chk-pad-more') as HTMLInputElement;
    const singleRow = container.querySelector('#row-pad-single') as HTMLElement;
    const multiRow = container.querySelector('#row-pad-multi') as HTMLElement;
    expect(moreChk.checked).toBe(false);
    expect(singleRow.style.display).not.toBe('none');

    moreChk.checked = true;
    moreChk.dispatchEvent(new Event('change'));
    expect(singleRow.style.display).toBe('none');
    expect(multiRow.style.display).toBe('block');

    const topInp = container.querySelector('#stp-pad-top') as HTMLInputElement;
    topInp.value = '33';
    topInp.dispatchEvent(new Event('change'));

    // A property change re-renders the inspector; the expanded state must survive it.
    const moreAfter = container.querySelector('#chk-pad-more') as HTMLInputElement;
    expect(moreAfter.checked).toBe(true);
    expect((container.querySelector('#row-pad-single') as HTMLElement).style.display).toBe('none');
    expect((container.querySelector('#row-pad-multi') as HTMLElement).style.display).toBe('block');
    expect((container.querySelector('#stp-pad-top') as HTMLInputElement).value).toBe('33');

    editor.destroy();
  });

  it('R14, R15, R16: never marks linked images (<a><img/></a>) contenteditable, and resizes/aligns wrapper <div style="max-width"> in sync', () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML(PUMPKIN_EXCERPT);

    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    const logoImg = ifrDoc.querySelector('.image_block img') as HTMLImageElement;
    const logoLink = logoImg.closest('a') as HTMLAnchorElement;
    expect(logoImg).toBeTruthy();
    expect(logoLink).toBeTruthy();

    // R14: Linked image anchor must NEVER be contenteditable
    expect(logoLink.getAttribute('contenteditable')).toBeNull();
    expect(logoImg.getAttribute('contenteditable')).toBeNull();

    // First click selects column; second click selects image and shows Image controls (NOT Button controls)
    logoImg.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    logoImg.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const widthInp = container.querySelector('#inp-img-width') as HTMLInputElement;
    const alignSel = container.querySelector('#inp-img-align') as HTMLSelectElement;
    expect(widthInp).toBeTruthy();
    expect(widthInp.value).toBe('180px');

    // R15: Resize image to 260px -> updates both img[width] and <div style="max-width">
    widthInp.value = '260px';
    widthInp.dispatchEvent(new Event('input'));

    const sizeWrapper = logoLink.parentElement as HTMLElement;
    expect(logoImg.getAttribute('width')).toBe('260');
    expect(sizeWrapper.style.maxWidth).toBe('260px');

    // R16: Change alignment to right -> updates div.alignment[align="right"]
    alignSel.value = 'right';
    alignSel.dispatchEvent(new Event('change'));
    const alignWrapper = logoImg.closest('.alignment') as HTMLElement;
    expect(alignWrapper.getAttribute('align')).toBe('right');

    editor.destroy();
  });

  it('R17 & R18: does not mark table dividers contenteditable and uses single-host contenteditable on rich paragraphs', () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML(PUMPKIN_EXCERPT);

    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    // R18: Divider cell and its inner span must not be contenteditable
    const dividerCell = ifrDoc.querySelector('td.divider_inner') as HTMLElement;
    expect(dividerCell.getAttribute('contenteditable')).toBeNull();
    expect(dividerCell.querySelector('span')?.getAttribute('contenteditable')).toBeNull();

    // R17: Paragraph with <em> has contenteditable on <p>, NOT nested on <em>
    const para = ifrDoc.querySelector('.row-2 .paragraph_block p') as HTMLElement;
    const em = para.querySelector('em') as HTMLElement;
    expect(para.getAttribute('contenteditable')).toBe('true');
    expect(em.getAttribute('contenteditable')).toBeNull();

    editor.destroy();
  });

  it('edits mixed text and nested block content through one host', () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML(`<!DOCTYPE html><html><body>
      <table class="row"><tbody><tr><td>
        <table class="text_block"><tbody><tr><td>
          <div class="mixed-content" data-edit="banner_headline">
            British <span><strong>citizen</strong></span>
            <div><span>nationality</span></div> application
          </div>
          <div class="block-wrapper"><div class="inner-only">Standalone text</div></div>
        </td></tr></tbody></table>
      </td></tr></tbody></table>
    </body></html>`);

    const ifrDoc = (container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement).contentDocument!;
    const host = ifrDoc.querySelector('.mixed-content') as HTMLElement;
    const nestedBlock = host.querySelector('div') as HTMLElement;
    const blockWrapper = ifrDoc.querySelector('.block-wrapper') as HTMLElement;

    expect(host.getAttribute('contenteditable')).toBe('true');
    expect(host.querySelectorAll('[contenteditable="true"]')).toHaveLength(0);
    expect(blockWrapper.getAttribute('contenteditable')).toBeNull();
    expect(blockWrapper.querySelector('.inner-only')?.getAttribute('contenteditable')).toBe('true');

    host.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(host.classList.contains('arch-selected-element')).toBe(true);
    expect(host.classList.contains('arch-editing-text')).toBe(false);

    nestedBlock.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(host.classList.contains('arch-editing-text')).toBe(true);
    expect(ifrDoc.querySelector('.arch-editing-text')).toBe(host);
    expect(host.textContent).toContain('British');
    expect(host.textContent).toContain('nationality');
    expect(host.textContent).toContain('application');

    editor.destroy();
  });

  it('R20: moves blocks up/down within a column and migrates scoped @media rules when moving across rows', () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML(PUMPKIN_EXCERPT);

    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    const col = ifrDoc.querySelector('.row-2 .column-1') as HTMLElement;
    const imgBlock = col.querySelector('table.image_block') as HTMLElement;
    const paraBlock = col.querySelector('table.paragraph_block') as HTMLElement;

    // Select paragraph block (2nd block in row-2 col-1) and move it UP above image_block
    const paraP = paraBlock.querySelector('p') as HTMLElement;
    paraP.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    editor.moveSelectedElement('up');
    expect(col.children[0]).toBe(paraBlock);
    expect(col.children[1]).toBe(imgBlock);

    // Move it back DOWN -> restores original order
    editor.moveSelectedElement('down');
    expect(col.children[0]).toBe(imgBlock);
    expect(col.children[1]).toBe(paraBlock);

    // Now move paraBlock across rows from .row-2 into .row-4
    const row4Block = ifrDoc.querySelector('.row-4 table.paragraph_block') as HTMLElement;
    const moved = moveUnitToTarget(paraBlock, row4Block, 'after');
    expect(moved).toBe(true);

    const exported = editor.getHTML();
    // Verify paraBlock was given a unique class and its 32px mobile font-size rule was migrated!
    expect(exported).toContain('arch-migrated-media-styles');
    expect(exported).toContain('font-size: 32px !important');

    editor.destroy();
  });

  it('R21: swaps multi-column cells around intervening gutter cells (<td width="20">) without collapsing spacing', () => {
    const editor = ArchEmailEditor.create(container);
    const gutterTableHtml = `<!DOCTYPE html>
<html>
<body>
  <table width="600" role="presentation">
    <tr>
      <td class="col-left" width="290"><h2>Left Column</h2></td>
      <td width="20" style="font-size:1px;line-height:1px;">&nbsp;</td>
      <td class="col-right" width="290"><h2>Right Column</h2></td>
    </tr>
  </table>
</body>
</html>`;

    editor.importHTML(gutterTableHtml);
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    const leftHeading = ifrDoc.querySelector('.col-left h2') as HTMLElement;
    leftHeading.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    // Climb to parent Column (<td class="col-left">) and move it right ('down')
    editor.selectParentUnit();
    editor.moveSelectedElement('down');

    const tr = ifrDoc.querySelector('tr')!;
    const cells = Array.from(tr.children) as HTMLElement[];

    // Order must now be: [col-right, 20px gutter, col-left]!
    expect(cells[0].classList.contains('col-right')).toBe(true);
    expect(cells[1].getAttribute('width')).toBe('20');
    expect(cells[2].classList.contains('col-left')).toBe(true);

    editor.destroy();
  });

  it('supports div-only / modern layouts, MSO ghost-table envelopes, and Undo/Redo', () => {
    const editor = ArchEmailEditor.create(container);
    const divLayoutHtml = `<!DOCTYPE html>
<html>
<body>
  <div class="email-wrapper" style="max-width:600px;margin:0 auto;">
    <div class="card-a"><p>First Card</p></div>
    <!--[if mso]><table width="600"><tr><td><![endif]-->
    <div class="card-b"><p>Second Card with MSO Envelope</p></div>
    <!--[if mso]></td></tr></table><![endif]-->
  </div>
</body>
</html>`;

    editor.importHTML(divLayoutHtml);
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    // Click Second Card and move it UP above First Card
    const secondP = ifrDoc.querySelector('.card-b p') as HTMLElement;
    secondP.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    editor.moveSelectedElement('up');

    const movedHtml = editor.getHTML();
    // Verify Second Card and its MSO opener comment both precede First Card
    expect(movedHtml.indexOf('<!--[if mso]><table width="600">')).toBeLessThan(movedHtml.indexOf('card-b'));
    expect(movedHtml.indexOf('card-b')).toBeLessThan(movedHtml.indexOf('card-a'));

    // Undo restores First Card before Second Card
    editor.undo();
    const undoneHtml = editor.getHTML();
    expect(undoneHtml.indexOf('card-a')).toBeLessThan(undoneHtml.indexOf('card-b'));

    // Redo re-applies the move
    editor.redo();
    expect(editor.getHTML().indexOf('card-b')).toBeLessThan(editor.getHTML().indexOf('card-a'));

    editor.destroy();
  });

  it('supports drag & move on imported Taskrabbit-style templates (rebinds events after importHTML, escalates single-block columns/rows, skips .desktop_hide duplicates, and strips draggable on export)', () => {
    const editor = ArchEmailEditor.create(container);
    const taskrabbitExcerpt = `<!DOCTYPE html>
<html>
<head>
  <style>
    .desktop_hide, .desktop_hide table { display: none; max-height: 0; overflow: hidden; }
  </style>
</head>
<body>
  <table class="nl-container" width="100%" role="presentation">
    <tbody>
      <tr>
        <td>
          <table class="row row-1" width="100%" role="presentation">
            <tbody><tr><td>
              <table class="row-content" width="600" role="presentation">
                <tbody><tr>
                  <td class="column column-1" width="100%">
                    <table class="image_block block-1" width="100%" role="presentation">
                      <tr><td class="pad"><img src="https://example.com/logo.png" width="150"></td></tr>
                    </table>
                  </td>
                </tr></tbody>
              </table>
            </td></tr></tbody>
          </table>

          <table class="row row-2" width="100%" role="presentation">
            <tbody><tr><td>
              <table class="row-content" width="600" role="presentation">
                <tbody><tr>
                  <td class="column column-1" width="100%">
                    <table class="heading_block block-1" width="100%" role="presentation">
                      <tr><td class="pad"><h1>Unsubscribe Header</h1></td></tr>
                    </table>
                  </td>
                </tr></tbody>
              </table>
            </td></tr></tbody>
          </table>

          <table class="row row-4" width="100%" role="presentation">
            <tbody><tr><td>
              <table class="row-content" width="600" role="presentation">
                <tbody><tr>
                  <td class="column column-1" width="50%">
                    <table class="image_block block-1" width="100%" role="presentation">
                      <tr><td class="pad"><img class="col1-img" src="https://example.com/phone.png" width="200"></td></tr>
                    </table>
                  </td>
                  <td class="column column-2" width="50%">
                    <table class="heading_block block-1" width="100%" role="presentation">
                      <tr><td class="pad"><h2 class="col2-h2">Right Column Heading</h2></td></tr>
                    </table>
                  </td>
                </tr></tbody>
              </table>
            </td></tr></tbody>
          </table>

          <table class="row row-11" width="100%" role="presentation">
            <tbody><tr><td>
              <table class="row-content" width="600" role="presentation">
                <tbody><tr>
                  <td class="column column-1" width="100%">
                    <div class="border">
                      <table class="heading_block block-1 mobile_hide" width="100%" role="presentation">
                        <tr><td class="pad"><h1 class="vis-first">Desktop Heading</h1></td></tr>
                      </table>
                      <table class="heading_block block-2 desktop_hide" style="display:none;" width="100%" role="presentation">
                        <tr><td class="pad"><h1>Hidden Mobile Duplicate</h1></td></tr>
                      </table>
                      <table class="heading_block block-3" width="100%" role="presentation">
                        <tr><td class="pad"><h1 class="vis-second">Subheading Paragraph</h1></td></tr>
                      </table>
                    </div>
                  </td>
                </tr></tbody>
              </table>
            </td></tr></tbody>
          </table>
        </td>
      </tr>
    </tbody>
  </table>
</body>
</html>`;

    // Importing AFTER initial creation must re-bind all iframe listeners even after ifrDoc.open()
    editor.importHTML(taskrabbitExcerpt);
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    // 1. Clicking single-block row-2 heading and moving UP escalates to row-2 and swaps it above row-1
    const row2H1 = ifrDoc.querySelector('.row-2 h1') as HTMLElement;
    row2H1.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    editor.moveSelectedElement('up');

    const rowsAfterRowSwap = Array.from(ifrDoc.querySelectorAll('table.row'));
    expect(rowsAfterRowSwap[0].classList.contains('row-2')).toBe(true);
    expect(rowsAfterRowSwap[1].classList.contains('row-1')).toBe(true);

    // 2. Clicking single-block column-1 in row-4 and moving DOWN/RIGHT escalates to column-1 and swaps with column-2
    const col1Img = ifrDoc.querySelector('.row-4 .col1-img') as HTMLElement;
    col1Img.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    editor.moveSelectedElement('down');

    const row4Cols = Array.from(ifrDoc.querySelectorAll('.row-4 td.column'));
    expect(row4Cols[0].classList.contains('column-2')).toBe(true);
    expect(row4Cols[1].classList.contains('column-1')).toBe(true);

    // 3. Clicking block-1 in row-11 and moving DOWN moves BOTH block-1 (.mobile_hide) AND its paired twin block-2 (.desktop_hide) after block-3!
    const visFirst = ifrDoc.querySelector('.row-11 .vis-first') as HTMLElement;
    visFirst.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    editor.moveSelectedElement('down');

    const row11Blocks = Array.from(ifrDoc.querySelectorAll('.row-11 .border > table'));
    expect(row11Blocks[0].classList.contains('block-3')).toBe(true);
    expect(row11Blocks[1].classList.contains('block-1')).toBe(true);
    expect(row11Blocks[2].classList.contains('block-2')).toBe(true);

    // 4. Dropping a block onto <div class="border"> or <td class="column"> places it INSIDE <div class="border"> (Auto-Layout Slot)
    const row2Block = ifrDoc.querySelector('.row-2 table.heading_block') as HTMLElement;
    const row11Border = ifrDoc.querySelector('.row-11 .border') as HTMLElement;
    const movedIntoSlot = moveUnitToTarget(row2Block, row11Border, 'after');
    expect(movedIntoSlot).toBe(true);
    expect(row11Border.contains(row2Block)).toBe(true);

    // 5. Right panel has 3 tabs: CONTENT | SECTIONS | SETTINGS (matching RGE Studio)
    const rightPanelTabs = Array.from(container.querySelectorAll('.arch-right-tab')).map((t) =>
      (t.textContent || '').trim()
    );
    expect(rightPanelTabs).toEqual(['Content', 'Sections', 'Settings']);

    // 6. Exported HTML must not leak draggable="true"
    const exported = editor.getHTML();
    expect(exported).not.toContain('draggable=');

    editor.destroy();
  });

  it('preserves card cap borders (border-top / border-bottom) when reordering slice rows and adapts text contrast across dark/light sections', () => {
    const editor = ArchEmailEditor.create(container);
    const cardSlicesHtml = `<!DOCTYPE html>
<html>
<body>
  <table class="nl-container" width="100%" role="presentation">
    <tbody><tr><td>
      <table class="row row-2" width="100%" role="presentation">
        <tbody><tr><td>
          <table class="row-content" style="background-color:#0d4635;border-top:1px solid #0d4635;border-left:1px solid #0d4635;border-right:1px solid #0d4635;">
            <tbody><tr><td class="column column-1">
              <table class="heading_block block-1"><tr><td><h1 class="hero-h1" style="color:#ffffff;">White Text on Dark Green</h1></td></tr></table>
            </td></tr></tbody>
          </table>
        </td></tr></tbody>
      </table>
      <table class="row row-3" width="100%" role="presentation">
        <tbody><tr><td>
          <table class="row-content" style="background-color:#ffffff;border-bottom:1px solid #0d4635;border-left:1px solid #0d4635;border-right:1px solid #0d4635;">
            <tbody><tr><td class="column column-1">
              <table class="paragraph_block block-1"><tr><td><p class="light-p" style="color:#0d4635;">Body copy on white card</p></td></tr></table>
            </td></tr></tbody>
          </table>
        </td></tr></tbody>
      </table>
    </td></tr></tbody>
  </table>
</body>
</html>`;

    editor.importHTML(cardSlicesHtml);
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    // 1. Move row-3 UP above row-2 -> border-top stays on the top row (row-3) and border-bottom stays on the bottom row (row-2)!
    const row3 = ifrDoc.querySelector('table.row-3') as HTMLElement;
    const row2 = ifrDoc.querySelector('table.row-2') as HTMLElement;
    editor.selectParentUnit();
    moveUnitToTarget(row3, row2, 'before');

    const orderedRows = Array.from(ifrDoc.querySelectorAll('table.row'));
    expect(orderedRows[0]).toBe(row3);
    expect(orderedRows[1]).toBe(row2);

    const topContent = orderedRows[0].querySelector('table.row-content') as HTMLElement;
    const bottomContent = orderedRows[1].querySelector('table.row-content') as HTMLElement;
    expect(topContent.style.borderTop).toContain('1px solid');
    expect(topContent.style.borderBottom).toBe('');
    expect(bottomContent.style.borderBottom).toContain('1px solid');
    expect(bottomContent.style.borderTop).toBe('');

    // 2. Move the white heading block from dark-green row-2 into white-background row-3 -> text color adapts to dark so it stays visible!
    const heroBlock = ifrDoc.querySelector('.row-2 table.heading_block') as HTMLElement;
    const lightBlock = ifrDoc.querySelector('.row-3 table.paragraph_block') as HTMLElement;
    moveUnitToTarget(heroBlock, lightBlock, 'before');

    const heroH1 = heroBlock.querySelector('.hero-h1') as HTMLElement;
    expect(heroH1.style.color).not.toBe('#ffffff');
    expect(heroH1.style.color).not.toBe('rgb(255, 255, 255)');

    editor.destroy();
  });

  it('supports Figma Top-Down Container Drill-Down (Row -> Column -> Block -> Inline Text Edit), Horizontal Column Frame Drag-Swap, and Direct Button Text Selection', () => {
    const editor = ArchEmailEditor.create(container);
    const figmaFrameHtml = `<!DOCTYPE html>
<html>
<body>
  <table class="nl-container" width="100%" role="presentation">
    <tbody><tr><td>
      <table class="row row-5" width="100%" role="presentation">
        <tbody><tr><td>
          <table class="row-content" width="600" role="presentation">
            <tbody><tr class="reverse">
              <td class="column column-1 first" width="50%">
                <div class="border" style="padding:20px 0 20px 35px;">
                  <table class="heading_block block-1" width="100%" role="presentation">
                    <tr><td class="pad"><h1>Furniture Assembly</h1></td></tr>
                  </table>
                  <table class="button_block block-2" width="100%" role="presentation">
                    <tr><td class="pad">
                      <div class="alignment" align="left">
                        <a href="https://example.com/book" class="button" style="background-color:#0d4635;color:#ffffff;display:inline-block;">
                          <span style="padding-left:20px;padding-right:20px;"><span class="btn-label">Book Assembly Now</span></span>
                        </a>
                      </div>
                    </td></tr>
                  </table>
                </div>
              </td>
              <td class="column column-2 last" width="50%">
                <div class="border" style="padding:0;">
                  <table class="image_block block-1" width="100%" role="presentation">
                    <tr><td class="pad"><img class="col2-img" src="https://example.com/chair.png" width="250"></td></tr>
                  </table>
                </div>
              </td>
            </tr></tbody>
          </table>
        </td></tr></tbody>
      </table>
    </td></tr></tbody>
  </table>
</body>
</html>`;

    editor.importHTML(figmaFrameHtml);
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    const row5 = ifrDoc.querySelector('table.row-5') as HTMLElement;
    const col1 = ifrDoc.querySelector('td.column-1') as HTMLElement;
    const col2 = ifrDoc.querySelector('td.column-2') as HTMLElement;
    const btnBlock = ifrDoc.querySelector('table.button_block') as HTMLElement;
    const btnAnchor = ifrDoc.querySelector('a.button') as HTMLElement;
    const btnLabel = ifrDoc.querySelector('.btn-label') as HTMLElement;

    // Button anchor must have draggable="false" so native browser link drag never blocks text selection
    expect(btnAnchor.getAttribute('draggable')).toBe('false');

    // Structural clicks retain hierarchy selection while text clicks edit immediately.
    const row5Cell = row5.querySelector('td') as HTMLElement;
    row5Cell.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(row5);

    col1.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(col1);

    // Clicking inside sibling column (col-2) while at Column depth switches directly to sibling Column Frame (col-2)!
    col2.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(col2);

    // Switch back to col-1 at Column depth
    col1.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(col1);

    // HORIZONTAL COLUMN FRAME SWAP: Dragging/moving col-1 onto col-2 (even with 'before' on adjacent sibling) swaps the two columns
    const swapped = moveUnitToTarget(col1, col2, 'before');
    expect(swapped).toBe(true);
    const colsAfterSwap = Array.from(ifrDoc.querySelectorAll('.row-5 td.column'));
    expect(colsAfterSwap[0]).toBe(col2);
    expect(colsAfterSwap[1]).toBe(col1);

    // Positional classes (.first / .last) and asymmetric .border horizontal padding are mirrored cleanly
    expect(col2.classList.contains('first')).toBe(true);
    expect(col1.classList.contains('last')).toBe(true);
    const col1Border = col1.querySelector('.border') as HTMLElement;
    expect(col1Border.style.paddingLeft).toBe('0px');
    expect(col1Border.style.paddingRight).toBe('35px');

    // Dragging the sole image block inside col-2 onto a block inside col-1 ALSO swaps the two Column Frames instead of emptying col-2
    const col2ImageBlock = col2.querySelector('table.image_block') as HTMLElement;
    const swappedBack = moveUnitToTarget(col2ImageBlock, btnBlock, 'after');
    expect(swappedBack).toBe(true);
    const colsAfterSwapBack = Array.from(ifrDoc.querySelectorAll('.row-5 td.column'));
    expect(colsAfterSwapBack[0]).toBe(col1);
    expect(colsAfterSwapBack[1]).toBe(col2);

    btnLabel.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(btnLabel);
    expect(ifrDoc.querySelector('.arch-editing-text')).toBeNull();
    btnLabel.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    const editingEl = ifrDoc.querySelector('.arch-editing-text') as HTMLElement;
    expect(editingEl).toBe(btnLabel);
    expect(editingEl.getAttribute('contenteditable')).toBe('true');
    expect(editingEl.textContent).toContain('Book Assembly Now');

    ifrDoc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(ifrDoc.querySelector('.arch-editing-text')).toBeNull();
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(btnBlock);

    ifrDoc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(col1);
    ifrDoc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(row5);

    editor.destroy();
  });

  it('positions bottom action options around text selected by a single click', () => {
    const editor = ArchEmailEditor.create(container);
    const html = `<!DOCTYPE html>
<html>
<body>
  <table class="nl-container" width="100%">
    <tbody><tr><td>
      <table class="row row-1" width="100%">
        <tbody><tr>
          <td class="column column-1" width="100%">
            <table class="text_block" width="100%">
              <tr><td><p class="test-p">Sample Paragraph Copy</p></td></tr>
            </table>
          </td>
        </tr></tbody>
      </table>
    </td></tr></tbody>
  </table>
</body>
</html>`;
    editor.importHTML(html);
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;
    const row = ifrDoc.querySelector('table.row-1') as HTMLElement;
    const p = ifrDoc.querySelector('p.test-p') as HTMLElement;
    const textBlock = ifrDoc.querySelector('.text_block') as HTMLElement;

    const canvas = (editor as any).canvas;
    const containerEl = canvas.containerElement as HTMLElement;
    containerEl.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 }) as DOMRect;
    iframe.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 }) as DOMRect;

    // Define distinct bounding rects for row vs p
    row.getBoundingClientRect = () =>
      ({
        left: 10,
        right: 590,
        width: 580,
        top: 50,
        bottom: 250,
        height: 200,
      }) as DOMRect;

    p.getBoundingClientRect = () =>
      ({
        left: 60,
        right: 360,
        width: 300,
        top: 120,
        bottom: 160,
        height: 40,
      }) as DOMRect;

    textBlock.getBoundingClientRect = () =>
      ({
        left: 40,
        right: 560,
        width: 520,
        top: 80,
        bottom: 190,
        height: 110,
      }) as DOMRect;

    // A single click selects and edits the text rather than its outer row.
    p.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(p);

    const bottomActions = container.querySelector('.arch-rge-bottom-actions') as HTMLElement;
    expect(bottomActions).toBeTruthy();
    expect(parseFloat(bottomActions.style.top)).toBe(190);
    expect(parseFloat(bottomActions.style.left)).toBe(476);
    const moveHandle = container.querySelector('.arch-canvas-move-handle') as HTMLElement;
    expect(parseFloat(moveHandle.style.left)).toBe(548);
    expect(parseFloat(moveHandle.style.top)).toBe(123);
    const selectionOverlay = container.querySelector('.arch-selection-overlay') as HTMLElement;
    expect(selectionOverlay).toBeTruthy();
    expect(selectionOverlay.classList.contains('arch-selection-overlay--move-target')).toBe(true);
    expect(selectionOverlay.style.left).toBe('40px');
    expect(selectionOverlay.style.top).toBe('80px');
    expect(selectionOverlay.style.width).toBe('520px');
    expect(selectionOverlay.style.height).toBe('110px');

    p.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
    expect((editor as any).canvas.isEditingText).toBe(true);
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(p);

    editor.destroy();
  });

  it('updates bottom action options and overlay height in real-time when text is deleted or content height changes', () => {
    const editor = ArchEmailEditor.create(container);
    const html = `<!DOCTYPE html>
<html>
<body>
  <table class="nl-container" width="100%">
    <tbody><tr><td>
      <table class="row row-1" width="100%">
        <tbody><tr>
          <td class="column column-1" width="100%">
            <table class="text_block" width="100%">
              <tr><td><p class="test-p">Line 1<br>Line 2<br>Line 3<br>Line 4<br>Line 5<br>Line 6</p></td></tr>
            </table>
          </td>
        </tr></tbody>
      </table>
    </td></tr></tbody>
  </table>
</body>
</html>`;
    editor.importHTML(html);
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;
    const p = ifrDoc.querySelector('p.test-p') as HTMLElement;
    const textBlock = ifrDoc.querySelector('.text_block') as HTMLElement;

    const canvas = (editor as any).canvas;
    const containerEl = canvas.containerElement as HTMLElement;
    containerEl.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 800, height: 800, right: 800, bottom: 800 }) as DOMRect;
    iframe.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 800, height: 800, right: 800, bottom: 800 }) as DOMRect;

    let pHeight = 240;
    p.getBoundingClientRect = () =>
      ({
        left: 50,
        right: 450,
        width: 400,
        top: 60,
        bottom: 60 + pHeight,
        height: pHeight,
      }) as DOMRect;
    textBlock.getBoundingClientRect = () =>
      ({
        left: 40,
        right: 500,
        width: 460,
        top: 50,
        bottom: 60 + pHeight,
        height: 10 + pHeight,
      }) as DOMRect;

    p.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(canvas.isEditingText).toBe(false);
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(p);

    const bottomActions = container.querySelector('.arch-rge-bottom-actions') as HTMLElement;
    expect(bottomActions).toBeTruthy();
    // Initially when there is a lot of text, bottomActions is placed at bottom (60 + 240 = 300)
    expect(parseFloat(bottomActions.style.top)).toBe(300);
    const selectionOverlay = container.querySelector('.arch-selection-overlay') as HTMLElement;
    expect(selectionOverlay.style.height).toBe('250px');

    // Now simulate deleting almost all text, shrinking height from 240px to 30px
    pHeight = 30;
    p.innerHTML = 'Short';
    ifrDoc.dispatchEvent(new Event('input', { bubbles: true }));

    // Bottom actions must have immediately moved up to match the new content height (60 + 30 = 90)
    expect(parseFloat(bottomActions.style.top)).toBe(90);
    expect(selectionOverlay.style.height).toBe('40px');

    editor.destroy();
  });

  it('drills down past <td> into inner <a> tags and smoothly reorders 3-column rows horizontally while preserving divider borders', () => {
    const editor = ArchEmailEditor.create(container);
    const threeColHtml = `<!DOCTYPE html>
<html>
<body>
  <table class="nl-container" width="100%" role="presentation">
    <tbody><tr><td>
      <table class="row row-13" width="100%" role="presentation">
        <tbody><tr><td>
          <table class="row-content" width="600" style="background-color:#65ccb2;" role="presentation">
            <tbody><tr>
              <td class="column column-1" width="33.33%" style="border-right:1px solid #0a2b14;">
                <table class="heading_block block-1" width="100%" role="presentation">
                  <tr><td class="pad td-col-1">
                    <h1><a class="link-1" href="https://example.com/mounting"><span>Mounting ❯</span></a></h1>
                  </td></tr>
                </table>
              </td>
              <td class="column column-2" width="33.33%" style="border-right:1px solid #0a2b14;">
                <table class="heading_block block-1" width="100%" role="presentation">
                  <tr><td class="pad td-col-2">
                    <h1><span><a class="link-2" href="https://example.com/assembly"><span><span>Furniture Assembly ❯</span></span></a></span></h1>
                  </td></tr>
                </table>
              </td>
              <td class="column column-3" width="33.33%">
                <table class="heading_block block-1" width="100%" role="presentation">
                  <tr><td class="pad td-col-3">
                    <h1><a class="link-3" href="https://example.com/cleaning"><span>Cleaning ❯</span></a></h1>
                  </td></tr>
                </table>
              </td>
            </tr></tbody>
          </table>
        </td></tr></tbody>
      </table>
    </td></tr></tbody>
  </table>
</body>
</html>`;

    editor.importHTML(threeColHtml);
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    const row13 = ifrDoc.querySelector('table.row-13') as HTMLElement;
    const col1 = ifrDoc.querySelector('td.column-1') as HTMLElement;
    const col2 = ifrDoc.querySelector('td.column-2') as HTMLElement;
    const col3 = ifrDoc.querySelector('td.column-3') as HTMLElement;
    const tdCol1 = ifrDoc.querySelector('.td-col-1') as HTMLElement;
    const link1 = ifrDoc.querySelector('a.link-1') as HTMLElement;

    // 1. Double-clicking on the empty left/right padding space of `<td class="pad">` (`tdCol1`)
    //    drills down: Row 13 -> Column 1 -> Heading Block (`td`) and STOPS at the parent (never selects child `link1`)!
    tdCol1.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(row13);

    tdCol1.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(col1);

    tdCol1.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(col1.querySelector('table.heading_block'));

    // Double-clicking AGAIN on the parent's empty space (`tdCol1`) keeps the parent selected and does NOT select `link1`
    tdCol1.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(col1.querySelector('table.heading_block'));

    // Only when actually double-clicking ON the child `link1` (`<a class="link-1">`) does `link1` get selected!
    link1.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(link1);

    // 2. When `<a class="link-1">` is selected, the Inspector displays Link/Button (`<a>`) controls
    const labelInput = container.querySelector('#inp-btn-label') as HTMLInputElement;
    const urlInput = container.querySelector('#inp-btn-url') as HTMLInputElement;
    expect(labelInput).toBeTruthy();
    expect(labelInput.value).toBe('Mounting ❯');
    expect(urlInput.value).toBe('https://example.com/mounting');

    labelInput.value = 'TV Mounting ❯';
    labelInput.dispatchEvent(new Event('input'));
    expect(link1.textContent).toBe('TV Mounting ❯');

    // 3. Moving horizontally in a 3-column row:
    //    a) Moving `link1` (or `col1`) onto `col3` (even with `'before'`) places `col1` at the end (`[col2, col3, col1]`)
    //       and updates `border-right` dividers so `col2` and `col3` have `border-right` and `col1` (now rightmost) has none!
    moveUnitToTarget(link1, col3, 'before');
    let cols = Array.from(ifrDoc.querySelectorAll('.row-13 td.column')) as HTMLElement[];
    expect(cols).toEqual([col2, col3, col1]);
    expect(cols[0].style.borderRight).toContain('1px solid');
    expect(cols[1].style.borderRight).toContain('1px solid');
    expect(cols[2].style.borderRight).toBe('');

    //    b) Moving `col1` (now at index 2) leftward onto `col2` (at index 0, even with `'after'`) places `col1` back at index 0!
    moveUnitToTarget(col1, col2, 'after');
    cols = Array.from(ifrDoc.querySelectorAll('.row-13 td.column')) as HTMLElement[];
    expect(cols).toEqual([col1, col2, col3]);
    expect(cols[0].style.borderRight).toContain('1px solid');
    expect(cols[1].style.borderRight).toContain('1px solid');
    expect(cols[2].style.borderRight).toBe('');

    editor.destroy();
  });

  it('prevents link navigation on click/drag-release and supports live image resize via corner handles and inspector', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);

    const linkedImgHtml = `<!DOCTYPE html>
<html>
<body>
  <table class="row row-1" width="100%">
    <tbody><tr><td>
      <table class="row-content stack" width="600">
        <tbody><tr>
          <td class="column column-1" width="100%">
            <table class="image_block block-1" width="100%">
              <tbody><tr><td class="pad">
                <div class="alignment" align="center">
                  <div class="fullWidth" style="max-width: 300px;">
                    <a href="https://example.com/promo" target="_blank" class="promo-link">
                      <img src="https://example.com/banner.png" style="display: block; height: auto; border: 0; width: 100%;" width="300" height="150" alt="Promo" />
                    </a>
                  </div>
                </div>
              </td></tr></tbody>
            </table>
          </td>
        </tr></tbody>
      </table>
    </td></tr></tbody>
  </table>
</body>
</html>`;

    editor.importHTML(linkedImgHtml);
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;
    const img = ifrDoc.querySelector('img') as HTMLImageElement;
    const sizeWrapper = ifrDoc.querySelector('.fullWidth') as HTMLElement;

    // A linked image click prevents navigation, selects column on first click and image on second click
    const clickEv = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    img.dispatchEvent(clickEv);
    expect(clickEv.defaultPrevented).toBe(true);
    const col = ifrDoc.querySelector('td.column') as HTMLElement;
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(col);
    img.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(img);
    expect(container.querySelector('.arch-resize-handle--se')).toBeTruthy();
    expect(container.querySelector('#inp-img-width')).toBeTruthy();

    // 2. Even after a drag/mouseup that sets `suppressNextClick`, the subsequent click MUST still prevent link navigation!
    img.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    img.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 120, clientY: 120 }));
    img.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    const postDragClick = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    img.dispatchEvent(postDragClick);
    expect(postDragClick.defaultPrevented).toBe(true);

    const seHandle = container.querySelector('.arch-resize-handle--se') as HTMLElement;
    expect(seHandle).toBeTruthy();

    // Dragging the SE corner handle right by +80px resizes the image and its `.alignment > div` wrapper from 300px to 380px
    seHandle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 200, clientY: 200 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 280, clientY: 200 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

    expect(img.getAttribute('width')).toBe('380');
    expect(img.getAttribute('height')).toBe('190');
    expect(img.style.maxWidth).toBe('380px');
    expect(sizeWrapper.style.maxWidth).toBe('380px');
    expect(sizeWrapper.style.height).toBe('190px');

    // 4. Dragging a middle edge handle resizes only that axis
    const eastHandle = container.querySelector('.arch-resize-handle--e') as HTMLElement;
    eastHandle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 200, clientY: 200 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 240, clientY: 200 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(img.getAttribute('width')).toBe('420');
    expect(img.getAttribute('height')).toBe('190');
    expect(sizeWrapper.style.height).toBe('190px');

    // 5. Using the Inspector range slider or preset buttons also resizes the image cleanly
    const preset50 = container.querySelector('[data-width-preset="50%"]') as HTMLButtonElement;
    expect(preset50).toBeTruthy();
    preset50.click();
    expect(sizeWrapper.style.maxWidth).toBe('50%');
    expect(img.style.width).toBe('50%');

    editor.destroy();
  });

  it('enters text edit mode on one click and keeps structural padding selection', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);

    const sampleHtml = `<!DOCTYPE html>
<html>
<body>
  <table class="row row-1" width="100%">
    <tbody><tr><td>
      <table class="text_block" width="100%">
        <tbody><tr><td class="pad">
          <p class="para-text">Click to select, double click to edit me!</p>
          <p class="para-other">Edit this text with one click too.</p>
        </td></tr></tbody>
      </table>
    </td></tr></tbody>
  </table>
</body>
</html>`;

    editor.importHTML(sampleHtml);
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;
    const canvas = (editor as any).canvas;
    const overlay = container.querySelector('.arch-canvas-overlay') as HTMLElement;
    const p = ifrDoc.querySelector('.para-text') as HTMLElement;
    const otherText = ifrDoc.querySelector('.para-other') as HTMLElement;
    expect(p).toBeTruthy();

    // 1st click: selects text card, shows bottom actions & move handle, hides top text toolbar
    p.dispatchEvent(new MouseEvent('click', {
      bubbles: true,
      detail: 1,
      clientX: 24,
      clientY: 18
    }));
    expect(canvas.isEditingText).toBe(false);
    expect(p.classList.contains('arch-editing-text')).toBe(false);
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(p);
    expect(overlay.querySelector('.arch-rge-text-toolbar')).toBeNull();
    expect(overlay.querySelector('.arch-rge-bottom-actions')).toBeTruthy();
    expect(overlay.querySelector('.arch-selection-overlay')).toBeTruthy();
    expect((overlay.querySelector('.arch-selection-overlay') as HTMLElement)
      .classList.contains('arch-selection-overlay--move-target')).toBe(true);
    expect(await import('node:fs/promises').then(({ readFile }) =>
      readFile('src/style.css', 'utf8')
    )).toMatch(/\.arch-selection-overlay--move-target\s*\{[^}]*border:\s*2px solid/m);

    const moveHandle = overlay.querySelector<HTMLButtonElement>('.arch-canvas-move-handle');
    expect(moveHandle).toBeTruthy();
    expect(moveHandle!.textContent).toBe('');
    expect(moveHandle!.querySelector('svg')?.getAttribute('stroke')).toBe('#ffffff');
    expect(moveHandle!.querySelectorAll('path')).toHaveLength(6);
    moveHandle!.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 40,
      clientY: 20
    }));
    const textBlock = ifrDoc.querySelector('.text_block');
    expect((canvas as any).pointerDragCandidate.unit).toBe(textBlock);
    (canvas as any).handlePointerDragMove(60, 20);
    expect(canvas.draggedUnit).toBe(textBlock);
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(canvas.draggedUnit).toBeNull();

    // 2nd click on selected text: enters edit mode, shows top text toolbar, hides bottom actions & move handle
    p.dispatchEvent(new MouseEvent('click', {
      bubbles: true,
      detail: 1,
      clientX: 24,
      clientY: 18
    }));
    expect(canvas.isEditingText).toBe(true);
    expect(p.classList.contains('arch-editing-text')).toBe(true);
    expect(overlay.querySelector('.arch-rge-text-toolbar')).toBeTruthy();
    expect(overlay.querySelector('.arch-rge-bottom-actions')).toBeNull();
    expect(overlay.querySelector('.arch-canvas-move-handle')).toBeNull();

    // Clicking another text element selects it first, and a second click edits it
    otherText.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(canvas.isEditingText).toBe(false);
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(otherText);
    otherText.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(canvas.isEditingText).toBe(true);
    expect(ifrDoc.querySelector('.arch-editing-text')).toBe(otherText);
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(otherText);

    ifrDoc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    p.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
    expect(canvas.isEditingText).toBe(false);

    expect(ifrDoc.querySelector('.arch-editing-text')).toBeNull();

    const tdPad = ifrDoc.querySelector('td.pad') as HTMLElement;
    tdPad.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(canvas.isEditingText).toBe(false);
    expect(ifrDoc.querySelector('.arch-editing-text')).toBeNull();
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(ifrDoc.querySelector('.row-1'));

    editor.destroy();
  });

  it('uses the text host as the move target when it has no movable parent', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);
    editor.importHTML('<p class="standalone-text">Move this text</p>');

    const canvas = (editor as any).canvas;
    const ifrDoc = canvas.iframe.contentDocument as Document;
    const overlay = container.querySelector('.arch-canvas-overlay') as HTMLElement;
    const p = ifrDoc.querySelector('.standalone-text') as HTMLElement;
    expect(canvas.findMoveableUnit(p)).toBe(p);

    p.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    const moveHandle = overlay.querySelector<HTMLButtonElement>('.arch-canvas-move-handle');
    expect(moveHandle).toBeTruthy();
    expect(overlay.querySelector('.arch-selection-overlay--move-target')).toBeTruthy();
    moveHandle!.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 40,
      clientY: 20
    }));
    expect(canvas.pointerDragCandidate.unit).toBe(p);
    canvas.handlePointerDragMove(60, 20);
    expect(canvas.draggedUnit).toBe(p);
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(canvas.draggedUnit).toBeNull();

    editor.destroy();
    container.remove();
  });

  it('keeps the selected content overlay aligned when canvas zoom changes', () => {
    const editor = ArchEmailEditor.create(container);
    editor.importHTML('<p class="zoom-target">Zoom me</p>');

    const canvas = (editor as any).canvas;
    const iframe = canvas.iframe as HTMLIFrameElement;
    const p = iframe.contentDocument!.querySelector('.zoom-target') as HTMLElement;
    const rect = (left: number, top: number, width: number, height: number) => ({
      left, top, width, height, right: left + width, bottom: top + height
    }) as DOMRect;

    canvas.containerElement.getBoundingClientRect = () => rect(100, 50, 800, 600);
    iframe.getBoundingClientRect = () => rect(120, 70, 600, 400);
    p.getBoundingClientRect = () => rect(10, 20, 100, 40);
    p.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    const overlay = container.querySelector('.arch-canvas-overlay .arch-selection-overlay') as HTMLElement;

    canvas.setZoom(1.5);
    expect(overlay.style.left).toBe('35px');
    expect(overlay.style.top).toBe('50px');
    expect(overlay.style.width).toBe('150px');
    expect(overlay.style.height).toBe('60px');

    canvas.setZoom(0.5);
    expect(overlay.style.left).toBe('25px');
    expect(overlay.style.top).toBe('30px');
    expect(overlay.style.width).toBe('50px');
    expect(overlay.style.height).toBe('20px');

    editor.destroy();
  });

  it('animates 3-column displacement transitions live during left/right drag and cleans up on drop & export', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);

    const threeColHtml = `<!DOCTYPE html>
<html>
<body>
  <table class="row row-1" width="100%">
    <tbody><tr><td>
      <table class="row-content" width="600">
        <tbody><tr>
          <td class="column column-1" width="33.33%"><p class="p1">Col 1</p></td>
          <td class="column column-2" width="33.33%"><p class="p2">Col 2</p></td>
          <td class="column column-3" width="33.33%"><p class="p3">Col 3</p></td>
        </tr></tbody>
      </table>
    </td></tr></tbody>
  </table>
</body>
</html>`;

    editor.importHTML(threeColHtml);
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;
    const col1 = ifrDoc.querySelector('td.column-1') as HTMLElement;
    const col2 = ifrDoc.querySelector('td.column-2') as HTMLElement;
    const col3 = ifrDoc.querySelector('td.column-3') as HTMLElement;
    const canvas = (editor as any).canvas;

    // 1. Start dragging `col2` and hover over `col1` (moving LEFT):
    //    `col1` smoothly slides to the RIGHT (`+200px`), while `col2` slides to the LEFT (`-200px`)!
    canvas.draggedUnit = col2;
    canvas.updateDropTargetForElement(col1, 40, 20);

    expect(col1.classList.contains('arch-col-displace-ready')).toBe(true);
    expect(col1.dataset.archDisplaced).toBe('right');
    expect(col1.style.transform).toBe('translate3d(200px, 0, 0)');
    expect(col2.dataset.archDisplaced).toBe('left');
    expect(col2.style.transform).toBe('translate3d(-200px, 0, 0)');
    expect(col3.dataset.archDisplaced).toBeUndefined();

    // 2. Dragging `col3` all the way LEFT onto `col1`:
    //    Both `col1` and `col2` slide to the RIGHT (`+200px`), while `col3` slides LEFT (`-400px`)!
    canvas.draggedUnit = col3;
    canvas.updateDropTargetForElement(col1, 40, 20);

    expect(col1.dataset.archDisplaced).toBe('right');
    expect(col1.style.transform).toBe('translate3d(200px, 0, 0)');
    expect(col2.dataset.archDisplaced).toBe('right');
    expect(col2.style.transform).toBe('translate3d(200px, 0, 0)');
    expect(col3.dataset.archDisplaced).toBe('left');
    expect(col3.style.transform).toBe('translate3d(-400px, 0, 0)');

    // 3. Exported HTML while mid-drag or after drop strips all temporary transition classes and transforms
    const exportedMidDrag = editor.getHTML();
    expect(exportedMidDrag).not.toContain('arch-col-displace-ready');
    expect(exportedMidDrag).not.toContain('data-arch-displaced');
    expect(exportedMidDrag).not.toContain('translate3d');

    // 4. Executing drop commits the reorder (`[col3, col1, col2]`) and removes all inline transforms
    canvas.executeDrop('arch-move-unit');
    const colsAfterDrop = Array.from(ifrDoc.querySelectorAll('td.column'));
    expect(colsAfterDrop).toEqual([col3, col1, col2]);
    expect(col1.style.transform).toBe('');
    expect(col2.style.transform).toBe('');
    expect(col3.style.transform).toBe('');

    editor.destroy();
  });
});

describe('Figma vertical displacement', () => {
  it('nests a dragged row in the column under the pointer', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);
    editor.importHTML(`<div id="source-host">
      <table class="row" id="source-row"><tbody><tr>
        <td class="column"><table class="paragraph_block"><tbody><tr><td><p>Source</p></td></tr></tbody></table></td>
      </tr></tbody></table>
    </div>
    <div id="target-host">
      <table class="row" id="target-row"><tbody><tr>
        <td class="column" id="target-column"><table class="paragraph_block" id="target-block"><tbody><tr><td><p>Target</p></td></tr></tbody></table></td>
      </tr></tbody></table>
    </div>`);

    const doc = (container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement).contentDocument!;
    const sourceRow = doc.querySelector('#source-row') as HTMLElement;
    const targetRow = doc.querySelector('#target-row') as HTMLElement;
    const targetColumn = doc.querySelector('#target-column') as HTMLElement;
    const targetContent = targetColumn.querySelector('p') as HTMLElement;
    const canvas = (editor as any).canvas;

    sourceRow.querySelector('p')!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    sourceRow.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    canvas.handlePointerDragMove(10, 30);
    canvas.updateDropTargetForElement(targetContent, 10, 10);

    expect(canvas.hoveredDropTarget === targetRow).toBe(false);
    canvas.finishPointerDrag();
    expect(targetColumn.contains(sourceRow)).toBe(true);
    expect(targetRow.contains(sourceRow)).toBe(true);
    expect(sourceRow.querySelector('p')!.textContent).toBe('Source');
    editor.destroy();
  });

  it('nests a dragged row into an empty column slot', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);
    editor.importHTML(`<div id="source-host">
      <table class="row" id="source-row"><tbody><tr>
        <td class="column"><table class="paragraph_block"><tbody><tr><td><p>Source</p></td></tr></tbody></table></td>
      </tr></tbody></table>
    </div>
    <div id="target-host">
      <table class="row"><tbody><tr><td class="column" id="target-column"></td></tr></tbody></table>
    </div>`);

    const doc = (container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement).contentDocument!;
    const sourceRow = doc.querySelector('#source-row') as HTMLElement;
    const targetColumn = doc.querySelector('#target-column') as HTMLElement;

    expect(moveUnitToTarget(sourceRow, targetColumn, 'after', true)).toBe(true);
    expect(targetColumn.contains(sourceRow)).toBe(true);
    expect(sourceRow.querySelector('p')!.textContent).toBe('Source');
    editor.destroy();
  });

  it('wraps a dragged table row when nesting it in an empty column', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);
    editor.importHTML(`<table><tbody><tr id="source-row">
      <td class="column"><p>Left</p></td>
      <td class="column"><p>Right</p></td>
    </tr></tbody></table>
    <div id="target-host">
      <table class="row"><tbody><tr><td class="column" id="target-column"></td></tr></tbody></table>
    </div>`);

    const doc = (container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement).contentDocument!;
    const sourceRow = doc.querySelector('#source-row') as HTMLElement;
    const targetColumn = doc.querySelector('#target-column') as HTMLElement;

    expect(moveUnitToTarget(sourceRow, targetColumn, 'after', true)).toBe(true);
    const nestedTable = targetColumn.querySelector(':scope > table');
    expect(nestedTable).not.toBeNull();
    expect(nestedTable?.querySelector('#source-row')?.textContent).toContain('Left');
    editor.destroy();
  });

  it('slides sibling rows/blocks vertically during up/down drag, ignores displaced geometry when hit-testing, and cleans up on drop & export', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);

    editor.importHTML(`<!DOCTYPE html>
<html><body>
  <table class="nl-container" width="100%"><tbody><tr><td>
    <table class="row row-1" width="100%"><tbody><tr><td><p>One</p></td></tr></tbody></table>
    <table class="row row-2" width="100%"><tbody><tr><td><p>Two</p></td></tr></tbody></table>
    <table class="row row-3" width="100%"><tbody><tr><td><p>Three</p></td></tr></tbody></table>
  </td></tr></tbody></table>
</body></html>`);

    const ifrDoc = (container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement).contentDocument!;
    const [r1, r2, r3] = ['row-1', 'row-2', 'row-3'].map((c) => ifrDoc.querySelector(`.${c}`) as HTMLElement);
    const canvas = (editor as any).canvas;

    // jsdom has no layout: three 100px-tall rows stacked at 0/100/200, rects follow the live displacement
    [r1, r2, r3].forEach((el, i) => {
      el.getBoundingClientRect = () => {
        const dy = parseFloat(el.dataset.archDisplaceY || '0') || 0;
        return { left: 0, right: 600, width: 600, height: 100, top: i * 100 + dy, bottom: i * 100 + 100 + dy } as DOMRect;
      };
    });
    r1.parentElement!.getBoundingClientRect = () =>
      ({ left: 0, right: 600, width: 600, height: 300, top: 0, bottom: 300 }) as DOMRect;

    // Drag row-3 up onto row-1: rows 1 & 2 slide DOWN 100px, row-3 slides UP 200px
    canvas.draggedUnit = r3;
    canvas.updateDropTargetForElement(r1, 40, 20);
    expect(r1.dataset.archDisplaced).toBe('down');
    expect(r1.style.transform).toBe('translate3d(0, 100px, 0)');
    expect(r2.style.transform).toBe('translate3d(0, 100px, 0)');
    expect(r3.dataset.archDisplaced).toBe('up');
    expect(r3.style.transform).toBe('translate3d(0, -200px, 0)');

    // Pointer now sits over displaced row-2 geometry (y=150 is row-2's untransformed slot) -> hit-test uses slots, no oscillation
    canvas.updateDropTargetForElement(r1, 40, 150);
    expect(canvas.hoveredDropTarget).toBe(r2);

    // Back over its own home slot: everything glides home
    canvas.updateDropTargetForElement(r3, 40, 250);
    expect(r1.style.transform).toBe('');
    expect(r3.style.transform).toBe('');

    canvas.updateDropTargetForElement(r1, 40, 20);
    const exported = editor.getHTML();
    expect(exported).not.toContain('translate3d');
    expect(exported).not.toContain('data-arch-displace');

    canvas.executeDrop('arch-move-unit');
    expect(Array.from(ifrDoc.querySelectorAll('table.row'))).toEqual([r3, r1, r2]);
    expect(r1.style.transform).toBe('');
    editor.destroy();
  });

  it('never inflates vertical displacement when getBoundingClientRect is mid-transition across unequal-height rows and supports <tr>-wrapped rows', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);

    editor.importHTML(`<!DOCTYPE html>
<html><body>
  <table class="nl-container" width="100%"><tbody><tr><td>
    <table class="row row-1" width="100%"><tbody><tr><td><p>Header (100px)</p></td></tr></tbody></table>
    <table class="row row-2" width="100%"><tbody><tr><td><p>Hero (300px)</p></td></tr></tbody></table>
    <table class="row row-3" width="100%"><tbody><tr><td><p>Footer (120px)</p></td></tr></tbody></table>
  </td></tr></tbody></table>
</body></html>`);

    const ifrDoc = (container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement).contentDocument!;
    const [r1, r2, r3] = ['row-1', 'row-2', 'row-3'].map((c) => ifrDoc.querySelector(`.${c}`) as HTMLElement);
    const canvas = (editor as any).canvas;

    // Simulate a real browser mid-transition: at t=20ms of a 200ms transition, getBoundingClientRect().top
    // only reflects 15% of the target transform (`dy * 0.15`), NOT 100% of `dy`!
    const naturalLayout = [
      { top: 0, height: 100 },
      { top: 100, height: 300 },
      { top: 400, height: 120 }
    ];
    [r1, r2, r3].forEach((el, i) => {
      el.getBoundingClientRect = () => {
        const dy = parseFloat(el.dataset.archDisplaceY || '0') || 0;
        const inFlightDy = dy * 0.15;
        const top = naturalLayout[i].top + inFlightDy;
        return {
          left: 0,
          right: 600,
          width: 600,
          height: naturalLayout[i].height,
          top,
          bottom: top + naturalLayout[i].height
        } as DOMRect;
      };
    });
    r1.parentElement!.getBoundingClientRect = () =>
      ({ left: 0, right: 600, width: 600, height: 520, top: 0, bottom: 520 }) as DOMRect;

    // Step 1: Drag r3 (120px tall, at top=400) up onto r2 (300px tall, at top=100)
    canvas.draggedUnit = r3;
    canvas.updateDropTargetForElement(r2, 40, 200);
    expect(r2.style.transform).toBe('translate3d(0, 120px, 0)');
    expect(r3.style.transform).toBe('translate3d(0, -300px, 0)');

    // Step 2: While r2 and r3 are only 15% through their CSS transition, move pointer up onto r1 (at y=30)!
    // Displacement must remain exact (+120px for r1 & r2, -400px for r3) and NEVER inflate/fly far away!
    canvas.updateDropTargetForElement(r1, 40, 30);
    expect(r1.style.transform).toBe('translate3d(0, 120px, 0)');
    expect(r2.style.transform).toBe('translate3d(0, 120px, 0)');
    expect(r3.style.transform).toBe('translate3d(0, -400px, 0)');
    // Displaced target must not show duplicate inset box-shadow line while sliding
    expect(r1.classList.contains('arch-drop-line-top')).toBe(false);

    // Step 3: Verify single-table `<tr>`-wrapped multi-column rows (like examples/index.html) escalate to `<tr>` and reorder cleanly
    editor.importHTML(`<!DOCTYPE html>
<html><body>
  <table width="100%"><tr><td>
    <table width="600"><tbody>
      <tr class="tr-header"><td><h1>Header</h1></td></tr>
      <tr class="tr-grid"><td>
        <table width="100%"><tr>
          <td class="responsive-col" width="270"><h3>Left</h3></td>
          <td width="20"></td>
          <td class="responsive-col" width="270"><h3>Right</h3></td>
        </tr></table>
      </td></tr>
      <tr class="tr-footer"><td><p>Footer</p></td></tr>
    </tbody></table>
  </td></tr></table>
</body></html>`);
    const trHeader = ifrDoc.querySelector('tr.tr-header') as HTMLElement;
    const trGrid = ifrDoc.querySelector('tr.tr-grid') as HTMLElement;
    const innerGridRow = trGrid.querySelector('table tr') as HTMLElement;
    expect(moveUnitToTarget(innerGridRow, trHeader, 'before')).toBe(true);
    expect(Array.from(trHeader.parentElement!.children)[0]).toBe(trGrid);

    editor.destroy();
  });

  it('correctly detects horizontal axis and animates horizontal live displacement for inline-block menu links with MSO comments', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);

    const html = `<div class="menu-links" contenteditable="true" spellcheck="false">
<!--[if mso]><table role="presentation" border="0" cellpadding="0" cellspacing="0" align="center" style=""><tr style="text-align:center;"><![endif]-->
<!--[if mso]><td style="padding:10px;"><![endif]--><a href="#" target="_blank" title="HALLOWEEN" style="display:inline-block;" class="arch-selected-element">HALLOWEEN</a><!--[if mso]></td><![endif]-->
<!--[if mso]><td style="padding:10px;"><![endif]--><a href="#" target="_blank" title="NEW" style="display:inline-block;">NEW</a><!--[if mso]></td><![endif]-->
<!--[if mso]><td style="padding:10px;"><![endif]--><a href="#" target="_blank" title="GIFTS" style="display:inline-block;">GIFTS</a><!--[if mso]></td><![endif]-->
<!--[if mso]></tr></table><![endif]-->
</div>`;

    editor.importHTML(html);
    const ifrDoc = (container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement).contentDocument!;
    const a1 = ifrDoc.querySelector('a[title="HALLOWEEN"]') as HTMLElement;
    const a2 = ifrDoc.querySelector('a[title="NEW"]') as HTMLElement;
    const a3 = ifrDoc.querySelector('a[title="GIFTS"]') as HTMLElement;
    const canvas = (editor as any).canvas;

    // Mock horizontal layout: each link is 100px wide, arranged at left: 0, 100, 200
    [a1, a2, a3].forEach((el, i) => {
      el.getBoundingClientRect = () => {
        const dx = parseFloat(el.dataset.archDisplaceX || '0') || 0;
        return {
          left: i * 100 + dx,
          right: (i + 1) * 100 + dx,
          width: 100,
          height: 36,
          top: 10,
          bottom: 46
        } as DOMRect;
      };
    });

    // 1. Dragging HALLOWEEN (a1) to the right onto NEW (a2):
    //    NEW slides to the LEFT (translate3d(-100px, 0, 0)) on the X axis, and HALLOWEEN slides to the RIGHT!
    canvas.draggedUnit = a1;
    canvas.updateDropTargetForElement(a2, 150, 20);

    expect(a1.dataset.archDisplaced).toBe('right');
    expect(a1.style.transform).toBe('translate3d(100px, 0, 0)');
    expect(a2.dataset.archDisplaced).toBe('left');
    expect(a2.style.transform).toBe('translate3d(-100px, 0, 0)');
    expect(canvas.dropIndicatorEl?.classList.contains('arch-figma-drop-indicator--vertical')).toBe(true);

    // 2. Committing drop swaps the links and preserves MSO comments
    canvas.executeDrop('arch-move-unit');
    const reordered = Array.from(ifrDoc.querySelectorAll('a')).map((a) => a.getAttribute('title'));
    expect(reordered).toEqual(['NEW', 'HALLOWEEN', 'GIFTS']);

    // MSO comments are preserved around the moved links
    const rawInner = ifrDoc.body.innerHTML;
    expect(rawInner).toContain('<!--[if mso]><td style="padding:10px;"><![endif]--><a href="#" target="_blank" title="NEW"');
    expect(rawInner).toContain('<!--[if mso]><td style="padding:10px;"><![endif]--><a href="#" target="_blank" title="HALLOWEEN"');

    editor.destroy();
  });

  it('shows a visible blinking black cursor and places caret on a single click', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);

    const html = `<div class="menu-links" contenteditable="true" spellcheck="false">
<a href="#" target="_blank" title="HALLOWEEN" style="display:inline-block;padding:10px;font-size:12px;color:#000000;">HALLOWEEN</a>
</div>`;

    editor.importHTML(html);
    const ifrDoc = (container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement).contentDocument!;
    const a1 = ifrDoc.querySelector('a[title="HALLOWEEN"]') as HTMLElement;
    const canvas = (editor as any).canvas;

    // Verify injected editor style rules:
    // 1) Active edit text rules MUST override parent contenteditable="true" transparent rules
    const styleEl = ifrDoc.getElementById('arch-canvas-editor-style') as HTMLStyleElement;
    expect(styleEl).toBeTruthy();
    expect(styleEl.textContent).toContain('caret-color: #000000 !important;');
    expect(styleEl.textContent).toContain('a.arch-editing-text');
    expect(styleEl.textContent).toContain('display: inline-flex !important;');
    expect(styleEl.textContent).toContain('line-height: normal !important;');
    expect(styleEl.textContent).toMatch(
      /\.arch-editing-text\.arch-selected-element\s*\{\s*outline:\s*none\s*!important;/
    );

    // Mock caret placement API in test DOM environment
    ifrDoc.caretRangeFromPoint = (_x: number, _y: number) => {
      const range = ifrDoc.createRange();
      range.selectNodeContents(a1.firstChild || a1);
      range.collapse(true);
      return range;
    };

    a1.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: 50, clientY: 20 }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(a1);
    expect(ifrDoc.querySelector('.arch-editing-text')).toBeNull();

    a1.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: 50, clientY: 20 }));
    expect(ifrDoc.querySelector('.arch-editing-text')).toBe(a1);
    expect(a1.classList.contains('arch-editing-text')).toBe(true);

    // Caret color is explicitly black
    expect(a1.style.getPropertyValue('caret-color')).toBe('#000000');

    // Selection range was positioned inside a1
    const sel = ifrDoc.defaultView?.getSelection();
    expect(sel?.rangeCount).toBeGreaterThan(0);
    const activeRange = sel?.getRangeAt(0);
    expect(a1.contains(activeRange!.startContainer)).toBe(true);

    // Exiting text edit mode removes .arch-editing-text and clears caret-color property
    canvas.exitTextEditMode();
    expect(ifrDoc.querySelector('.arch-editing-text')).toBeNull();
    expect(a1.style.getPropertyValue('caret-color')).toBe('');

    editor.destroy();
  });

  it('moves the selected single-child block instead of its enclosing column', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);
    editor.importHTML(`<table class="row"><tbody><tr>
      <td class="column col-left"><table class="paragraph_block" id="source"><tbody><tr><td><p>Source</p></td></tr></tbody></table></td>
      <td class="column col-right"><table class="paragraph_block" id="target"><tbody><tr><td><p>Target</p></td></tr></tbody></table></td>
    </tr></tbody></table>`);

    const doc = (container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement).contentDocument!;
    const source = doc.querySelector('#source') as HTMLElement;
    const target = doc.querySelector('#target') as HTMLElement;
    const sourceContent = source.querySelector('p') as HTMLElement;
    const row = doc.querySelector('table.row') as HTMLElement;
    const leftColumn = doc.querySelector('.col-left') as HTMLElement;
    const rightColumn = doc.querySelector('.col-right') as HTMLElement;
    const canvas = (editor as any).canvas;

    row.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(canvas.activeMoveableUnit === row).toBe(true);
    sourceContent.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
    expect(canvas.activeMoveableUnit === leftColumn).toBe(true);
    sourceContent.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
    expect(canvas.activeMoveableUnit === source).toBe(true);
    sourceContent.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    canvas.handlePointerDragMove(30, 10);
    expect(canvas.draggedUnit === source).toBe(true);

    canvas.updateDropTargetForElement(target, 100, 10);
    canvas.finishPointerDrag();

    expect(leftColumn.querySelector('#source')).toBeNull();
    expect(rightColumn.querySelector('#source')).toBe(source);
    expect(rightColumn.querySelector('#target')).toBe(target);
    editor.destroy();
  });

  it('keeps the selected row as the drag unit', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);
    editor.importHTML(`<table class="row" id="source-row"><tbody><tr>
      <td class="column col-left"><table class="paragraph_block"><tbody><tr><td><p>Source</p></td></tr></tbody></table></td>
      <td class="column col-right"><table class="paragraph_block"><tbody><tr><td><p>Right</p></td></tr></tbody></table></td>
    </tr></tbody></table>
    <table class="row" id="target-row"><tbody><tr>
      <td class="column"><table class="paragraph_block"><tbody><tr><td><p>Other row</p></td></tr></tbody></table></td>
    </tr></tbody></table>`);

    const doc = (container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement).contentDocument!;
    const sourceRow = doc.querySelector('#source-row') as HTMLElement;
    const targetRow = doc.querySelector('#target-row') as HTMLElement;
    const sourceContent = sourceRow.querySelector('p') as HTMLElement;
    const canvas = (editor as any).canvas;

    sourceRow.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(canvas.activeMoveableUnit === sourceRow).toBe(true);
    sourceContent.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    canvas.handlePointerDragMove(30, 10);

    expect(canvas.draggedUnit === sourceRow).toBe(true);
    canvas.updateDropTargetForElement(targetRow, 10, 100);
    canvas.finishPointerDrag();

    expect(sourceRow.parentElement).toBe(targetRow.parentElement);
    expect(sourceRow.compareDocumentPosition(targetRow) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    editor.destroy();
  });

  it('drills down into social icon strip and drags icons between each other without moving parent td column', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);

    const html = `<table class="row" border="0" cellpadding="0" cellspacing="0" role="presentation" style="width:100%;">
  <tbody>
    <tr>
      <td class="column col-left" width="50%">
        <p>HOLO</p>
      </td>
      <td class="column col-right" width="50%">
        <table border="0" cellpadding="0" cellspacing="0" role="presentation" style="width:100%;">
          <tbody>
            <tr>
              <td align="right" class="o" style="font-size:0px;padding:0;word-break:break-word;">
                <!--[if mso | IE]><table align="right" border="0" cellpadding="0" cellspacing="0" role="presentation"><tr><td><![endif]-->
                <table align="right" border="0" cellpadding="0" cellspacing="0" role="presentation" style="float:none;display:inline-table;" class="icon-x">
                  <tbody><tr><td><a href="https://x.com"><img height="24" width="24" src="x.png" alt="X"></a></td></tr></tbody>
                </table>
                <!--[if mso | IE]></td><td><![endif]-->
                <table align="right" border="0" cellpadding="0" cellspacing="0" role="presentation" style="float:none;display:inline-table;" class="icon-insta">
                  <tbody><tr><td><a href="https://instagram.com"><img height="24" width="24" src="instagram.png" alt="Instagram"></a></td></tr></tbody>
                </table>
                <!--[if mso | IE]></td><td><![endif]-->
                <table align="right" border="0" cellpadding="0" cellspacing="0" role="presentation" style="float:none;display:inline-table;" class="icon-linkedin">
                  <tbody><tr><td><a href="https://linkedin.com"><img height="24" width="24" src="linkedin.png" alt="LinkedIn"></a></td></tr></tbody>
                </table>
                <!--[if mso | IE]></td></tr></table><![endif]-->
              </td>
            </tr>
          </tbody>
        </table>
      </td>
    </tr>
  </tbody>
</table>`;

    editor.importHTML(html);
    const ifrDoc = (container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement).contentDocument!;
    const colRight = ifrDoc.querySelector('.col-right') as HTMLElement;
    const iconX = ifrDoc.querySelector('.icon-x') as HTMLElement;
    const iconInsta = ifrDoc.querySelector('.icon-insta') as HTMLElement;
    const iconLinkedin = ifrDoc.querySelector('.icon-linkedin') as HTMLElement;
    const imgX = iconX.querySelector('img') as HTMLElement;
    const canvas = (editor as any).canvas;

    // First click selects parent column; second click selects the image directly
    imgX.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    imgX.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(imgX);

    // Select the icon table as the drag unit before testing icon reordering.
    canvas.selectUnit(iconX, iconX);
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(iconX);

    // Mock horizontal rects for the 3 icons (40px wide each, at x=400, 440, 480)
    [iconX, iconInsta, iconLinkedin].forEach((el, i) => {
      el.getBoundingClientRect = () => {
        const dx = parseFloat(el.dataset.archDisplaceX || '0') || 0;
        return {
          left: 400 + i * 40 + dx,
          right: 440 + i * 40 + dx,
          width: 40,
          height: 24,
          top: 10,
          bottom: 34
        } as DOMRect;
      };
    });

    // 4. Starting pointer drag horizontally on the selected X icon:
    //    It MUST drag the X icon itself (iconX), NEVER escalating to the parent td.col-right!
    imgX.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 410, clientY: 20, button: 0 }));
    canvas.handlePointerDragMove(430, 20); // 20px rightward drag

    expect(canvas.draggedUnit).toBe(iconX);
    expect(canvas.draggedUnit).not.toBe(colRight);

    // 5. Dragging over Instagram icon:
    //    Instagram displaces left (-40px), X displaces right (+40px), drop line is vertical
    canvas.updateDropTargetForElement(iconInsta, 450, 20);
    expect(iconX.dataset.archDisplaced).toBe('right');
    expect(iconInsta.dataset.archDisplaced).toBe('left');
    expect(iconInsta.style.transform).toBe('translate3d(-40px, 0, 0)');
    expect(canvas.dropIndicatorEl?.classList.contains('arch-figma-drop-indicator--vertical')).toBe(true);

    // 6. Committing drop swaps the icons inside td.o while keeping MSO comments intact
    canvas.finishPointerDrag();
    const iconClasses = Array.from(ifrDoc.querySelectorAll('td.o > table')).map((t) => t.className.replace(/\s*arch-selected-element\s*/, '').trim());
    expect(iconClasses).toEqual(['icon-insta', 'icon-x', 'icon-linkedin']);

    // MSO comments between the swapped tables remain valid
    const rawHTML = ifrDoc.body.innerHTML;
    expect(rawHTML).toContain('<!--[if mso | IE]></td><td><![endif]-->');

    editor.destroy();
  });

  it('clamps floating toolbar and dimensions pill within container boundaries on right/top edges', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);

    const html = `<table><tr><td id="top-right-cell" style="width:50px;height:24px;">Button</td></tr></table>`;
    editor.importHTML(html);

    const canvas = (editor as any).canvas;
    const containerEl = canvas.containerElement as HTMLElement;
    const iframeEl = canvas.iframe as HTMLElement;
    const ifrDoc = (iframeEl as HTMLIFrameElement).contentDocument!;
    const cell = ifrDoc.querySelector('#top-right-cell') as HTMLElement;

    // Mock container geometry: 600px wide, 500px high
    containerEl.getBoundingClientRect = () =>
      ({ left: 100, top: 100, width: 600, height: 500, right: 700, bottom: 600 } as DOMRect);
    iframeEl.getBoundingClientRect = () =>
      ({ left: 100, top: 100, width: 600, height: 500, right: 700, bottom: 600 } as DOMRect);

    // Mock cell positioned near top-right edge (x=550, y=10)
    cell.getBoundingClientRect = () =>
      ({ left: 550, top: 10, width: 40, height: 24, right: 590, bottom: 34 } as DOMRect);

    canvas.selectUnit(cell, cell);
    canvas.enterTextEditMode(cell, cell);
    const toolbar = canvas.floatingToolbar as HTMLElement;
    expect(toolbar).toBeTruthy();

    const left = parseFloat(toolbar.style.left);
    const top = parseFloat(toolbar.style.top);

    // 1. Right-edge clamping: with toolbar width ~260px, left must NOT exceed containerWidth - toolbarWidth - 8 (~332px)
    expect(left).toBeLessThanOrEqual(340);
    expect(left).toBeGreaterThanOrEqual(4);

    // 2. Top-edge flip: since y=10 is < toolbarHeight + 6, toolbar flips BELOW cell (y > 34) instead of clipping
    expect(top).toBeGreaterThanOrEqual(34);

    // 3. Dimensions pill is clamped within container boundaries
    if (canvas.dimensionsBadge) {
      const dimLeft = parseFloat(canvas.dimensionsBadge.style.left);
      expect(dimLeft).toBeLessThan(600);
      expect(dimLeft).toBeGreaterThan(0);
    }

    editor.destroy();
  });

  it('handles global Escape key to exit text editing and climb container hierarchy from anywhere', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);

    const html = `<table class="row"><tr><td class="column col-1"><p id="txt">Editable Text</p></td><td class="column col-2"><p>Col 2</p></td></tr></table>`;
    editor.importHTML(html);

    const canvas = (editor as any).canvas;
    const ifrDoc = (canvas.iframe as HTMLIFrameElement).contentDocument!;
    const p = ifrDoc.querySelector('#txt') as HTMLElement;
    const col = ifrDoc.querySelector('.col-1') as HTMLElement;
    const row = ifrDoc.querySelector('.row') as HTMLElement;

    // Drill down to p and enter inline text edit mode
    canvas.selectUnit(p, p);
    canvas.enterTextEditMode(p, p);
    expect(canvas.isEditingText).toBe(true);

    // Press Escape on window (e.g. while focus was anywhere in the window)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(canvas.isEditingText).toBe(false);

    // Press Escape again: climbs from child (p) to Column
    canvas.selectUnit(p, p);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(canvas.activeMoveableUnit).toBe(col);

    // Press Escape again: climbs from Column to Row
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(canvas.activeMoveableUnit).toBe(row);

    editor.destroy();
  });

  it('performs non-adjacent MSO ghost-table swaps cleanly and cleans up duplicate comments on deletion', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);

    const html = `<div class="strip">
      <!--[if mso]><table><tr><td><![endif]-->
      <div class="item-0">Item 0</div>
      <!--[if mso]></td><td><![endif]-->
      <div class="item-1">Item 1</div>
      <!--[if mso]></td><td><![endif]-->
      <div class="item-2">Item 2</div>
      <!--[if mso]></td></tr></table><![endif]-->
    </div>`;
    editor.importHTML(html);

    const ifrDoc = (container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement).contentDocument!;
    const item0 = ifrDoc.querySelector('.item-0') as HTMLElement;
    const item2 = ifrDoc.querySelector('.item-2') as HTMLElement;

    // Non-adjacent move: move item 0 after item 2 (0 jumps over 1 and 2)
    (editor as any).canvas.selectUnit(item0, item0);
    const moved = (editor as any).canvas.moveSelectedElement ? true : false;
    expect(moved).toBe(true);

    // Move item0 past item2 using glue.moveUnitToTarget
    moveUnitToTarget(item0, item2, 'after');

    const itemsAfter = Array.from(ifrDoc.querySelectorAll('.strip > div')).map((el) =>
      el.className.replace(/\s*arch-selected-element\s*/, '').trim()
    );
    expect(itemsAfter).toEqual(['item-1', 'item-2', 'item-0']);

    // MSO separator comments must still exist and separate the 3 items cleanly
    const stripHtml = ifrDoc.querySelector('.strip')!.innerHTML;
    const sepCount = (stripHtml.match(/<!--\[if mso\]><\/td><td><!\[endif\]-->/g) || []).length;
    expect(sepCount).toBe(2);

    // Delete item-2: duplicate adjacent MSO separator comment must be removed
    removeUnit(item2);
    const stripHtmlAfterDelete = ifrDoc.querySelector('.strip')!.innerHTML;
    const sepCountAfterDelete = (stripHtmlAfterDelete.match(/<!--\[if mso\]><\/td><td><!\[endif\]-->/g) || []).length;
    expect(sepCountAfterDelete).toBe(1);

    editor.destroy();
  });
  it('reduces image block padding from properties sidebar options live on the enclosing td.pad', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);

    const imageBlockHtml = `<!DOCTYPE html>
<html>
<body>
  <table class="nl-container" width="100%" role="presentation">
    <tbody><tr><td>
      <table class="image_block block-1" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation">
        <tbody>
          <tr>
            <td class="pad" style="padding: 12px 20px;">
              <div class="alignment" align="center">
                <img src="https://example.com/banner.jpg" width="244" alt="Banner visual" />
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </td></tr></tbody>
  </table>
</body>
</html>`;

    editor.importHTML(imageBlockHtml);
    const iframe = container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement;
    const ifrDoc = iframe.contentDocument!;

    const img = ifrDoc.querySelector('img') as HTMLElement;
    const padTd = ifrDoc.querySelector('td.pad') as HTMLElement;
    expect(img).toBeTruthy();
    expect(padTd).toBeTruthy();

    // 1. Select the image element
    img.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    // 2. The Inspector must read the actual padding from td.pad (12px 20px -> top/all 12px)
    const allPadInp = container.querySelector('#stp-pad-all') as HTMLInputElement;
    expect(allPadInp).toBeTruthy();
    expect(allPadInp.value).toBe('12');

    // 3. Changing #stp-pad-all to 4px updates the enclosing td.pad padding live
    allPadInp.value = '4';
    allPadInp.dispatchEvent(new Event('change'));

    expect(padTd.style.padding).toBe('4px');

    // 4. Switching to More options shows per-side controls
    const moreChk = container.querySelector('#chk-pad-more') as HTMLInputElement;
    moreChk.checked = true;
    moreChk.dispatchEvent(new Event('change'));

    const topPadInp = container.querySelector('#stp-pad-top') as HTMLInputElement;
    expect(topPadInp).toBeTruthy();
    expect(topPadInp.value).toBe('4');

    // 5. Changing top padding to 0px updates td.pad paddingTop without resetting to default 20px
    topPadInp.value = '0';
    topPadInp.dispatchEvent(new Event('change'));

    expect(padTd.style.paddingTop).toBe('0px');

    editor.destroy();
    container.remove();
  });

  it('smart hover: highlights first parent structural unit on element hover and prevents parent and child from both showing borders simultaneously', () => {
    const container = document.createElement('div');
    container.id = 'hover-test-container';
    document.body.appendChild(container);

    const html = `
      <table class="row row-1" border="0" cellpadding="0" cellspacing="0" width="100%">
        <tr>
          <td class="column col-1">
            <table class="button_block" border="0" cellpadding="0" cellspacing="0">
              <tr>
                <td>
                  <a href="#" class="button"><span class="btn-txt">Click Me</span></a>
                </td>
              </tr>
            </table>
            <table class="text_block" border="0" cellpadding="0" cellspacing="0">
              <tr>
                <td>
                  <p class="desc">Sample paragraph text</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    `;

    const editor = new ArchEmailEditor(container);
    editor.importHTML(html);

    const canvas = (editor as any).canvas;
    const ifrDoc = canvas.iframe.contentDocument as Document;

    const row = ifrDoc.querySelector('.row-1') as HTMLElement;
    const btnBlock = ifrDoc.querySelector('.button_block') as HTMLElement;
    const btnSpan = ifrDoc.querySelector('.btn-txt') as HTMLElement;
    const textBlock = ifrDoc.querySelector('.text_block') as HTMLElement;
    const descP = ifrDoc.querySelector('.desc') as HTMLElement;

    // 1. Hovering inner leaf span (.btn-txt) highlights its first parent element (.button_block), NOT the leaf span itself
    btnSpan.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(btnBlock.classList.contains('arch-hover-element')).toBe(true);
    expect(btnSpan.classList.contains('arch-hover-element')).toBe(false);
    expect(row.classList.contains('arch-hover-element')).toBe(false);

    // 2. Hovering paragraph leaf (.desc) switches hover to its first parent (.text_block)
    descP.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(textBlock.classList.contains('arch-hover-element')).toBe(true);
    expect(btnBlock.classList.contains('arch-hover-element')).toBe(false);
    expect(descP.classList.contains('arch-hover-element')).toBe(false);
    expect(row.classList.contains('arch-hover-element')).toBe(false);

    // 3. Hovering outside / mouseleave cleanly clears hover outlines
    ifrDoc.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
    expect(ifrDoc.querySelectorAll('.arch-hover-element').length).toBe(0);

    // 4. When Row is selected (outline 2px), hovering child block inside it suspends parent outline (.arch-has-hovered-child)
    canvas.selectUnit(row, row);
    expect(row.classList.contains('arch-selected-element')).toBe(true);

    btnSpan.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(btnBlock.classList.contains('arch-hover-element')).toBe(true);
    expect(row.classList.contains('arch-has-hovered-child')).toBe(true);
    // Never show both: child has hover outline, parent's outline is suspended

    // 5. When cursor leaves child back to outer canvas, parent outline is restored
    ifrDoc.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
    expect(row.classList.contains('arch-has-hovered-child')).toBe(false);
    expect(row.classList.contains('arch-selected-element')).toBe(true);

    editor.destroy();
    container.remove();
  });

  it('positions resize handles directly on the selected item boundary and restricts column handles to row selection', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const html = `
      <table class="row row-1" width="100%">
        <tr>
          <td class="column column-1" width="50%">
            <table class="button_block" width="100%">
              <tr>
                <td style="padding: 20px;">
                  <a class="button" href="https://example.com" style="display: inline-block; width: 140px; height: 40px;">
                    <span>Click Me</span>
                  </a>
                </td>
              </tr>
            </table>
          </td>
          <td class="column column-2" width="50%">
            <table class="text_block" width="100%">
              <tr>
                <td style="padding: 15px;">
                  <p class="para">Paragraph text here</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    `;

    const editor = new ArchEmailEditor(container);
    editor.importHTML(html);

    const canvas = (editor as any).canvas;
    const ifrDoc = canvas.iframe.contentDocument as Document;
    const overlay = container.querySelector('.arch-canvas-overlay') as HTMLElement;

    const row = ifrDoc.querySelector('.row-1') as HTMLElement;
    const col1 = ifrDoc.querySelector('.column-1') as HTMLElement;
    const col2 = ifrDoc.querySelector('.column-2') as HTMLElement;
    const btn = ifrDoc.querySelector('a.button') as HTMLElement;
    const p = ifrDoc.querySelector('p.para') as HTMLElement;

    // Mock bounding rects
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
    vi.spyOn(col1, 'getBoundingClientRect').mockReturnValue({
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
    vi.spyOn(col2, 'getBoundingClientRect').mockReturnValue({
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
    vi.spyOn(btn, 'getBoundingClientRect').mockReturnValue({
      left: 120,
      right: 260,
      top: 70,
      bottom: 110,
      width: 140,
      height: 40,
      x: 120,
      y: 70,
      toJSON: () => {}
    });

    // 1. Selecting Row displays column resize handles between column 1 & 2
    canvas.selectUnit(row, row);
    expect(overlay.querySelector('.arch-col-resize-handle')).toBeTruthy();
    expect(overlay.querySelector('.arch-resize-handle')).toBeNull();

    // 2. Selecting a block / button element inside column 1 MUST NOT display column resize handles
    canvas.selectUnit(btn, btn);
    expect(overlay.querySelector('.arch-col-resize-handle')).toBeNull();

    // 3. Resize handles for button are positioned on the selected element's boundary
    const eHandle = overlay.querySelector('.arch-resize-handle--e') as HTMLElement;
    expect(eHandle).toBeTruthy();
    expect(btn.classList.contains('arch-selected-element')).toBe(true);

    // 4. Selecting paragraph inside column 2 displays text resize options directly on the text, NOT on parent row
    canvas.selectUnit(p, p);
    expect(overlay.querySelector('.arch-col-resize-handle')).toBeNull();
    expect(overlay.querySelector('.arch-resize-handle--e')).toBeTruthy();

    editor.destroy();
    container.remove();
  });

  it('Figma model: hovering resolves the text parent and one click starts inline editing', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const html = `
      <table class="row row-1" width="100%">
        <tr>
          <td class="column column-1" width="100%">
            <table class="text_block" width="100%">
              <tr>
                <td style="padding: 15px;">
                  <p class="para-item">Figma drill-down text</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    `;

    const editor = new ArchEmailEditor(container);
    editor.importHTML(html);

    const canvas = (editor as any).canvas;
    const ifrDoc = canvas.iframe.contentDocument as Document;
    const overlay = container.querySelector('.arch-canvas-overlay') as HTMLElement;

    const textBlock = ifrDoc.querySelector('.text_block') as HTMLElement;
    const p = ifrDoc.querySelector('.para-item') as HTMLElement;

    // 1. Hovering text: only the first parent structural element hovers (.text_block), child does not hover
    p.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(textBlock.classList.contains('arch-hover-element')).toBe(true);
    expect(p.classList.contains('arch-hover-element')).toBe(false);

    // First click selects the paragraph; second click (or double-click) enters edit mode.
    p.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(canvas.isEditingText).toBe(false);
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(p);
    expect(ifrDoc.querySelector('.arch-editing-text')).toBeNull();
    expect(overlay.querySelector('.arch-rge-text-toolbar')).toBeNull();
    expect(overlay.querySelector('.arch-rge-bottom-actions')).toBeTruthy();
    expect(overlay.querySelector('.arch-canvas-move-handle')).toBeTruthy();
    expect(overlay.querySelector('.arch-resize-handle')).toBeNull();
    expect(overlay.querySelector('.arch-selection-overlay')).toBeTruthy();

    p.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(canvas.isEditingText).toBe(true);
    expect(ifrDoc.querySelector('.arch-editing-text')).toBe(p);
    expect(overlay.querySelector('.arch-rge-text-toolbar')).toBeTruthy();
    expect(overlay.querySelector('.arch-rge-bottom-actions')).toBeNull();
    expect(overlay.querySelector('.arch-canvas-move-handle')).toBeNull();
    expect(overlay.querySelector('.arch-selection-overlay')).toBeTruthy();
    expect((overlay.querySelector('.arch-selection-overlay') as HTMLElement)
      .classList.contains('arch-selection-overlay--move-target')).toBe(true);

    ifrDoc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(canvas.isEditingText).toBe(false);
    expect(ifrDoc.querySelector('.arch-selected-element')).toBe(textBlock);
    expect(overlay.querySelector('.arch-selection-overlay')).not.toBeNull();

    editor.destroy();
    container.remove();
  });

  it('drag and drop does not color surrounding top/bottom items, and selects dropped element with overlay color', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const html = `
      <table class="row row-1" width="100%">
        <tr>
          <td class="column column-1" width="100%">
            <table class="text_block" width="100%">
              <tr>
                <td style="padding: 15px;">
                  <p class="para-1">First paragraph</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    `;

    const editor = new ArchEmailEditor(container);
    editor.importHTML(html);

    const canvas = (editor as any).canvas;
    const ifrDoc = canvas.iframe.contentDocument as Document;
    const overlay = container.querySelector('.arch-canvas-overlay') as HTMLElement;
    const row = ifrDoc.querySelector('.row-1') as HTMLElement;

    // 1. During move: moving past surrounding items shows crisp insertion line without coloring top/bottom items with background color
    canvas.updateDropTargetForElement(row, 200, 100);
    expect(overlay.querySelector('.arch-figma-drop-target-overlay')).toBeNull();
    expect(row.classList.contains('arch-drop-hover')).toBe(false);

    // 2. On drop: inserting a new block selects the new block with the selection overlay color
    canvas.insertBlock('button', row, 'after');
    const selOverlay = overlay.querySelector('.arch-selection-overlay') as HTMLElement;
    expect(selOverlay).not.toBeNull();
    expect(selOverlay.style.display).toBe('block');

    // 3. During pointer drag move: does NOT show tooltip with cursor, changes cursor to grabbing
    const canvasContainer = container.querySelector('.arch-canvas-container') as HTMLElement;
    row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 100, clientY: 100, button: 0 }));
    canvas.handlePointerDragMove(150, 150);
    expect(overlay.querySelector('.arch-figma-drag-ghost')).toBeNull();
    expect(overlay.style.cursor).toBe('grabbing');
    expect(canvasContainer.classList.contains('arch-is-dragging')).toBe(true);

    canvas.finishPointerDrag();
    expect(overlay.style.cursor).toBe('');
    expect(canvasContainer.classList.contains('arch-is-dragging')).toBe(false);

    editor.destroy();
    container.remove();
  });

  it('swaps two columns live and on drop when right side has image and left side has a group of content', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const html = `
      <table class="row" width="100%">
        <tr>
          <td class="column col-left first" width="50%">
            <table class="heading_block" width="100%">
              <tr><td><h1>Heading</h1></td></tr>
            </table>
            <table class="paragraph_block" width="100%">
              <tr><td><p class="para-text">Paragraph</p></td></tr>
            </table>
          </td>
          <td class="column col-right last" width="50%">
            <table class="image_block" width="100%">
              <tr><td><img class="right-img" src="https://example.com/photo.png" width="200" /></td></tr>
            </table>
          </td>
        </tr>
      </table>
    `;

    const editor = new ArchEmailEditor(container);
    editor.importHTML(html);

    const canvas = (editor as any).canvas;
    const ifrDoc = canvas.iframe.contentDocument as Document;
    const colLeft = ifrDoc.querySelector('.col-left') as HTMLElement;
    const colRight = ifrDoc.querySelector('.col-right') as HTMLElement;
    const img = ifrDoc.querySelector('.right-img') as HTMLElement;
    const para = ifrDoc.querySelector('.para-text') as HTMLElement;

    // 1. Select the image and start dragging it over to the left column's paragraph
    img.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    img.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 400, clientY: 50, button: 0 }));
    canvas.handlePointerDragMove(300, 50);

    // 2. Dragging over paragraph in left column should resolve drop target to col-left (column swap)
    canvas.updateDropTargetForElement(para, 100, 50);
    expect(canvas.hoveredDropTarget).toBe(colLeft);
    expect(para.classList.contains('arch-drop-line-bottom')).toBe(false);

    // 3. Completing drag swaps the columns cleanly instead of dumping image into left column
    canvas.finishPointerDrag();
    const colsAfter = Array.from(ifrDoc.querySelectorAll('tr > td.column'));
    expect(colsAfter[0]).toBe(colRight);
    expect(colsAfter[1]).toBe(colLeft);
    expect(colRight.classList.contains('first')).toBe(true);
    expect(colLeft.classList.contains('last')).toBe(true);

    editor.destroy();
    container.remove();
  });

  it('automatically swaps columns when moving image into single-text column and dropping position is after text', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const html = `
      <table class="row" width="100%">
        <tr>
          <td class="column col-left first" width="50%">
            <table class="paragraph_block" width="100%">
              <tr><td><p class="para-single">Only single text block</p></td></tr>
            </table>
          </td>
          <td class="column col-right last" width="50%">
            <table class="image_block" width="100%">
              <tr><td><img class="img-single" src="https://example.com/single.png" width="200" /></td></tr>
            </table>
          </td>
        </tr>
      </table>
    `;

    const editor = new ArchEmailEditor(container);
    editor.importHTML(html);

    const canvas = (editor as any).canvas;
    const ifrDoc = canvas.iframe.contentDocument as Document;
    const colLeft = ifrDoc.querySelector('.col-left') as HTMLElement;
    const colRight = ifrDoc.querySelector('.col-right') as HTMLElement;
    const img = ifrDoc.querySelector('.img-single') as HTMLElement;
    const paraBlock = ifrDoc.querySelector('.paragraph_block') as HTMLElement;

    // 1. Click image and start dragging it towards left column
    img.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    img.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 450, clientY: 80, button: 0 }));
    canvas.handlePointerDragMove(350, 80);

    // 2. Dragging over paragraph where position is 'after' (e.g. y = 100 on paragraph)
    // Must automatically swap columns instead of showing a bottom line on text!
    canvas.updateDropTargetForElement(paraBlock, 100, 100);
    expect(canvas.hoveredDropTarget).toBe(colLeft);
    expect(paraBlock.classList.contains('arch-drop-line-bottom')).toBe(false);

    // 3. Completing drag swaps the columns
    canvas.finishPointerDrag();
    const colsAfter = Array.from(ifrDoc.querySelectorAll('tr > td.column'));
    expect(colsAfter[0]).toBe(colRight);
    expect(colsAfter[1]).toBe(colLeft);
    expect(colRight.classList.contains('first')).toBe(true);
    expect(colLeft.classList.contains('last')).toBe(true);

    editor.destroy();
    container.remove();
  });
  it('selects enclosing column on first click and image on second click', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const editor = new ArchEmailEditor(container);
    editor.importHTML(`<table class="row"><tbody><tr>
      <td class="column col-left"><table class="paragraph_block"><tbody><tr><td><p>Text</p></td></tr></tbody></table></td>
      <td class="column col-right"><table class="image_block"><tbody><tr><td><img src="https://example.com/pic.png" width="200" /></td></tr></tbody></table></td>
    </tr></tbody></table>`);

    const doc = (container.querySelector('iframe.arch-canvas-iframe') as HTMLIFrameElement).contentDocument!;
    const canvas = (editor as any).canvas;
    const rightCol = doc.querySelector('.col-right') as HTMLElement;
    const img = doc.querySelector('img') as HTMLImageElement;

    // 1. First click on image selects the image column
    img.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(canvas.activeMoveableUnit).toBe(rightCol);
    expect(doc.querySelector('.arch-selected-element')).toBe(rightCol);

    // 2. Second click on image selects the image itself
    img.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(canvas.activeMoveableUnit).toBe(img);
    expect(doc.querySelector('.arch-selected-element')).toBe(img);

    // 3. Third click on image stays on the image
    img.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(canvas.activeMoveableUnit).toBe(img);
    expect(doc.querySelector('.arch-selected-element')).toBe(img);

    // 4. Double click on image directly selects the image
    canvas.clearSelection();
    img.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
    expect(canvas.activeMoveableUnit).toBe(img);
    expect(doc.querySelector('.arch-selected-element')).toBe(img);

    editor.destroy();
    container.remove();
  });
});
