import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PYTHON_APP_DIR = path.resolve(__dirname, 'python_app');

interface PythonFileEntry {
  relativePath: string;
  name: string;
  content: string;
  language: string;
}

function collectPythonFiles(dir: string, baseDir: string = dir): PythonFileEntry[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: PythonFileEntry[] = [];

  for (const entry of entries) {
    if (entry.name === '__pycache__' || entry.name.startsWith('.')) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectPythonFiles(fullPath, baseDir));
    } else {
      const rel = path.relative(baseDir, fullPath).replace(/\\/g, '/');
      const ext = path.extname(entry.name).toLowerCase();
      const language =
        ext === '.py' ? 'python' : ext === '.md' ? 'markdown' : 'text';
      results.push({
        relativePath: rel,
        name: entry.name,
        content: fs.readFileSync(fullPath, 'utf-8'),
        language,
      });
    }
  }

  return results.sort((a, b) => {
    const order = [
      'main.py',
      'ui_main.py',
      'ui_settings.py',
      'database.py',
      'excel_exporter.py',
      'onedrive_sync.py',
      'calculations.py',
      'config.py',
      'requirements.txt',
      'README.md',
    ];
    const ia = order.indexOf(a.relativePath);
    const ib = order.indexOf(b.relativePath);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.relativePath.localeCompare(b.relativePath);
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/python-files', (_req, res) => {
    const files = collectPythonFiles(PYTHON_APP_DIR);
    res.json({ files });
  });

  app.get('/api/python-zip', async (_req, res) => {
    try {
      const files = collectPythonFiles(PYTHON_APP_DIR);
      const zip = new JSZip();
      const rootFolder = zip.folder('balaghat_tracker_pyqt6');
      if (rootFolder) {
        for (const f of files) {
          rootFolder.file(f.relativePath, f.content);
        }
      }
      const buffer = await zip.generateAsync({ type: 'nodebuffer' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="balaghat_tracker_pyqt6.zip"'
      );
      res.send(buffer);
    } catch (err) {
      console.error('ZIP export failed:', err);
      res.status(500).json({ error: 'تعذر إنشاء ملف الضغط.' });
    }
  });

  app.post('/api/auto-backup', (req, res) => {
    try {
      const body = req.body as {
        backupDate?: string;
        localDir?: string;
        sqlFilename?: string;
        sqlDump?: string;
        jsonPayload?: string;
      };
      if (!body || typeof body.sqlDump !== 'string') {
        res.status(400).json({ error: 'بيانات النسخ الاحتياطي غير صالحة.' });
        return;
      }

      const defaultBackupDir = path.resolve(__dirname, 'backups');
      const requestedDir = typeof body.localDir === 'string' ? body.localDir.trim() : '';
      let targetDir = defaultBackupDir;
      if (requestedDir && !/^[A-Za-z]:\\/.test(requestedDir)) {
        const resolved = path.resolve(__dirname, requestedDir);
        if (resolved.startsWith(__dirname)) {
          targetDir = resolved;
        }
      } else if (requestedDir && process.platform === 'win32') {
        targetDir = path.resolve(requestedDir);
      }

      fs.mkdirSync(targetDir, { recursive: true });
      const safeName = path
        .basename(body.sqlFilename || `balaghat_sqlite_backup_${body.backupDate || 'today'}.sql`)
        .replace(/[^a-zA-Z0-9._-]/g, '_');
      const sqlPath = path.join(targetDir, safeName);
      fs.writeFileSync(sqlPath, body.sqlDump, 'utf-8');

      if (typeof body.jsonPayload === 'string') {
        const jsonPath = sqlPath.replace(/\.sql$/i, '.json');
        fs.writeFileSync(jsonPath, body.jsonPayload, 'utf-8');
      }

      // Rotate keeping latest 14 backups
      const sqlFiles = fs
        .readdirSync(targetDir)
        .filter((f) => f.startsWith('balaghat_sqlite_backup_') && f.endsWith('.sql'))
        .sort();
      while (sqlFiles.length > 14) {
        const oldest = sqlFiles.shift();
        if (oldest) {
          try {
            fs.unlinkSync(path.join(targetDir, oldest));
            const oldJson = path.join(targetDir, oldest.replace(/\.sql$/i, '.json'));
            if (fs.existsSync(oldJson)) fs.unlinkSync(oldJson);
          } catch {
            // ignore cleanup errors
          }
        }
      }

      res.json({ ok: true, savedPath: sqlPath, backupDate: body.backupDate || '' });
    } catch (err) {
      console.error('Auto-backup write failed:', err);
      res.status(500).json({ error: 'تعذر حفظ النسخة الاحتياطية.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
