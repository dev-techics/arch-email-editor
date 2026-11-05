/**
 * Arch Email Editor - Right Panel Component (Really Good Emails / Beefree Studio Architecture)
 *
 * Implements the RGE 3-tab Right Panel with 100% visual and functional fidelity:
 * 1. Content: Draggable content blocks (when nothing selected) or Contextual Element Properties
 *    (when an element is selected), with a Close (✕) button to deselect and return to blocks.
 * 2. Rows: Category selector, empty multi-column row layouts, and prebuilt modular sections.
 * 3. Settings: Global email document settings (Content width, alignment, colors, fonts, preheader).
 */

import { BlockType, RowLayoutType, ViewportMode, EmailDocument, SelectedElementInfo, PrebuiltSection, AiOptions } from '../types';
import type { EditorToolCallbacks } from '../ai/editorTools';
import { Inspector, InspectorEvents } from './Inspector';
import { PlaceholdersSidepanel } from './inspector/PlaceholdersSidepanel';
import { ImportSidepanel } from './inspector/ImportSidepanel';
import { getDefaultSections } from '../engine/sections';
import { AiAssistant } from './AiAssistant';

export type RightPanelTab = 'content' | 'rows' | 'settings' | 'blocks' | 'sections';

export interface RightPanelEvents extends InspectorEvents {
  onAddSection?: (section: PrebuiltSection) => void;
  onAddBlock: (type: BlockType) => void;
  onAddRowLayout: (layout: RowLayoutType) => void;
  aiOptions: AiOptions;
  createAiEditorToolCallbacks: () => EditorToolCallbacks;
  onInsertSection?: (section: PrebuiltSection) => void;
  onPreloadSection?: (section: PrebuiltSection) => void;
  onResolveSectionHtml?: (section: PrebuiltSection) => Promise<string>;
  onDeselect?: () => void;
  placeholders?: any;
  onImportTemplate?: (content: string) => void;
}

function renderSectionThumbnail(section: PrebuiltSection): string {
  const thumbnail = section.thumbnail;
  const name = section.name;
  if (!thumbnail) {
    return `<div class="arch-section-preview-placeholder">${escapeHtml(name || 'Section')}</div>`;
  }
  const trimmed = thumbnail.trim();
  if (trimmed.startsWith('<')) {
    return trimmed;
  }
  let resolvedUrl = trimmed;
  // If thumbnail is a relative path (e.g. "thumbnail.png" or "thumbnail.svg") and section has a basePath / folder
  if (!/^(https?:\/\/|\/|data:)/i.test(trimmed) && section.basePath) {
    const folder = section.folder || section.id;
    resolvedUrl = `${section.basePath.replace(/\/$/, '')}/${folder}/${trimmed.replace(/^\.\//, '')}`;
  }
  return `<img src="${escapeHtml(resolvedUrl)}" alt="${escapeHtml(name || 'Section')}" style="max-width: 100%; max-height: 100%; object-fit: contain; display: block;" onerror="this.onerror=null;this.parentElement.innerHTML='<div class=\\'arch-section-preview-placeholder\\'>${escapeHtml(name || 'Section')}</div>';" />`;
}

function escapeHtml(str: string): string {
  return str.replace(/[&<>"']/g, (m) => {
    switch (m) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      case "'": return '&#39;';
      default: return m;
    }
  });
}

export class RightPanel {
  private element: HTMLElement;
  private events: RightPanelEvents;
  private activeTab: RightPanelTab = 'blocks';

  private tabButtons: Map<string, HTMLButtonElement> = new Map();
  private tabPanels: Map<string, HTMLElement> = new Map();

  // Element inspector displays in the Content tab when an element is selected
  private elementInspector: Inspector;
  // Template strings sidepanel (slides over the Content tab)
  private placeholdersPanel: PlaceholdersSidepanel | null = null;
  private importPanel: ImportSidepanel | null = null;
  // AI sidepanel (slides over the Content tab)
  private aiPanel: HTMLElement | null = null;
  private aiAssistant: AiAssistant | null = null;
  // Document inspector displays in the Settings tab for global design settings
  private documentInspector: Inspector;

  // Prebuilt & custom modular sections catalog
  private sections: PrebuiltSection[] = [];
  private selectedCategory: string = 'all';
  private searchQuery: string = '';
  private sectionsResizeObserver: ResizeObserver | null = null;

  private handlePreviewResizeMessage = (e: MessageEvent): void => {
    if (e.data && e.data.type === 'arch-section-preview-resize' && e.data.sectionId) {
      const sectionId = e.data.sectionId;
      const naturalH = Number(e.data.naturalHeight) || 0;
      if (naturalH <= 0) return;

      const previewEl = this.element.querySelector<HTMLElement>(`[data-preview-id="${sectionId}"]`);
      if (previewEl) {
        const availW = previewEl.clientWidth > 0 ? previewEl.clientWidth : 320;
        const scale = availW / 680;
        const scaledH = Math.ceil(naturalH * scale);
        previewEl.style.height = `${scaledH}px`;
        const iframe = previewEl.querySelector<HTMLIFrameElement>('.arch-section-preview-frame');
        if (iframe) {
          iframe.style.width = '680px';
          iframe.style.height = `${naturalH + 8}px`;
          iframe.style.transform = `scale(${scale})`;
          iframe.style.transformOrigin = '0 0';
        }
      }
    }
  };

  constructor(events: RightPanelEvents, initialSections: PrebuiltSection[] = []) {
    this.events = events;
    this.sections = initialSections && initialSections.length > 0
      ? [...initialSections]
      : getDefaultSections();

    if (typeof window !== 'undefined') {
      window.addEventListener('message', this.handlePreviewResizeMessage);
    }

    this.element = document.createElement('div');
    this.element.className = 'arch-editor__right-panel';

    this.elementInspector = new Inspector({
      onChange: events.onChange,
      onUploadImage: events.onUploadImage,
      assets: events.assets,
      onBrowseMedia: events.onBrowseMedia,
      onCropImage: events.onCropImage,
      onRemoveImage: events.onRemoveImage,
      onRemoveBlock: events.onRemoveBlock,
      onMoveElement: events.onMoveElement,
      onDuplicateElement: events.onDuplicateElement,
      onRemoveElement: events.onRemoveElement,
      onSelectParent: events.onSelectParent,
      onSelectElementNode: events.onSelectElementNode,
      onDeselect: () => {
        if (events.onDeselect) {
          events.onDeselect();
        }
      }
    });

    this.documentInspector = new Inspector({
      onChange: events.onChange,
      onRemoveBlock: events.onRemoveBlock,
      onMoveElement: events.onMoveElement,
      onDuplicateElement: events.onDuplicateElement,
      onRemoveElement: events.onRemoveElement,
      onSelectParent: events.onSelectParent,
      onSelectElementNode: events.onSelectElementNode,
      onDeselect: () => {
        if (events.onDeselect) {
          events.onDeselect();
        }
      }
    });

    this.render();

    this.importPanel = new ImportSidepanel({
      container: this.element,
      onImport: (templateContent) => {
        this.events.onImportTemplate?.(templateContent);
      }
    });

    const contentPanel = this.element.querySelector<HTMLElement>('#arch-panel-blocks');
    if (contentPanel) {
      contentPanel.style.position = 'relative';
      this.placeholdersPanel = new PlaceholdersSidepanel({
        container: contentPanel,
        onSelect: (code) => {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(code).catch(() => {});
          }
        },
        placeholders: events.placeholders
      });
    }
  }

  private readOnly: boolean = false;

  public setReadOnly(readOnly: boolean): void {
    this.readOnly = readOnly;
    this.aiAssistant?.setReadOnly(readOnly);
    if (readOnly) {
      this.element.classList.add('arch-right-panel--readonly');
      this.element.querySelectorAll<HTMLElement>('.arch-block-card').forEach((card) => {
        card.setAttribute('draggable', 'false');
      });
    } else {
      this.element.classList.remove('arch-right-panel--readonly');
      this.element.querySelectorAll<HTMLElement>('.arch-block-card').forEach((card) => {
        card.setAttribute('draggable', 'true');
      });
    }
  }

  public isReadOnly(): boolean {
    return this.readOnly;
  }

  public getElement(): HTMLElement {
    return this.element;
  }

  /** Toggles the right sidebar and returns whether it is now collapsed. */
  public toggleCollapsed(): boolean {
    return this.element.classList.toggle('is-collapsed');
  }

  
  public setAssets(assets: any[]): void {
    this.elementInspector.setAssets(assets);
  }

  public setPlaceholders(placeholders: any): void {
    this.placeholdersPanel?.setPlaceholders(placeholders);
  }

  public getPlaceholders(): any[] {
    return this.placeholdersPanel?.getPlaceholders?.() ?? [];
  }

  /** Opens (or toggles) the import sidepanel in the right sidebar. */
  public openImportPanel(): void {
    this.element.classList.remove('is-collapsed');
    this.closeAiPanel();
    this.placeholdersPanel?.close();
    if (this.importPanel?.isOpen()) {
      this.importPanel.close();
    } else {
      this.importPanel?.open();
    }
  }

  public closeImportPanel(): void {
    this.importPanel?.close();
  }

  /** Opens (or toggles) the template-strings sidepanel in the right sidebar. */
  public openPlaceholdersPanel(): void {
    this.element.classList.remove('is-collapsed');
    this.closeAiPanel();
    if (this.activeTab !== 'blocks') {
      this.setActiveTab('blocks');
    }
    if (this.placeholdersPanel?.isOpen()) {
      this.placeholdersPanel.close();
    } else {
      this.placeholdersPanel?.open();
    }
  }

  /** Opens (or toggles) the AI sidepanel in the right sidebar. */
  public openAiPanel(): void {
    this.element.classList.remove('is-collapsed');
    if (this.activeTab !== 'blocks') {
      this.setActiveTab('blocks');
    }
    if (this.aiPanel) {
      this.closeAiPanel();
      return;
    }

    this.placeholdersPanel?.close();
    const contentPanel = this.element.querySelector<HTMLElement>('#arch-panel-blocks');
    if (!contentPanel) return;

    const panel = document.createElement('div');
    panel.className = 'arch-assets-sidepanel arch-ai-sidepanel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'AI Assistant');
    panel.innerHTML = `
      <div class="arch-prop-header arch-assets-header">
        <div class="arch-prop-title">AI Assistant</div>
        <div class="arch-prop-actions arch-assets-header-actions">
          <button type="button" class="arch-icon-btn" id="btn-ai-close" title="Close" aria-label="Close AI Assistant">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
      </div>
      <div class="arch-assets-body"></div>
    `;

    contentPanel.appendChild(panel);
    this.aiPanel = panel;
    this.aiAssistant = new AiAssistant(
      panel.querySelector<HTMLElement>('.arch-assets-body')!,
      this.events.aiOptions,
      () => {
        const cb = this.events.createAiEditorToolCallbacks();
        return {
          ...cb,
          addSection: async (section) => {
            this.addSection(section);
            await cb.addSection?.(section);
          },
          insertSection: async (section) => {
            this.addSection(section);
            await cb.insertSection?.(section);
          },
        };
      },
      this.readOnly,
      (section) => this.events.onInsertSection?.(section),
    );
    panel.querySelector('#btn-ai-close')?.addEventListener('click', () => this.closeAiPanel());
    panel.classList.add('is-open');
  }

  /** Closes the AI sidepanel. */
  public closeAiPanel(): void {
    this.aiAssistant?.dispose();
    this.aiAssistant = null;
    this.aiPanel?.remove();
    this.aiPanel = null;
  }

  public getAssets(): any[] {
    return this.elementInspector.getAssets();
  }

  public getInspector(): Inspector {
    return this.elementInspector;
  }

  public getActiveTab(): RightPanelTab {
    return this.activeTab;
  }

  public setActiveTab(tab: RightPanelTab): void {
    // Normalize aliases: 'content' -> 'blocks', 'rows' -> 'sections'
    const normalizedTab = tab === 'content' ? 'blocks' : tab === 'rows' ? 'sections' : tab;
    if (this.activeTab === normalizedTab) return;

    if (this.activeTab === "blocks" && normalizedTab !== "blocks") {
      this.placeholdersPanel?.close();
      this.closeAiPanel();
      this.importPanel?.close();
      this.events.onDeselect?.();
    }

    this.activeTab = normalizedTab;

    this.tabButtons.forEach((btn, t) => {
      btn.classList.toggle('is-active', t === normalizedTab);
    });

    this.tabPanels.forEach((panel, t) => {
      panel.classList.toggle('is-hidden', t !== normalizedTab);
    });
  }

  public setViewportMode(mode: ViewportMode): void {
    this.elementInspector.setViewportMode(mode);
    this.documentInspector.setViewportMode(mode);
  }

  public update(
    doc: EmailDocument,
    selectedBlockId: string | null,
    selectedElement?: SelectedElementInfo | null
  ): void {
    // 1. Keep Document Settings synchronized in the Settings tab
    this.documentInspector.update(doc, null, null);
    this.aiAssistant?.updateContext();

    const blocksView = this.element.querySelector<HTMLElement>('#arch-content-blocks-view');
    const inspectorView = this.element.querySelector<HTMLElement>('#arch-content-inspector-view');

    // 2. Contextual Content Tab behavior matching RGE Studio:
    if (selectedElement || selectedBlockId) {
      // Element selected: show Element Properties inside the CONTENT tab!
      this.elementInspector.update(doc, selectedBlockId, selectedElement);
      if (blocksView) blocksView.style.display = 'none';
      if (inspectorView) inspectorView.style.display = 'block';

      // Switch to Content tab only when not actively on Settings or Sections tab
      if (this.activeTab !== 'settings' && this.activeTab !== 'sections') {
        this.setActiveTab('blocks');
      }
    } else {
      // Nothing selected: show Content Block Tiles inside the CONTENT tab!
      if (blocksView) blocksView.style.display = 'block';
      if (inspectorView) inspectorView.style.display = 'none';
    }
  }

  private render(): void {
    this.element.innerHTML = `
      <div class="arch-right-tabs">
        <button type="button" class="arch-right-tab is-active" data-tab="blocks" data-tab-name="content" title="Content Blocks">
          <svg class="arch-tab-icon" width="15" height="15" viewBox="0 0 16 16" fill="currentColor">
            <rect x="1" y="1" width="6" height="6" rx="1"/>
            <rect x="9" y="1" width="6" height="6" rx="1"/>
            <rect x="1" y="9" width="6" height="6" rx="1"/>
            <rect x="9" y="9" width="6" height="6" rx="1"/>
          </svg>
          Content
        </button>
        <button type="button" class="arch-right-tab" data-tab="sections" data-tab-name="sections" title="Prebuilt Modular Sections">
          <svg class="arch-tab-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect width="18" height="18" x="3" y="3" rx="2"/>
            <path d="M3 9h18"/>
            <path d="M9 21V9"/>
          </svg>
          Sections
        </button>
        <button type="button" class="arch-right-tab" data-tab="settings" title="Global Email Settings">
          <svg class="arch-tab-icon" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="2" y="2" width="12" height="12" rx="2"/>
            <line x1="5" y1="6" x2="11" y2="6"/>
            <line x1="5" y1="10" x2="9" y2="10"/>
          </svg>
          Settings
        </button>
      </div>

      <div class="arch-right-tab-content">
        <!-- Tab 1: Content (Blocks Grid when unselected, Element Properties when selected) -->
        <div class="arch-tab-panel arch-tab-panel--blocks arch-tab-panel--content arch-editor__palette" id="arch-panel-blocks">
          <div id="arch-content-inspector-view" style="display: none; width: 100%;"></div>

          <div id="arch-content-blocks-view" style="width: 100%;">
            <div class="arch-editor__section-label">Content</div>
            <div class="arch-assets-grid">
              <button class="arch-palette-item" type="button" draggable="true" data-block-type="heading" title="Title Heading">
                <svg class="arch-block-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/></svg>
                <span>Title</span>
              </button>
              <button class="arch-palette-item" type="button" draggable="true" data-block-type="text" title="Paragraph Copy">
                <svg class="arch-block-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="14" y2="18"/></svg>
                <span>Paragraph</span>
              </button>
              <button class="arch-palette-item" type="button" draggable="true" data-block-type="list" title="Bullet List">
                <svg class="arch-block-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="9" y1="6" x2="20" y2="6"/><line x1="9" y1="12" x2="20" y2="12"/><line x1="9" y1="18" x2="20" y2="18"/><circle cx="4" cy="6" r="1.5" fill="currentColor"/><circle cx="4" cy="12" r="1.5" fill="currentColor"/><circle cx="4" cy="18" r="1.5" fill="currentColor"/></svg>
                <span>List</span>
              </button>
              <button class="arch-palette-item" type="button" draggable="true" data-block-type="image" title="Image Banner">
                <svg class="arch-block-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5" fill="currentColor"/><polyline points="21 15 16 10 5 21"/></svg>
                <span>Image</span>
              </button>
              <button class="arch-palette-item" type="button" draggable="true" data-block-type="button" title="Call to Action Button">
                <svg class="arch-block-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="20" height="12" rx="3"/><path d="M12 11l3 3-1.5 1-1.5-4z" fill="currentColor"/></svg>
                <span>Button</span>
              </button>
              <button class="arch-palette-item" type="button" draggable="true" data-block-type="table" title="Data Table">
                <svg class="arch-block-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="12" y1="3" x2="12" y2="21"/></svg>
                <span>Table</span>
              </button>
              <button class="arch-palette-item" type="button" draggable="true" data-block-type="divider" title="Divider Line">
                <svg class="arch-block-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="12" x2="21" y2="12"/><rect x="8" y="5" width="8" height="3" rx="1"/><rect x="8" y="16" width="8" height="3" rx="1"/></svg>
                <span>Divider</span>
              </button>
              <button class="arch-palette-item" type="button" draggable="true" data-block-type="spacer" title="Vertical Spacer">
                <svg class="arch-block-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 8 12 5 15 8"/><polyline points="9 16 12 19 15 16"/><line x1="12" y1="5" x2="12" y2="19"/><line x1="4" y1="3" x2="20" y2="3"/><line x1="4" y1="21" x2="20" y2="21"/></svg>
                <span>Spacer</span>
              </button>
              <button class="arch-palette-item" type="button" draggable="true" data-block-type="social" title="Social Links">
                <svg class="arch-block-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
                <span>Social</span>
              </button>
              <button class="arch-palette-item" type="button" draggable="true" data-block-type="html" title="Custom HTML">
                <svg class="arch-block-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="m10 13-2 2 2 2"/><path d="m14 17 2-2-2-2"/></svg>
                <span>HTML</span>
              </button>
              <button class="arch-palette-item" type="button" draggable="true" data-block-type="video" title="Video Thumbnail">
                <svg class="arch-block-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="2.5"/><polygon points="10 9 16 12 10 15 10 9" fill="currentColor"/></svg>
                <span>Video</span>
              </button>
              <button class="arch-palette-item" type="button" draggable="true" data-block-type="icons" title="Icons Group">
                <svg class="arch-block-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                <span>Icons</span>
              </button>
              <button class="arch-palette-item" type="button" draggable="true" data-block-type="menu" title="Navigation Menu">
                <svg class="arch-block-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg>
                <span>Menu</span>
              </button>
              <button class="arch-palette-item" type="button" draggable="true" data-block-type="gif" data-block-variant="sticker" title="Sticker Graphic">
                <svg class="arch-block-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M15 18a6 6 0 0 1-6-6"/><path d="M12 21a9 9 0 0 0 9-9h-6a3 3 0 0 0-3 3v6z" fill="#71717a"/></svg>
                <span>Sticker</span>
              </button>
              <button class="arch-palette-item" type="button" draggable="true" data-block-type="gif" title="Animated GIF">
                <svg class="arch-block-svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 12a2 2 0 0 1 2-2h1v4H9a2 2 0 0 1-2-2z"/><line x1="13" y1="10" x2="13" y2="14"/><path d="M16 10h3"/><path d="M16 12h2"/><path d="M16 14h1"/></svg>
                <span>GIF</span>
              </button>
            </div>

            <!-- Empty Row Layouts in Blocks/Content per user preference -->
            <div class="arch-editor__section-label" style="margin-top: 18px;">Empty Rows</div>
            <div class="arch-rows-list">
              <button class="arch-row-card" type="button" draggable="true" data-row-layout="1-col" title="1 Column (100%)">
                <div class="arch-row-silhouette">
                  <div class="arch-col-bar" style="width: 100%;"></div>
                </div>
              </button>
              <button class="arch-row-card" type="button" draggable="true" data-row-layout="2-col-33-67" title="2 Columns (33% / 67%)">
                <div class="arch-row-silhouette">
                  <div class="arch-col-bar" style="width: 30%;"></div>
                  <div class="arch-col-bar" style="width: 70%;"></div>
                </div>
              </button>
              <button class="arch-row-card" type="button" draggable="true" data-row-layout="2-col-50-50" title="2 Columns (50% / 50%)">
                <div class="arch-row-silhouette">
                  <div class="arch-col-bar" style="width: 50%;"></div>
                  <div class="arch-col-bar" style="width: 50%;"></div>
                </div>
              </button>
              <button class="arch-row-card" type="button" draggable="true" data-row-layout="2-col-67-33" title="2 Columns (67% / 33%)">
                <div class="arch-row-silhouette">
                  <div class="arch-col-bar" style="width: 70%;"></div>
                  <div class="arch-col-bar" style="width: 30%;"></div>
                </div>
              </button>
              <button class="arch-row-card" type="button" draggable="true" data-row-layout="3-col" title="3 Columns (33% / 33% / 33%)">
                <div class="arch-row-silhouette">
                  <div class="arch-col-bar" style="width: 33.33%;"></div>
                  <div class="arch-col-bar" style="width: 33.33%;"></div>
                  <div class="arch-col-bar" style="width: 33.33%;"></div>
                </div>
              </button>
              <button class="arch-row-card" type="button" draggable="true" data-row-layout="4-col" title="4 Columns (25% each)">
                <div class="arch-row-silhouette">
                  <div class="arch-col-bar" style="width: 25%;"></div>
                  <div class="arch-col-bar" style="width: 25%;"></div>
                  <div class="arch-col-bar" style="width: 25%;"></div>
                  <div class="arch-col-bar" style="width: 25%;"></div>
                </div>
              </button>
            </div>
          </div>
        </div>

        <!-- Tab 2: Modular Sections & Row Layouts -->
        <div class="arch-tab-panel arch-tab-panel--sections is-hidden" id="arch-panel-sections">
          <div class="arch-sections-header-controls">
            <div class="arch-form-group" style="margin-bottom: 0; width: 100%;">
              <select class="arch-select" id="sel-section-category">
                <option value="all">All Categories</option>
              </select>
            </div>
          </div>

          <div class="arch-sections-catalog" id="arch-sections-catalog"></div>
        </div>

        <!-- Tab 3: Settings (Global Document Design Settings) -->
        <div class="arch-tab-panel arch-tab-panel--settings arch-editor__inspector is-hidden" id="arch-panel-settings">
        </div>
      </div>
    `;

    // Cache tab buttons and panels
    const tabs = ['blocks', 'sections', 'settings'];
    tabs.forEach((tab) => {
      const btn = this.element.querySelector<HTMLButtonElement>(`[data-tab="${tab}"]`);
      if (btn) this.tabButtons.set(tab, btn);

      const panel = this.element.querySelector<HTMLElement>(`#arch-panel-${tab}`);
      if (panel) this.tabPanels.set(tab, panel);
    });

    // Mount Element Inspector into Content Tab's inspector view
    const contentInspectorView = this.element.querySelector<HTMLElement>('#arch-content-inspector-view');
    if (contentInspectorView) {
      contentInspectorView.appendChild(this.elementInspector.getElement());
    }

    // Mount Document Inspector into Settings Tab
    const settingsPanel = this.tabPanels.get('settings');
    if (settingsPanel) {
      settingsPanel.appendChild(this.documentInspector.getElement());
    }

    // Bind tab switching
    this.tabButtons.forEach((btn, tab) => {
      btn.addEventListener('click', () => {
        this.setActiveTab(tab as RightPanelTab);
      });
    });

    // Bind Content Block click & dragstart
    this.element.querySelectorAll<HTMLButtonElement>('[data-block-type]').forEach((btn) => {
      const type = btn.getAttribute('data-block-type') as BlockType;

      btn.addEventListener('click', () => {
        this.events.onAddBlock(type);
      });

      btn.addEventListener('dragstart', (e) => {
        if (e.dataTransfer) {
          e.dataTransfer.setData('text/plain', type);
          e.dataTransfer.effectAllowed = 'copy';
        }
      });
    });

    // Bind Empty Row Layouts in Content Tab
    const contentBlocksView = this.element.querySelector<HTMLElement>('#arch-content-blocks-view');
    contentBlocksView?.querySelectorAll<HTMLButtonElement>('[data-row-layout]').forEach((btn) => {
      const layout = btn.getAttribute('data-row-layout') as RowLayoutType;

      btn.addEventListener('click', () => {
        this.events.onAddRowLayout(layout);
      });

      btn.addEventListener('dragstart', (e) => {
        if (e.dataTransfer) {
          e.dataTransfer.setData('text/plain', `row:${layout}`);
          e.dataTransfer.effectAllowed = 'copy';
        }
      });
    });

    // Bind Sections filter controls
    const categorySelect = this.element.querySelector<HTMLSelectElement>('#sel-section-category');
    categorySelect?.addEventListener('change', () => {
      this.selectedCategory = categorySelect.value;
      this.renderSectionsCatalog();
    });

    // Render the initial sections catalog
    this.renderSectionsCatalog();
  }

  /**
   * Renders the modular prebuilt sections catalog into Tab 2 based on category & search filter.
   */
  private renderSectionsCatalog(): void {
    const catalogEl = this.element.querySelector<HTMLElement>('#arch-sections-catalog');
    if (!catalogEl) return;

    // Update Category Dropdown options if category list changed
    const categorySelect = this.element.querySelector<HTMLSelectElement>('#sel-section-category');
    if (categorySelect) {
      const categoryCounts = new Map<string, number>();
      this.sections.forEach((s) => {
        const cat = s.category || 'General';
        categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
      });
      const sortedCategories = Array.from(categoryCounts.keys()).sort();

      const options = [
        `<option value="all"${this.selectedCategory === 'all' ? ' selected' : ''}>All Categories (${this.sections.length})</option>`,
        ...sortedCategories.map(
          (cat) =>
            `<option value="${escapeHtml(cat)}"${this.selectedCategory === cat ? ' selected' : ''}>${escapeHtml(cat)} (${categoryCounts.get(cat)})</option>`
        )
      ];
      categorySelect.innerHTML = options.join('');
    }

    const query = this.searchQuery.trim().toLowerCase();
    const isCategoryAll = this.selectedCategory === 'all';

    const filtered = this.sections.filter((s) => {
      const matchesCategory = isCategoryAll || (s.category || 'General') === this.selectedCategory;
      const matchesQuery =
        !query ||
        s.name.toLowerCase().includes(query) ||
        (s.description && s.description.toLowerCase().includes(query)) ||
        (s.category && s.category.toLowerCase().includes(query));
      return matchesCategory && matchesQuery;
    });

    if (filtered.length === 0) {
      const hasFilter = this.selectedCategory !== 'all' || this.searchQuery.trim().length > 0;
      catalogEl.innerHTML = `
        <div class="arch-sections-empty-state">
          <div style="font-weight: 600; font-size: 13px; color: var(--arch-text-primary); margin-bottom: 4px;">${this.sections.length === 0 ? 'No sections available' : 'No sections found'}</div>
          <div style="font-size: 12px; color: var(--arch-text-secondary); line-height: 1.5; margin-bottom: 10px;">${this.sections.length === 0 ? 'No sections have been added yet.' : 'Try searching with different terms or selecting another category.'}</div>
          ${hasFilter ? `<button type="button" class="arch-btn arch-btn--secondary" id="btn-clear-section-filters" style="font-size: 11px; padding: 4px 10px; cursor: pointer;">Clear filters</button>` : ''}
        </div>
      `;
      catalogEl.querySelector('#btn-clear-section-filters')?.addEventListener('click', () => {
        this.selectedCategory = 'all';
        this.searchQuery = '';
        const categorySelect = this.element.querySelector<HTMLSelectElement>('#sel-section-category');
        if (categorySelect) categorySelect.value = 'all';
        this.renderSectionsCatalog();
      });
    } else {
      catalogEl.innerHTML = `
        <div class="arch-sections-grid">
          ${filtered
            .map(
              (s) => `
            <div class="arch-section-card" data-section-id="${escapeHtml(s.id)}" draggable="true" title="${escapeHtml(s.description || s.name)}">
              <div class="arch-section-preview" data-preview-id="${escapeHtml(s.id)}"></div>
              <button type="button" class="arch-section-add-btn" title="Insert ${escapeHtml(s.name)}" data-insert-id="${escapeHtml(s.id)}">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
              </button>
              <span class="arch-section-badge" style="display: none;">${escapeHtml(s.category || 'General')}</span>
            </div>
          `
            )
            .join('')}
        </div>
      `;

      // Mount live previews directly into each section card
      filtered.forEach((s) => {
        const previewEl = catalogEl.querySelector<HTMLElement>(`[data-preview-id="${s.id}"]`);
        if (previewEl) {
          this.populateSectionPreview(previewEl, s);
        }
      });
    }

    // Bind Section click & dragstart
    catalogEl.querySelectorAll<HTMLElement>('.arch-section-card').forEach((card) => {
      const sectionId = card.getAttribute('data-section-id');
      const section = this.sections.find((s) => s.id === sectionId);
      if (!section) return;

      const addBtn = card.querySelector<HTMLElement>('.arch-section-add-btn');
      addBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.events.onInsertSection?.(section);
      });

      card.addEventListener('click', () => {
        this.events.onInsertSection?.(section);
      });

      card.addEventListener('dragstart', (e) => {
        this.events.onPreloadSection?.(section);
        if (e.dataTransfer) {
          e.dataTransfer.setData('text/plain', `section:${section.id}`);
          if (section.html) {
            e.dataTransfer.setData('text/html', section.html);
          }
          e.dataTransfer.effectAllowed = 'copy';
        }
      });
    });

    // Ensure ResizeObserver updates preview scales when sidebar width changes
    if (typeof ResizeObserver !== 'undefined' && this.element) {
      if (!this.sectionsResizeObserver) {
        this.sectionsResizeObserver = new ResizeObserver(() => {
          this.updateAllSectionPreviews();
        });
        this.sectionsResizeObserver.observe(this.element);
      }
    }
  }

  /**
   * Populates a card with a direct live HTML preview of the section.
   */
  private populateSectionPreview(previewEl: HTMLElement, section: PrebuiltSection): void {
    // 1. If section has full external image URL thumbnail, render image
    if (section.thumbnail && /^(https?:\/\/|data:)/i.test(section.thumbnail)) {
      previewEl.innerHTML = `<img src="${escapeHtml(section.thumbnail)}" alt="${escapeHtml(section.name)}" style="width: 100%; height: auto; object-fit: contain; display: block;" />`;
      return;
    }

    // 2. If section.html is already loaded, render live scaled preview directly
    if (section.html && section.html.trim().length > 0) {
      this.mountLiveSectionPreview(previewEl, section);
      return;
    }

    // 3. If section has SVG thumbnail, render SVG directly
    if (section.thumbnail && section.thumbnail.trim().startsWith('<')) {
      previewEl.innerHTML = section.thumbnail.trim();
      return;
    }

    // 4. Otherwise, fetch section HTML and mount live preview when ready
    previewEl.innerHTML = `<div class="arch-section-preview-placeholder">Loading preview...</div>`;
    if (this.events.onResolveSectionHtml) {
      this.events.onResolveSectionHtml(section).then((html) => {
        if (html && previewEl.isConnected) {
          section.html = html;
          this.mountLiveSectionPreview(previewEl, section);
        }
      }).catch(() => {
        if (section.thumbnail) {
          previewEl.innerHTML = renderSectionThumbnail(section);
        } else {
          previewEl.innerHTML = `<div class="arch-section-preview-placeholder">${escapeHtml(section.name)}</div>`;
        }
      });
    } else if (section.thumbnail) {
      previewEl.innerHTML = renderSectionThumbnail(section);
    }
  }

  /**
   * Dynamically adjusts desktop-scaled thumbnail preview inside a section card.
   * Maintains a desktop reference viewport (680px) so responsive media queries
   * (e.g. max-width 670px/600px/480px) never collapse into mobile column stacks.
   */
  public adjustSectionPreviewScale(previewEl: HTMLElement, iframe: HTMLIFrameElement): void {
    const availW = previewEl.clientWidth > 0 ? previewEl.clientWidth : 320;
    const baseW = 680;
    const scale = availW / baseW;
    iframe.style.width = `${baseW}px`;
    iframe.style.transform = `scale(${scale})`;
    iframe.style.transformOrigin = '0 0';

    try {
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (doc) {
        const scaler = doc.getElementById('preview-scaler') || doc.body;
        if (!scaler) return;

        let naturalH = Math.max(
          scaler.offsetHeight || 0,
          scaler.scrollHeight || 0,
          scaler.getBoundingClientRect().height,
          doc.body ? doc.body.scrollHeight : 0,
          doc.documentElement ? doc.documentElement.scrollHeight : 0
        );

        const children = scaler.children;
        if (children && children.length > 0) {
          for (let i = 0; i < children.length; i++) {
            const rect = children[i].getBoundingClientRect();
            if (rect && rect.bottom > naturalH) {
              naturalH = rect.bottom;
            }
          }
        }

        if (naturalH > 10) {
          iframe.style.height = `${Math.ceil(naturalH) + 8}px`;
          const scaledH = Math.ceil(naturalH * scale);
          previewEl.style.height = `${scaledH}px`;
        }
      }
    } catch (e) {
      // Ignored for restricted frames
    }
  }

  /**
   * Recalculates scaling and dynamic height for all rendered section previews.
   */
  public updateAllSectionPreviews(): void {
    const previews = this.element.querySelectorAll<HTMLElement>('.arch-section-preview');
    previews.forEach((previewEl) => {
      const iframe = previewEl.querySelector<HTMLIFrameElement>('.arch-section-preview-frame');
      if (iframe) {
        this.adjustSectionPreviewScale(previewEl, iframe);
      }
    });
  }

  /**
   * Mounts an isolated, scaled live preview iframe inside the section card.
   */
  private mountLiveSectionPreview(previewEl: HTMLElement, section: PrebuiltSection): void {
    previewEl.innerHTML = '';

    const iframe = document.createElement('iframe');
    iframe.className = 'arch-section-preview-frame';
    iframe.setAttribute('tabindex', '-1');
    iframe.setAttribute('title', section.name);
    iframe.style.position = 'absolute';
    iframe.style.top = '0';
    iframe.style.left = '0';
    iframe.style.width = '680px';
    iframe.style.border = '0';
    iframe.style.pointerEvents = 'none';
    iframe.style.transformOrigin = '0 0';
    iframe.style.display = 'block';
    previewEl.appendChild(iframe);

    // Format section HTML: wrap <tr> in <table> if needed
    let contentHtml = section.html || '';
    const trimmed = contentHtml.trim();
    if (trimmed.startsWith('<tr')) {
      contentHtml = `<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="width: 100%; border-collapse: collapse;"><tbody>${contentHtml}</tbody></table>`;
    }

    const baseW = 680;
    const srcDoc = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=${baseW}, initial-scale=1.0" />
  <style>
    *, *::before, *::after {
      box-sizing: border-box;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: ${baseW}px;
      min-width: ${baseW}px;
      max-width: ${baseW}px;
      height: auto !important;
      background: #ffffff;
      overflow: hidden !important;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      -webkit-text-size-adjust: 100%;
    }
    #preview-scaler {
      display: flow-root;
      width: ${baseW}px;
      min-width: ${baseW}px;
      max-width: ${baseW}px;
      height: auto !important;
      margin: 0 auto;
      background: #ffffff;
    }
    table.row-content, table.content-table, table.email-container {
      margin-left: auto !important;
      margin-right: auto !important;
    }
    table {
      border-collapse: collapse;
    }
    img {
      max-width: 100% !important;
      height: auto !important;
    }
    /* Force desktop view: suppress responsive overrides so thumbnail layout is pristine */
    .desktop_hide, .desktop_hide table {
      display: none !important;
      mso-hide: all !important;
    }
    .mobile_hide {
      display: table !important;
    }
    a {
      text-decoration: none;
      pointer-events: none !important;
    }
  </style>
</head>
<body>
  <div id="preview-scaler">
    ${contentHtml}
  </div>
  <script>
    function updateScale() {
      var scaler = document.getElementById('preview-scaler');
      if (!scaler) return;

      var h1 = scaler.offsetHeight || 0;
      var h2 = scaler.scrollHeight || 0;
      var h3 = scaler.getBoundingClientRect ? scaler.getBoundingClientRect().height : 0;
      var h4 = document.body ? document.body.scrollHeight : 0;
      var h5 = document.documentElement ? document.documentElement.scrollHeight : 0;
      var naturalH = Math.max(h1, h2, h3, h4, h5);

      var children = scaler.children;
      if (children && children.length > 0) {
        for (var i = 0; i < children.length; i++) {
          var r = children[i].getBoundingClientRect ? children[i].getBoundingClientRect() : null;
          if (r && r.bottom > naturalH) {
            naturalH = r.bottom;
          }
        }
      }

      if (naturalH <= 5) return;

      try {
        var frame = window.frameElement;
        if (frame) {
          var wrap = frame.parentElement;
          if (wrap) {
            var availW = wrap.clientWidth;
            if (availW <= 0) {
              var rect = wrap.getBoundingClientRect ? wrap.getBoundingClientRect() : null;
              if (rect) availW = rect.width;
            }
            if (availW <= 0) availW = 320;
            var baseW = ${baseW};
            var scale = availW / baseW;
            frame.style.width = baseW + 'px';
            frame.style.transform = 'scale(' + scale + ')';
            frame.style.transformOrigin = '0 0';
            frame.style.height = (Math.ceil(naturalH) + 8) + 'px';
            var scaledH = Math.ceil(naturalH * scale);
            wrap.style.height = scaledH + 'px';
          }
        }
      } catch (e) {}

      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({
            type: 'arch-section-preview-resize',
            sectionId: '${section.id}',
            naturalHeight: Math.ceil(naturalH)
          }, '*');
        }
      } catch (e) {}
    }

    if (typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(function() {
        updateScale();
      });
      if (document.body) ro.observe(document.body);
      var sc = document.getElementById('preview-scaler');
      if (sc) ro.observe(sc);
    }

    window.addEventListener('load', function() {
      updateScale();
      setTimeout(updateScale, 50);
      setTimeout(updateScale, 200);
    });
    document.addEventListener('DOMContentLoaded', updateScale);
    updateScale();
    setTimeout(updateScale, 20);
    setTimeout(updateScale, 80);
    setTimeout(updateScale, 250);

    var imgs = document.querySelectorAll('img');
    for (var i = 0; i < imgs.length; i++) {
      if (imgs[i].complete) {
        updateScale();
      } else {
        imgs[i].addEventListener('load', updateScale);
        imgs[i].addEventListener('error', updateScale);
      }
    }
  </script>
</body>
</html>`;

    try {
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (doc) {
        doc.open();
        doc.write(srcDoc);
        doc.close();
      } else {
        iframe.srcdoc = srcDoc;
      }
    } catch (e) {
      iframe.srcdoc = srcDoc;
    }

    iframe.addEventListener('load', () => {
      this.adjustSectionPreviewScale(previewEl, iframe);
      setTimeout(() => this.adjustSectionPreviewScale(previewEl, iframe), 50);
      setTimeout(() => this.adjustSectionPreviewScale(previewEl, iframe), 200);
      setTimeout(() => this.adjustSectionPreviewScale(previewEl, iframe), 600);
    });

    // Direct parent execution for fast initial render and test harness support
    this.adjustSectionPreviewScale(previewEl, iframe);
    setTimeout(() => this.adjustSectionPreviewScale(previewEl, iframe), 40);
    setTimeout(() => this.adjustSectionPreviewScale(previewEl, iframe), 120);
    setTimeout(() => this.adjustSectionPreviewScale(previewEl, iframe), 300);
  }

  /**
   * Returns a copy of the currently loaded modular sections.
   */
  public getSections(): PrebuiltSection[] {
    return [...this.sections];
  }

  /**
   * Finds a loaded section by its unique ID.
   */
  public getSectionById(id: string): PrebuiltSection | undefined {
    return this.sections.find((s) => s.id === id);
  }

  /**
   * Replaces the modular sections library and updates the sidebar UI.
   */
  public setSections(sections: PrebuiltSection[]): void {
    this.sections = [...sections];
    this.renderSectionsCatalog();
  }

  /**
   * Dynamically adds or updates a modular section in the library.
   */
  public addSection(section: PrebuiltSection): void {
    const existingIndex = this.sections.findIndex((s) => s.id === section.id);
    if (existingIndex !== -1) {
      this.sections[existingIndex] = section;
    } else {
      this.sections.push(section);
    }
    this.renderSectionsCatalog();
  }

  /**
   * Removes a modular section from the library by ID.
   */
  public removeSection(id: string): void {
    this.sections = this.sections.filter((s) => s.id !== id);
    this.renderSectionsCatalog();
  }

  public destroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('message', this.handlePreviewResizeMessage);
    }
    if (this.sectionsResizeObserver) {
      this.sectionsResizeObserver.disconnect();
      this.sectionsResizeObserver = null;
    }
    this.closeAiPanel();
    this.placeholdersPanel?.close();
    this.importPanel?.destroy();
    this.elementInspector.destroy();
    this.documentInspector.destroy();
    this.element.remove();
  }
}
