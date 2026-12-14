import {
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface WordSectionInput {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
}

export interface WordReportInput {
  title: string;
  subtitle?: string;
  sections: WordSectionInput[];
  comparisonTable?: {
    headers: string[];
    rows: string[][];
  };
  fileName?: string;
  outDir?: string;
}

const RESTRICTED_ROOTS = ['c:\\windows', 'c:\\program files', 'c:\\program files (x86)'];

export function assertSafeUserPath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  const lower = resolved.toLowerCase();
  for (const r of RESTRICTED_ROOTS) {
    if (lower === r || lower.startsWith(r + '\\')) {
      throw new Error(`Access denied to protected system path: ${resolved}`);
    }
  }
  return resolved;
}

export function getDefaultDocumentsDir(): string {
  const dir = path.join(os.homedir(), 'Documents', 'BumbleBee');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export class DocumentService {
  public async createWordReport(input: WordReportInput): Promise<{ filePath: string; bytes: number }> {
    const outDir = input.outDir ? assertSafeUserPath(input.outDir) : getDefaultDocumentsDir();
    fs.mkdirSync(outDir, { recursive: true });
    const safeName = (input.fileName || input.title || 'BumbleBee_Report')
      .replace(/[^a-zA-Z0-9._ -]/g, '_')
      .replace(/\s+/g, '_');
    const finalName = safeName.toLowerCase().endsWith('.docx') ? safeName : `${safeName}.docx`;
    const filePath = path.join(outDir, finalName);

    const children: Array<Paragraph | Table> = [
      new Paragraph({
        text: input.title,
        heading: HeadingLevel.TITLE,
        spacing: { after: 140 },
      }),
    ];

    if (input.subtitle) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: input.subtitle, italics: true, color: '555555', size: 22 })],
          spacing: { after: 240 },
        })
      );
    }

    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: `Prepared by Bumble Bee AI Assistant • ${new Date().toLocaleString()}`,
            size: 18,
            color: '777777',
          }),
        ],
        spacing: { after: 260 },
      })
    );

    for (const sec of input.sections || []) {
      children.push(
        new Paragraph({
          text: sec.heading,
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
        })
      );
      for (const p of sec.paragraphs || []) {
        children.push(new Paragraph({ text: p, spacing: { after: 120 } }));
      }
      for (const b of sec.bullets || []) {
        children.push(new Paragraph({ text: b, bullet: { level: 0 }, spacing: { after: 60 } }));
      }
    }

    if (input.comparisonTable && input.comparisonTable.headers.length > 0) {
      children.push(
        new Paragraph({
          text: 'Comparison Matrix',
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 260, after: 140 },
        })
      );
      const headerRow = new TableRow({
        children: input.comparisonTable.headers.map(
          (h) =>
            new TableCell({
              shading: { fill: '1E293B' },
              children: [
                new Paragraph({
                  children: [new TextRun({ text: h, bold: true, color: 'F5B700', size: 20 })],
                }),
              ],
            })
        ),
      });

      const bodyRows = input.comparisonTable.rows.map(
        (r) =>
          new TableRow({
            children: r.map(
              (cell) =>
                new TableCell({
                  children: [new Paragraph({ children: [new TextRun({ text: String(cell ?? ''), size: 19 })] })],
                })
            ),
          })
      );

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            bottom: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            left: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            right: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
            insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: 'E2E8F0' },
            insideVertical: { style: BorderStyle.SINGLE, size: 1, color: 'E2E8F0' },
          },
          rows: [headerRow, ...bodyRows],
        })
      );
    }

    const doc = new Document({ sections: [{ children }] });
    const buf = await Packer.toBuffer(doc);
    fs.writeFileSync(filePath, buf);
    return { filePath, bytes: buf.length };
  }

  public createOrWriteFile(targetPath: string, content: string): { filePath: string; bytes: number } {
    const safe = assertSafeUserPath(targetPath);
    fs.mkdirSync(path.dirname(safe), { recursive: true });
    fs.writeFileSync(safe, content, 'utf-8');
    return { filePath: safe, bytes: Buffer.byteLength(content, 'utf-8') };
  }

  public readTextFile(targetPath: string): { filePath: string; content: string } {
    const safe = assertSafeUserPath(targetPath);
    const content = fs.readFileSync(safe, 'utf-8').slice(0, 20000);
    return { filePath: safe, content };
  }

  public renameOrMoveFile(srcPath: string, destPath: string): { from: string; to: string } {
    const from = assertSafeUserPath(srcPath);
    const to = assertSafeUserPath(destPath);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
    return { from, to };
  }

  public deleteFile(targetPath: string): { deleted: string } {
    const safe = assertSafeUserPath(targetPath);
    if (!fs.existsSync(safe)) throw new Error(`File not found: ${safe}`);
    const stat = fs.statSync(safe);
    if (stat.isDirectory()) {
      fs.rmSync(safe, { recursive: true, force: false });
    } else {
      fs.unlinkSync(safe);
    }
    return { deleted: safe };
  }

  public listDirectory(dirPath?: string): Array<{ name: string; path: string; isDirectory: boolean; size: number; modified: string }> {
    const target = assertSafeUserPath(dirPath || path.join(os.homedir(), 'Desktop'));
    const entries = fs.readdirSync(target, { withFileTypes: true });
    return entries.slice(0, 100).map((e) => {
      const full = path.join(target, e.name);
      let size = 0;
      let modified = '';
      try {
        const st = fs.statSync(full);
        size = st.size;
        modified = st.mtime.toISOString();
      } catch {
        // ignore
      }
      return { name: e.name, path: full, isDirectory: e.isDirectory(), size, modified };
    });
  }

  public searchFiles(query: string, rootDir?: string, maxResults = 30): Array<{ name: string; path: string; size: number }> {
    const base = assertSafeUserPath(rootDir || os.homedir());
    const needle = query.toLowerCase();
    const matches: Array<{ name: string; path: string; size: number }> = [];
    const queue: Array<{ dir: string; depth: number }> = [{ dir: base, depth: 0 }];
    const skipDirs = new Set(['node_modules', '.git', 'appdata', '$recycle.bin', 'windows']);

    while (queue.length > 0 && matches.length < maxResults) {
      const cur = queue.shift()!;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(cur.dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (matches.length >= maxResults) break;
        const lowerName = e.name.toLowerCase();
        const full = path.join(cur.dir, e.name);
        if (lowerName.includes(needle)) {
          let size = 0;
          try {
            if (!e.isDirectory()) size = fs.statSync(full).size;
          } catch {
            // ignore
          }
          matches.push({ name: e.name, path: full, size });
        }
        if (e.isDirectory() && cur.depth < 4 && !skipDirs.has(lowerName) && !e.name.startsWith('.')) {
          queue.push({ dir: full, depth: cur.depth + 1 });
        }
      }
    }
    return matches;
  }
}

