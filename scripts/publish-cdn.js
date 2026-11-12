import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const rootDir = path.resolve(__dirname, '..');
const distDir = path.resolve(rootDir, 'dist');
const defaultArchunityPath = path.resolve(rootDir, '..', 'archunity');
const archunityPath = process.env.ARCHUNITY_PATH || defaultArchunityPath;
const customOutputDir = process.env.OUTPUT_DIR;
const targetBase = customOutputDir ? path.resolve(rootDir, customOutputDir) : path.join(archunityPath, 'public');

if (!fs.existsSync(distDir)) {
  console.error('❌ Error: dist directory does not exist. Please run "npm run build" first.');
  process.exit(1);
}

if (!customOutputDir && !fs.existsSync(archunityPath)) {
  console.error(`❌ Error: Archunity path does not exist at: ${archunityPath}`);
  process.exit(1);
}

// 1. Resolve version
const pkgJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));

function resolveVersion() {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--version=')) {
      return args[i].split('=')[1];
    }
    if (args[i] === '-v' || args[i] === '--version') {
      return args[i + 1];
    }
  }
  if (process.env.VERSION) return process.env.VERSION;
  if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME) {
    return process.env.GITHUB_REF_NAME.replace(/^v/, '');
  }
  return pkgJson.version || '1.0.0';
}

const rawVersion = resolveVersion().replace(/^v/, '');
const semverTag = `v${rawVersion}`;
const majorVersion = `v${rawVersion.split('.')[0]}`;
const nowIso = new Date().toISOString();

console.log(`\n======================================================`);
console.log(`📦 Publishing arch-email-editor to CDN Distribution`);
console.log(`   Version: ${semverTag} (Major: ${majorVersion}, latest)`);
console.log(`   Target:  ${targetBase}`);
console.log(`======================================================\n`);

const cdnEditorBase = path.join(targetBase, 'cdn', 'editor');

// Target version directories for CDN
const versionDirs = [
  path.join(cdnEditorBase, semverTag),       // e.g. targetBase/cdn/editor/v1.0.0
  path.join(cdnEditorBase, majorVersion),    // e.g. targetBase/cdn/editor/v1
  path.join(cdnEditorBase, 'latest'),        // e.g. targetBase/cdn/editor/latest
];

// App/SDK compatibility directories
const compatDirs = [
  path.join(targetBase, 'assets', 'common', 'vendor', 'editor'),
  path.join(targetBase, 'sdk', 'v1'),
  path.join(targetBase, 'sdk', 'latest'),
];

// Ensure all target directories exist
for (const dir of [...versionDirs, ...compatDirs]) {
  fs.mkdirSync(dir, { recursive: true });
}

// Gather files from dist
const distFiles = fs.readdirSync(distDir);

function copyBuildToVersionDir(targetDir, isCdnDir = true) {
  let copiedCount = 0;

  // 1. Copy original named files
  const filePairs = [
    { src: 'arch-email-editor.css', dests: ['arch-email-editor.css', 'editor.css'] },
    { src: 'arch-email-editor.umd.js', dests: ['arch-email-editor.umd.js', 'editor.umd.js'] },
    { src: 'arch-email-editor.js', dests: ['arch-email-editor.js', 'editor.js'] },
  ];

  for (const pair of filePairs) {
    const srcPath = path.join(distDir, pair.src);
    if (fs.existsSync(srcPath)) {
      for (const destName of pair.dests) {
        // If not CDN dir, only copy the expected name if needed
        const destPath = path.join(targetDir, destName);
        fs.copyFileSync(srcPath, destPath);
        copiedCount++;
      }
    }
  }

  // 2. Copy code-split chunks (e.g. index-*.js)
  for (const f of distFiles) {
    if (f.endsWith('.js') && !f.startsWith('arch-email-editor')) {
      const srcPath = path.join(distDir, f);
      const destPath = path.join(targetDir, f);
      fs.copyFileSync(srcPath, destPath);
      copiedCount++;
    }
  }

  // 3. Write metadata for CDN version dirs
  if (isCdnDir) {
    const metaPath = path.join(targetDir, 'metadata.json');
    fs.writeFileSync(
      metaPath,
      JSON.stringify(
        {
          name: 'arch-email-editor',
          version: semverTag,
          major: majorVersion,
          published_at: nowIso,
          files: {
            css: ['editor.css', 'arch-email-editor.css'],
            umd: ['editor.umd.js', 'arch-email-editor.umd.js'],
            esm: ['editor.js', 'arch-email-editor.js'],
          },
        },
        null,
        2
      )
    );
  }

  return copiedCount;
}

// Publish to CDN version folders
for (const vDir of versionDirs) {
  const count = copyBuildToVersionDir(vDir, true);
  const rel = path.relative(targetBase, vDir);
  console.log(`  ✓ Synced CDN version directory: ${rel} (${count} files)`);
}

// Publish to compatibility directories
for (const cDir of compatDirs) {
  const count = copyBuildToVersionDir(cDir, false);
  const rel = path.relative(targetBase, cDir);
  console.log(`  ✓ Synced compatibility directory: ${rel} (${count} files)`);
}

// Update versions.json registry in cdn/editor/
const registryPath = path.join(cdnEditorBase, 'versions.json');
let registry = {
  latest: semverTag,
  versions: [],
  updated_at: nowIso,
};

if (fs.existsSync(registryPath)) {
  try {
    const existing = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
    registry.versions = Array.isArray(existing.versions) ? existing.versions : [];
  } catch (err) {
    // ignore parse error and recreate
  }
}

if (!registry.versions.includes(semverTag)) {
  registry.versions.push(semverTag);
  // Sort semver versions descending
  registry.versions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true, sensitivity: 'base' }));
}
registry.latest = registry.versions[0] || semverTag;
registry.updated_at = nowIso;

fs.writeFileSync(registryPath, JSON.stringify(registry, null, 2));
console.log(`  ✓ Updated CDN registry: ${path.relative(targetBase, registryPath)}`);

console.log(`\n🎉 Success! Published version ${semverTag} to Archunity CDN.`);
console.log(`\nPublic URL access patterns:`);
console.log(`  • Versioned:  /cdn/editor/${semverTag}/editor.js`);
console.log(`  • Major:      /cdn/editor/${majorVersion}/editor.js`);
console.log(`  • Latest:     /cdn/editor/latest/editor.js`);
console.log(`  • Registry:   /cdn/editor/versions.json`);
