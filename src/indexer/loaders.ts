import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';

export const SUPPORTED_EXTENSIONS = new Set([
  '.md',
  '.txt',
  '.py',
  '.js',
  '.ts',
  '.json',
  '.yaml',
  '.yml',
]);

export interface LoadedDoc {
  content: string;
  metadata: {
    source: string;
    extension: string;
  };
}

export function loadFilesFromFolder(folderPath: string, globPattern = '**/*'): LoadedDoc[] {
  const absPath = resolve(folderPath);

  if (!existsSync(absPath)) throw new Error(`Folder not found: ${absPath}`);
  if (!statSync(absPath).isDirectory()) throw new Error(`Not a directory: ${absPath}`);

  const matcher = _globToRegExp(globPattern);
  const filePaths = _collectFilePaths(absPath);
  const docs: LoadedDoc[] = [];

  for (const filePath of filePaths) {
    const ext = extname(filePath);
    if (!SUPPORTED_EXTENSIONS.has(ext)) continue;
    if (!matcher.test(_toPosix(relative(absPath, filePath)))) continue;

    try {
      const content = readFileSync(filePath, 'utf-8');
      docs.push({
        content,
        metadata: { source: filePath, extension: ext },
      });
    } catch {
      // skip unreadable files
    }
  }

  return docs;
}

// HELPERS

function _toPosix(path: string): string {
  return sep === '/' ? path : path.split(sep).join('/');
}

/**
 * Minimal glob matcher: supports `**` (any depth), `*` (within a segment),
 * `?` (single character) and `{a,b}` alternation. Sufficient for filtering
 * indexed files without pulling a dependency.
 */
function _globToRegExp(glob: string): RegExp {
  let re = '';

  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];

    if (ch === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else {
          re += '.*';
        }
      } else {
        re += '[^/]*';
      }
    } else if (ch === '?') {
      re += '[^/]';
    } else if (ch === '{') {
      const end = glob.indexOf('}', i);
      if (end === -1) {
        re += '\\{';
      } else {
        const options = glob
          .slice(i + 1, end)
          .split(',')
          .map((o) => o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        re += `(?:${options.join('|')})`;
        i = end;
      }
    } else if ('\\^$.|+()[]'.includes(ch)) {
      re += `\\${ch}`;
    } else {
      re += ch;
    }
  }

  return new RegExp(`^${re}$`);
}

function _collectFilePaths(dir: string): string[] {
  const result: string[] = [];

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);

    if (entry.isDirectory()) {
      result.push(..._collectFilePaths(fullPath));
    } else if (entry.isFile()) {
      result.push(fullPath);
    }
  }

  return result;
}
