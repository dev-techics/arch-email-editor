# 📬 Arch Email Editor — Comprehensive Developer Documentation

> **A modern, framework-agnostic, embeddable drag-and-drop HTML email editor with dual-boundary CSS sandbox isolation, interactive on-canvas drag resizing, modular sections catalog, and bulletproof Outlook VML compilation.**

---

## 📑 Table of Contents

1. [Architectural Overview & CSS Isolation](#1-architectural-overview--css-isolation)
2. [Installation & Setup](#2-installation--setup)
3. [Quick Start Guides](#3-quick-start-guides)
   - [Plain HTML / UMD / CDN](#plain-html--umd--cdn)
   - [Tailwind CSS Host Applications](#tailwind-css-host-applications)
   - [Modern Bundlers / ESM](#modern-bundlers--esm-vite-webpack-nextjs)
   - [React / Next.js Component](#react--nextjs-component)
   - [Vue 3 Component](#vue-3-component)
4. [Drag & Drop and On-Canvas Resizing](#4-drag--drop-and-on-canvas-resizing)
5. [Modular Sections & Custom Templates Library](#5-modular-sections--custom-templates-library)
6. [Dynamic HTML Injection & Content APIs](#6-dynamic-html-injection--content-apis)
7. [Custom Toolbar Buttons & Actions Control](#7-custom-toolbar-buttons--actions-control)
8. [Template Name Controls & Events](#8-template-name-controls--events)
9. [Media & Image Uploads (Backend Specification)](#9-media--image-uploads-backend-specification)
10. [Template Strings & Dynamic Placeholders](#10-template-strings--dynamic-placeholders)
11. [Sidebar Positioning & Offline Spellchecking](#11-sidebar-positioning--offline-spellchecking)
12. [Complete API Reference (Options & Methods)](#12-complete-api-reference-options--methods)
13. [Email Client Compatibility & Outlook VML](#13-email-client-compatibility--outlook-vml)
14. [ESP Sending Guides (Resend, SendGrid, Postmark)](#14-esp-sending-guides-resend-sendgrid-postmark)

---

## 1. Architectural Overview & CSS Isolation

Embedded web editors traditionally suffer from **CSS pollution**:
- Host application stylesheets, Tailwind Preflight resets (e.g. `border-width: 0;`, `button { background: transparent; }`, `img { max-width: 100%; }`), or Bootstrap resets distort email rendering.
- Editor UI styles leak out into the host page, overriding global typography or button styling.

### The Dual-Boundary Solution

Arch Email Editor eliminates this through two physical boundaries:

```
┌────────────────────────────────────────────────────────┐
│ Host Web Application (React, Vue, Laravel, Tailwind)   │
│                                                        │
│  ┌──────────────────────────────────────────────────┐  │
│  │ Arch Email Editor Outer Shell (Toolbar & Panel)  │  │
│  │   • Protected by defensive resets (all: initial) │  │
│  │                                                  │  │
│  │  ┌────────────────────────────────────────────┐  │  │
│  │  │ Isolated <iframe> Canvas                   │  │  │
│  │  │   • Independent DOM & Window               │  │  │
│  │  │   • 0% Host CSS penetration                │  │  │
│  │  │   • True inbox rendering environment       │  │  │
│  │  └────────────────────────────────────────────┘  │  │
│  └──────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────┘
```

- **Canvas `<iframe>` Boundary**: The email template lives inside a dedicated `<iframe>`. Host styles can never reach into the email.
- **Defensive UI Boundary**: The editor's outer toolbars, inspectors, and modal dialogs are wrapped in isolation barriers so host CSS cannot alter buttons or inputs.
- **Zero Framework Bloat**: Pure TypeScript core with zero UI framework dependencies. Standalone UMD is ~120 KB gzip.

---

## 2. Installation & Setup

### Package Managers

```bash
# npm
npm install arch-email-editor

# yarn
yarn add arch-email-editor

# pnpm
pnpm add arch-email-editor

# bun
bun add arch-email-editor
```

### Direct Script Tag (UMD / CDN)

```html
<!-- Stylesheet -->
<link rel="stylesheet" href="path/to/dist/arch-email-editor.css" />

<!-- UMD Script Bundle -->
<script src="path/to/dist/arch-email-editor.umd.js"></script>
```

---

## 3. Quick Start Guides

### Plain HTML / UMD / CDN

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Arch Email Editor Demo</title>
  <link rel="stylesheet" href="dist/arch-email-editor.css" />
  <style>
    body { margin: 0; padding: 20px; font-family: sans-serif; background: #0f172a; }
    #editor-container { width: 100%; height: 90vh; }
  </style>
</head>
<body>
  <div id="editor-container"></div>

  <script src="dist/arch-email-editor.umd.js"></script>
  <script>
    const editor = ArchEmailEditor.create('#editor-container', {
      templateName: 'Monthly Newsletter',
      customButtons: [
        {
          id: 'save-btn',
          label: 'Save Draft',
          icon: '💾',
          className: 'arch-btn--primary',
          onClick: (editor) => {
            const html = editor.getHTML();
            console.log('Exported Email HTML:', html);
            alert('Saved successfully!');
          }
        }
      ],
      onChange: (doc) => {
        console.log('Document updated:', doc);
      }
    });
  </script>
</body>
</html>
```

### Tailwind CSS Host Applications

The editor runs alongside Tailwind CSS with zero conflicts:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Tailwind + Arch Email Editor</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link rel="stylesheet" href="dist/arch-email-editor.css" />
</head>
<body class="bg-slate-900 text-white min-h-screen p-6">
  <div class="max-w-7xl mx-auto flex flex-col h-[90vh]">
    <header class="flex justify-between items-center mb-4">
      <h1 class="text-2xl font-bold">Email Studio</h1>
    </header>

    <!-- Mount Target: Ensure container has explicit height -->
    <div id="editor-container" class="w-full flex-1 rounded-lg overflow-hidden shadow-2xl"></div>
  </div>

  <script src="dist/arch-email-editor.umd.js"></script>
  <script>
    const editor = ArchEmailEditor.create('#editor-container', {
      templateName: 'Weekly Digest'
    });
  </script>
</body>
</html>
```

> **Important**: The mount target container element must have an explicit height (e.g. `height: 100vh;`, `height: 850px;`, or `class="h-full"`). The editor expands to fill 100% of its parent.

### Modern Bundlers / ESM (Vite, Webpack, Next.js)

```typescript
import { ArchEmailEditor } from 'arch-email-editor';
import 'arch-email-editor/style.css';

const container = document.getElementById('editor')!;

const editor = ArchEmailEditor.create(container, {
  templateName: 'Weekly Product Digest',
  editableTemplateName: true,
  onTemplateNameChange: (newName) => {
    console.log('Template renamed:', newName);
  },
  customButtons: [
    {
      id: 'save-btn',
      label: 'Save',
      icon: '💾',
      className: 'arch-btn--primary',
      onClick: async (editor) => {
        const html = editor.getHTML();
        const json = editor.getJSON();
        await fetch('/api/templates', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ html, json })
        });
      }
    }
  ]
});
```

### React / Next.js Component

```tsx
import React, { useRef } from 'react';
import { ReactEmailEditor, ReactEmailEditorRef } from 'arch-email-editor/react';
import 'arch-email-editor/style.css';

export default function EmailBuilderPage() {
  const editorRef = useRef<ReactEmailEditorRef>(null);

  const handleSave = () => {
    const emailHtml = editorRef.current?.getHTML();
    console.log('Production Email HTML:', emailHtml);
  };

  const handleLoadCustomTemplate = () => {
    editorRef.current?.setHTML(`
      <!DOCTYPE html>
      <html>
        <body>
          <table width="600" class="row">
            <tr>
              <td><h2>Hello from React!</h2></td>
            </tr>
          </table>
        </body>
      </html>
    `);
  };

  return (
    <div style={{ width: '100%', height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '10px 16px', background: '#1e293b', display: 'flex', gap: '8px' }}>
        <button onClick={handleSave}>Save</button>
        <button onClick={handleLoadCustomTemplate}>Load Custom HTML</button>
      </div>
      <div style={{ flex: 1, width: '100%' }}>
        <ReactEmailEditor
          ref={editorRef}
          templateName="React Newsletter"
          customButtons={[
            {
              id: 'publish',
              label: 'Publish',
              icon: '🚀',
              onClick: () => handleSave()
            }
          ]}
          onChange={(doc) => console.log('Doc changed:', doc)}
        />
      </div>
    </div>
  );
}
```

### Vue 3 Component

```vue
<template>
  <div class="editor-wrapper">
    <VueEmailEditor
      ref="editorRef"
      @change="onContentChange"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { VueEmailEditor } from 'arch-email-editor/vue';
import 'arch-email-editor/style.css';

const editorRef = ref<any>(null);

const onContentChange = (doc: any) => {
  console.log('Document updated:', doc);
};

onMounted(() => {
  editorRef.value?.addCustomButton({
    id: 'save-btn',
    label: 'Save',
    icon: '💾',
    onClick: (editor: any) => {
      const html = editor.getHTML();
      console.log('Saved HTML:', html);
    }
  });
});
</script>

<style scoped>
.editor-wrapper {
  width: 100%;
  height: 100vh;
}
</style>
```

---

## 4. Drag & Drop and On-Canvas Resizing

Arch Email Editor includes a custom 60fps pointer drag-and-drop engine paired with visual on-canvas resizing handles:

- **Column Seam Dragging**: Hover over the boundary between multi-column blocks to drag and adjust column width ratios. Live percentage badges (`40% / 60%`) update dynamically.
- **Button Handles**: Corner handles scale vertical padding; side handles scale horizontal width. Both standard CSS and Outlook VML `<v:roundrect>` coordinates stay in sync.
- **Text Handles**: Side handles adjust max-width constraints; corner handles scale font sizes smoothly.
- **Image Handles**: Corner handles scale image dimensions proportionally with live pixel dimension badges (`540 × 280 px`).

---

## 5. Modular Sections & Custom Templates Library

The sidebar features a dedicated **`SECTIONS`** tab where users can pick pre-built layout blocks (Headers, Heros, Multi-Column Features, Call-to-Actions, and Footers).

### Loading Sections via Directory Path (`sectionsPath`)

```javascript
const editor = ArchEmailEditor.create('#editor-container', {
  sectionsPath: '/templates/sections'
});
```

#### Directory Structure:
```text
/templates/sections/
  ├── sections.json             <-- Manifest catalog
  ├── header_one/
  │     ├── index.html          <-- Table row markup (<table class="row">...</table>)
  │     └── thumbnail.png/svg   <-- Card preview thumbnail
  └── promo_hero/
        └── index.html
```

#### `sections.json` Manifest Format:
```json
[
  {
    "id": "header-brand",
    "name": "Header Navigation",
    "category": "Header",
    "folder": "header_one",
    "thumbnail": "thumbnail.png"
  },
  {
    "id": "hero-promo",
    "name": "50% Off Flash Sale",
    "category": "Hero",
    "folder": "promo_hero"
  }
]
```

- **Single Manifest Request**: The full catalog loads in 1 HTTP call.
- **Lazy Loading**: `index.html` snippets are downloaded only when inserted.

### Section Authoring Rules:
1. Root must be a `<table class="row" width="100%">`.
2. Do not include `<html>`, `<head>`, or `<body>` in section files.
3. All styling must be inline `style="..."`.
4. No `<script>` tags (automatically stripped by the sanitizer).

---

## 6. Dynamic HTML Injection & Content APIs

### Set or Replace Entire Template
```javascript
editor.setHTML(`
  <!DOCTYPE html>
  <html>
    <body>
      <table width="600" align="center" style="margin: 0 auto; background: #ffffff;">
        <tr>
          <td style="padding: 24px; text-align: center;">
            <h1 style="color: #0f172a;">Exclusive Summer Collection</h1>
          </td>
        </tr>
      </table>
    </body>
  </html>
`);
```

### Inject HTML Snippet
```javascript
editor.insertHTML(`
  <div style="background-color: #fef3c7; border: 1px solid #fde68a; padding: 16px; text-align: center;">
    <h3 style="margin: 0; color: #92400e;">⚡ Limited Time Offer: Code SUMMER25 for 25% off!</h3>
  </div>
`, { position: 'after' });
```

### Export Production HTML
```javascript
// Clean HTML with inlined CSS, MSO conditionals, and zero editor HUD artifacts
const productionHtml = editor.getHTML();
```

---

## 7. Custom Toolbar Buttons & Actions Control

### Adding Custom Buttons
```javascript
const editor = ArchEmailEditor.create('#editor', {
  customButtons: [
    {
      id: 'save',
      label: 'Save Draft',
      icon: '💾',
      className: 'arch-btn--primary',
      onClick: async (editor) => {
        const html = editor.getHTML();
        await saveToDatabase(html);
      }
    },
    {
      id: 'send-test',
      label: 'Send Test',
      icon: '✉️',
      onClick: (editor) => {
        const email = prompt('Test recipient email:');
        if (email) sendTestEmail(email, editor.getHTML());
      }
    }
  ]
});
```

### Showing / Hiding Default Action Buttons
```javascript
const editor = ArchEmailEditor.create('#editor', {
  actions: {
    importHtml: false, // Hides "Import HTML"
    exportJson: false, // Hides "Export JSON"
    exportHtml: true,  // Keeps "Export HTML"
    clear: false       // Hides "Clear"
  }
});
```

---

## 8. Template Name Controls & Events

```javascript
const editor = ArchEmailEditor.create('#editor', {
  templateName: 'Welcome Series — Email #1',
  editableTemplateName: true,
  onTemplateNameChange: (newName) => {
    console.log('Template renamed:', newName);
  }
});

// Programmatic updates
editor.setTemplateName('Black Friday Launch');
const currentName = editor.getTemplateName();
```

---

## 9. Media & Image Uploads (Backend Specification)

Arch Email Editor includes a built-in image picker with upload progress overlays:

```javascript
const editor = ArchEmailEditor.create('#editor', {
  assets: [
    { id: 1, name: 'Brand Logo', url: 'https://cdn.example.com/logo.png', size: '24kb' }
  ],
  onUploadImage: (file, callback) => {
    const formData = new FormData();
    formData.append('image', file);

    fetch('/api/media/upload', {
      method: 'POST',
      body: formData
    })
    .then(res => res.json())
    .then(data => {
      if (data.url) callback(data.url);
    });
  }
});
```

### Backend Response Format
```json
{
  "status": "success",
  "id": 104,
  "url": "https://cdn.example.com/uploads/campaign-banner.png"
}
```

---

## 10. Template Strings & Dynamic Placeholders

The `{}` sidepanel provides instant insertion of dynamic variables into copy and links:

```javascript
const editor = ArchEmailEditor.create('#editor', {
  placeholders: [
    { value: '{{ user.first_name }}', label: 'First Name', category: 'Subscriber' },
    { value: '{{ invoice.amount }}', label: 'Billing Total', category: 'Billing' },
    { value: '{{ action_url }}', label: 'Verification Link', category: 'Authentication' },
    { value: '{{ unsubscribe_url }}', label: 'Unsubscribe Link', category: 'Compliance' }
  ]
});

// Update placeholders dynamically
editor.setPlaceholders(newTokensList);
```

---

## 11. Sidebar Positioning & Offline Spellchecking

### Sidebar Side
```javascript
const editor = ArchEmailEditor.create('#editor', {
  sidebarPosition: 'left' // 'left' | 'right' (default)
});

// Toggle at runtime
editor.setSidebarPosition('right');
```

### Offline Spellchecking
```javascript
const editor = ArchEmailEditor.create('#editor', {
  spellcheck: true,
  spellcheckWords: ['Archunity', 'Mailcraft', 'Paddle', 'Tailwind']
});
```

---

## 12. Complete API Reference (Options & Methods)

### `EditorOptions`

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `templateName` | `string` | `'Arch Email Editor'` | Title shown in header toolbar. |
| `editableTemplateName` | `boolean` | `true` | Allows clicking title to rename inline. |
| `customButtons` | `ToolbarCustomButton[]` | `[]` | Extra buttons in top toolbar. |
| `actions` | `ToolbarActionsOptions` | All `true` | Toggles for default top buttons. |
| `sectionsPath` | `string` | `undefined` | Folder URL containing `sections.json`. |
| `customSections` | `PrebuiltSection[]` | `[]` | Additional sections appended to library. |
| `sidebarPosition` | `'left' \| 'right'` | `'right'` | Sidebar dock side. |
| `spellcheck` | `boolean` | `false` | Offline spellchecking toggle. |
| `spellcheckWords` | `string[]` | `[]` | Custom dictionary whitelist. |
| `assets` | `(AssetItem \| string)[]` | `[]` | Media picker preloaded assets. |
| `placeholders` | `PlaceholderItem[]` | `[]` | Template strings tokens list. |
| `onUploadImage` | `Function` | `undefined` | Hook called when uploading an image. |
| `onChange` | `(doc) => void` | `undefined` | Fired when document state changes. |

### Instance Methods

| Method | Return | Description |
| :--- | :--- | :--- |
| `getHTML()` | `string` | Returns clean, compiled email HTML. |
| `setHTML(html)` | `void` | Loads new HTML into the canvas. |
| `insertHTML(snippet, opts)` | `void` | Injects snippet into active position. |
| `getJSON()` | `EmailDocument` | Returns JSON document AST. |
| `setJSON(doc)` | `void` | Loads document from JSON AST. |
| `undo()` / `redo()` | `void` | Steps backward/forward in history. |
| `setSidebarPosition(side)` | `void` | Changes sidebar side (`'left'` \| `'right'`). |
| `setAssets(assets)` | `void` | Updates media picker assets catalog. |
| `setPlaceholders(tokens)` | `void` | Updates template strings catalog. |
| `destroy()` | `void` | Destroys editor and unbinds listeners. |

---

## 13. Email Client Compatibility & Outlook VML

- **Gmail**: Active 102 KB clipping meter prevents message truncations.
- **Microsoft Outlook (2007–2021)**: Conditional `<!--[if mso]>` tables and vector VML `<v:roundrect>` shapes maintain rounded buttons and multi-column alignment.
- **Apple Mail & Yahoo**: Fully responsive fluid-hybrid layouts with media queries.

---

## 14. ESP Sending Guides (Resend, SendGrid, Postmark)

```typescript
// Example: Sending with Resend
import { Resend } from 'resend';
const resend = new Resend('re_123456789');

await resend.emails.send({
  from: 'notifications@yourdomain.com',
  to: 'subscriber@example.com',
  subject: 'Welcome to the Platform',
  html: editor.getHTML()
});
```

---

## 📄 License

MIT © [dwipsarker2001](https://github.com/dwipsarker2001)
