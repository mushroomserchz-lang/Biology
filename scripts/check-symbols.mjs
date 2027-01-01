import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const errors = [];

const forbiddenCharRegex = /(?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|[\u2190-\u21FF\u2200-\u22FF\u2300-\u23FF\u25A0-\u25FF\u2600-\u27BF\u2B00-\u2BFF\uFE0E\uFE0F\u200B-\u200D\u00D7\u00F7])/u;

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '__tests__') continue;
      walk(full, out);
    } else if (/\.(ts|tsx|html|css)$/.test(entry.name) && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.test.tsx')) {
      out.push(full);
    }
  }
  return out;
}

const runtimeDirs = [
  'packages/shared/src',
  'packages/genetics/src',
  'packages/sim/src',
  'apps/server/src',
  'apps/web/src'
];

for (const dir of runtimeDirs) {
  for (const file of walk(path.join(root, dir))) {
    const source = fs.readFileSync(file, 'utf8');
    if (/Math\.random\s*\(/.test(source)) {
      errors.push(`${path.relative(root, file)}: runtime code uses Math.random instead of crypto random source`);
    }
  }
}

const webFiles = walk(path.join(root, 'apps/web/src'));
const htmlFile = path.join(root, 'apps/web/index.html');
if (fs.existsSync(htmlFile)) webFiles.push(htmlFile);

for (const file of webFiles) {
  const raw = fs.readFileSync(file, 'utf8');
  if (file.endsWith('.css')) {
    const lines = raw.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const contentMatch = lines[i].match(/content\s*:\s*(["'])(.*?)\1/);
      if (contentMatch && forbiddenCharRegex.test(contentMatch[2])) {
        errors.push(`${path.relative(root, file)}:${i + 1}: forbidden symbol in CSS content`);
      }
    }
    continue;
  }
  const strings = extractStringLiterals(raw);
  for (const item of strings) {
    if (forbiddenCharRegex.test(item.text)) {
      const preview = item.text.slice(0, 60).replace(/\n/g, ' ');
      errors.push(`${path.relative(root, file)}:${item.line}: forbidden emoji or special symbol in string: ${preview}`);
    }
  }
}

if (errors.length > 0) {
  console.error('Symbol and randomness policy violations found:');
  for (const e of errors.slice(0, 60)) console.error(` - ${e}`);
  if (errors.length > 60) console.error(` ... and ${errors.length - 60} more`);
  process.exit(1);
}

console.log(`Policy check passed: no runtime Math.random and no emoji or symbol characters in ${webFiles.length} UI files.`);

function extractStringLiterals(src) {
  const out = [];
  let i = 0;
  let line = 1;
  let mode = 'code';
  let quote = '';
  let templateDepth = [];
  let buf = '';
  let startLine = 1;
  const pushBuf = () => {
    if (buf) out.push({ text: buf, line: startLine });
    buf = '';
  };

  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    if (ch === '\n') line += 1;

    if (mode === 'line-comment') {
      if (ch === '\n') mode = 'code';
      i += 1;
      continue;
    }
    if (mode === 'block-comment') {
      if (ch === '*' && next === '/') {
        mode = 'code';
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }
    if (mode === 'string') {
      if (ch === '\\') {
        buf += ch + (next ?? '');
        if (next === '\n') line += 1;
        i += 2;
        continue;
      }
      if (ch === quote) {
        pushBuf();
        mode = 'code';
        i += 1;
        continue;
      }
      buf += ch;
      i += 1;
      continue;
    }
    if (mode === 'template') {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === '`') {
        pushBuf();
        mode = 'code';
        i += 1;
        continue;
      }
      if (ch === '$' && next === '{') {
        pushBuf();
        templateDepth.push(1);
        mode = 'code';
        i += 2;
        continue;
      }
      buf += ch;
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      mode = 'line-comment';
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      mode = 'block-comment';
      i += 2;
      continue;
    }
    if (templateDepth.length > 0 && ch === '{') {
      templateDepth[templateDepth.length - 1] += 1;
    }
    if (templateDepth.length > 0 && ch === '}') {
      templateDepth[templateDepth.length - 1] -= 1;
      if (templateDepth[templateDepth.length - 1] === 0) {
        templateDepth.pop();
        mode = 'template';
      }
    }
    if (ch === "'" || ch === '"') {
      mode = 'string';
      quote = ch;
      startLine = line;
      buf = '';
    } else if (ch === '`') {
      mode = 'template';
      startLine = line;
      buf = '';
    }
    i += 1;
  }
  pushBuf();
  return out;
}
