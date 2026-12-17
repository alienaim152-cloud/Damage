import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, '.data');
const DB_FILE = path.join(DATA_DIR, 'warehouse-db.json');

interface WorkspaceRecord {
  id: string;
  name: string;
  dispatchHouses: string[];
  createdAt: string;
  updatedAt: string;
}

interface ProductRecord {
  id: string;
  barcode: string;
  productCode: string;
  productName: string;
  unit: string;
  category: string;
  createdAt: string;
  updatedAt: string;
}

interface DamageLogRecord {
  id: string;
  barcode: string;
  productCode: string;
  productName: string;
  quantity: number;
  cases: number;
  dispatchHouse: string;
  expiryDate?: string;
  reason: string;
  unit: string;
  reportDate: string;
  recordedByName: string;
  createdAt: string;
  updatedAt: string;
}

interface WorkspaceBucket {
  workspace: WorkspaceRecord;
  products: Record<string, ProductRecord>;
  damageLogs: Record<string, DamageLogRecord>;
}

interface DatabaseSchema {
  workspaces: Record<string, WorkspaceBucket>;
}

const DEFAULT_DISPATCH_HOUSES = ['บ้านจ่าย 1', 'บ้านจ่าย 2', 'บ้านจ่าย 3', 'คลังหลัก'];

function createDefaultWorkspace(id: string, name = 'คลังสินค้าหลัก'): WorkspaceBucket {
  const now = new Date().toISOString();
  return {
    workspace: {
      id,
      name,
      dispatchHouses: [...DEFAULT_DISPATCH_HOUSES],
      createdAt: now,
      updatedAt: now,
    },
    products: {},
    damageLogs: {},
  };
}

function sanitizeId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned.slice(0, 64) || 'default';
}

function barcodeToDocId(barcode: string): string {
  const trimmed = barcode.trim();
  if (/^[a-zA-Z0-9_-]{1,100}$/.test(trimmed)) {
    return `bc_${trimmed}`;
  }
  let hash = 2166136261;
  for (let i = 0; i < trimmed.length; i++) {
    hash ^= trimmed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  const safe = trimmed.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  return `bc_${safe}_${hex}`;
}

// In-memory cache + serialized atomic disk flush
let dbState: DatabaseSchema = {
  workspaces: {
    default: createDefaultWorkspace('default'),
  },
};

function loadDbSync() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as DatabaseSchema;
      if (parsed && parsed.workspaces && typeof parsed.workspaces === 'object') {
        dbState = parsed;
      }
    }
    if (!dbState.workspaces.default) {
      dbState.workspaces.default = createDefaultWorkspace('default');
    }
  } catch (err) {
    console.error('Failed to load database file, initializing fresh store:', err);
    dbState = { workspaces: { default: createDefaultWorkspace('default') } };
  }
}

let writeQueue: Promise<void> = Promise.resolve();
function persistDb(): Promise<void> {
  const snapshot = JSON.stringify(dbState);
  writeQueue = writeQueue
    .then(async () => {
      await fsp.mkdir(DATA_DIR, { recursive: true });
      const tmpFile = `${DB_FILE}.tmp`;
      await fsp.writeFile(tmpFile, snapshot, 'utf-8');
      await fsp.rename(tmpFile, DB_FILE);
    })
    .catch((err) => {
      console.error('Failed to persist database:', err);
    });
  return writeQueue;
}

loadDbSync();

// SSE clients per workspace for real-time updates across PC & Mobile
const sseClients = new Map<string, Set<Response>>();

function broadcastWorkspaceEvent(wsId: string, eventName: string) {
  const clients = sseClients.get(wsId);
  if (!clients || clients.size === 0) return;
  const payload = `event: ${eventName}\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`;
  for (const res of clients) {
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  }
}

function getOrCreateBucket(wsId: string): WorkspaceBucket {
  const cleanId = sanitizeId(wsId);
  if (!dbState.workspaces[cleanId]) {
    dbState.workspaces[cleanId] = createDefaultWorkspace(cleanId);
    void persistDb();
  }
  return dbState.workspaces[cleanId];
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // SSE stream
  app.get('/api/workspaces/:wsId/stream', (req: Request, res: Response) => {
    const wsId = sanitizeId(req.params.wsId || 'default');
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let set = sseClients.get(wsId);
    if (!set) {
      set = new Set();
      sseClients.set(wsId, set);
    }
    set.add(res);
    res.write(`event: connected\ndata: ${JSON.stringify({ wsId })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      set?.delete(res);
    });
  });

  // Workspace info
  app.get('/api/workspaces/:wsId', (req: Request, res: Response) => {
    const bucket = getOrCreateBucket(req.params.wsId || 'default');
    res.json(bucket.workspace);
  });

  app.patch('/api/workspaces/:wsId', async (req: Request, res: Response) => {
    const bucket = getOrCreateBucket(req.params.wsId || 'default');
    const body = req.body as { name?: string; dispatchHouses?: string[] };
    const now = new Date().toISOString();

    if (typeof body.name === 'string' && body.name.trim()) {
      bucket.workspace.name = body.name.trim().slice(0, 100);
    }
    if (Array.isArray(body.dispatchHouses)) {
      const cleaned = body.dispatchHouses
        .map((h) => String(h ?? '').trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, 30);
      if (cleaned.length > 0) {
        bucket.workspace.dispatchHouses = cleaned;
      }
    }
    bucket.workspace.updatedAt = now;
    await persistDb();
    broadcastWorkspaceEvent(bucket.workspace.id, 'workspace_updated');
    res.json(bucket.workspace);
  });

  // Products catalog
  app.get('/api/workspaces/:wsId/products', (req: Request, res: Response) => {
    const bucket = getOrCreateBucket(req.params.wsId || 'default');
    const list = Object.values(bucket.products).sort((a, b) =>
      a.productCode.localeCompare(b.productCode, 'th'),
    );
    res.json(list);
  });

  app.post('/api/workspaces/:wsId/products/batch', async (req: Request, res: Response) => {
    const bucket = getOrCreateBucket(req.params.wsId || 'default');
    const body = req.body as {
      items?: Array<{
        barcode?: string;
        productCode?: string;
        productName?: string;
        unit?: string;
        category?: string;
      }>;
    };

    if (!Array.isArray(body.items) || body.items.length === 0) {
      res.status(400).json({ error: 'ไม่มีรายการสินค้าสำหรับนำเข้า' });
      return;
    }

    const now = new Date().toISOString();
    let created = 0;
    let updated = 0;
    const usedIdsInBatch = new Set<string>();

    for (let idx = 0; idx < body.items.length; idx++) {
      const raw = body.items[idx];
      const barcode = String(raw.barcode ?? '').trim().slice(0, 64);
      const productCode = String(raw.productCode ?? barcode).trim().slice(0, 64);
      const productName = String(raw.productName ?? '').trim().slice(0, 200);
      const unit = String(raw.unit ?? 'ชิ้น').trim().slice(0, 40) || 'ชิ้น';
      const category = String(raw.category ?? '').trim().slice(0, 80);

      if (!barcode || !productName) continue;

      let docId = barcodeToDocId(barcode);
      if (usedIdsInBatch.has(docId)) {
        docId = barcodeToDocId(`${barcode}__${productCode}`);
      }
      if (usedIdsInBatch.has(docId)) {
        docId = barcodeToDocId(`${barcode}__${productCode}__${idx}`);
      }
      usedIdsInBatch.add(docId);

      const existing = bucket.products[docId];
      if (existing) {
        bucket.products[docId] = {
          ...existing,
          barcode,
          productCode: productCode || barcode,
          productName,
          unit,
          category,
          updatedAt: now,
        };
        updated++;
      } else {
        bucket.products[docId] = {
          id: docId,
          barcode,
          productCode: productCode || barcode,
          productName,
          unit,
          category,
          createdAt: now,
          updatedAt: now,
        };
        created++;
      }
    }

    await persistDb();
    broadcastWorkspaceEvent(bucket.workspace.id, 'products_updated');
    res.json({ created, updated, total: Object.keys(bucket.products).length });
  });

  app.delete('/api/workspaces/:wsId/products/:productId', async (req: Request, res: Response) => {
    const bucket = getOrCreateBucket(req.params.wsId || 'default');
    const productId = req.params.productId;
    if (bucket.products[productId]) {
      delete bucket.products[productId];
      await persistDb();
      broadcastWorkspaceEvent(bucket.workspace.id, 'products_updated');
    }
    res.json({ ok: true });
  });

  app.post('/api/workspaces/:wsId/products/delete-batch', async (req: Request, res: Response) => {
    const bucket = getOrCreateBucket(req.params.wsId || 'default');
    const body = req.body as { ids?: string[]; all?: boolean };
    let deleted = 0;

    if (body.all) {
      deleted = Object.keys(bucket.products).length;
      bucket.products = {};
    } else if (Array.isArray(body.ids)) {
      for (const id of body.ids) {
        if (bucket.products[id]) {
          delete bucket.products[id];
          deleted++;
        }
      }
    }

    await persistDb();
    broadcastWorkspaceEvent(bucket.workspace.id, 'products_updated');
    res.json({ deleted });
  });

  // Damage logs
  app.get('/api/workspaces/:wsId/damage-logs', (req: Request, res: Response) => {
    const bucket = getOrCreateBucket(req.params.wsId || 'default');
    const date = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const logs = Object.values(bucket.damageLogs)
      .filter((log) => (!date ? true : log.reportDate === date))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    res.json(logs);
  });

  app.post('/api/workspaces/:wsId/damage-logs', async (req: Request, res: Response) => {
    const bucket = getOrCreateBucket(req.params.wsId || 'default');
    const body = req.body as Partial<DamageLogRecord>;

    const quantity = Math.max(0, Math.min(1000000, Number(body.quantity) || 0));
    const cases = Math.max(0, Math.min(100000, Number(body.cases) || 0));
    if (quantity <= 0 && cases <= 0) {
      res.status(400).json({ error: 'กรุณาระบุจำนวนสินค้าหรือจำนวนหีบอย่างน้อย 1 รายการ' });
      return;
    }

    const dispatchHouse = String(body.dispatchHouse ?? '').trim().slice(0, 80);
    if (!dispatchHouse) {
      res.status(400).json({ error: 'กรุณาระบุบ้านจ่าย' });
      return;
    }

    const productName = String(body.productName ?? '').trim().slice(0, 200);
    if (!productName) {
      res.status(400).json({ error: 'กรุณาระบุชื่อสินค้า' });
      return;
    }

    const reportDate = String(body.reportDate ?? '').trim();
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(reportDate)) {
      res.status(400).json({ error: 'รูปแบบวันที่รายงานไม่ถูกต้อง' });
      return;
    }

    const rawExpiry = String(body.expiryDate ?? '').trim();
    const expiryDate = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(rawExpiry) ? rawExpiry : '';

    const now = new Date().toISOString();
    const id = `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const record: DamageLogRecord = {
      id,
      barcode: String(body.barcode ?? '-').trim().slice(0, 64) || '-',
      productCode: String(body.productCode ?? '-').trim().slice(0, 64) || '-',
      productName,
      quantity,
      cases,
      dispatchHouse,
      expiryDate,
      reason: String(body.reason ?? '').trim().slice(0, 200),
      unit: String(body.unit ?? 'ชิ้น').trim().slice(0, 40) || 'ชิ้น',
      reportDate,
      recordedByName: String(body.recordedByName ?? 'ผู้ปฏิบัติงาน').trim().slice(0, 100) || 'ผู้ปฏิบัติงาน',
      createdAt: now,
      updatedAt: now,
    };

    bucket.damageLogs[id] = record;
    await persistDb();
    broadcastWorkspaceEvent(bucket.workspace.id, 'logs_updated');
    res.status(201).json(record);
  });

  app.patch('/api/workspaces/:wsId/damage-logs/:logId', async (req: Request, res: Response) => {
    const bucket = getOrCreateBucket(req.params.wsId || 'default');
    const existing = bucket.damageLogs[req.params.logId];
    if (!existing) {
      res.status(404).json({ error: 'ไม่พบรายการบันทึกที่ต้องการแก้ไข' });
      return;
    }

    const body = req.body as Partial<DamageLogRecord>;
    const quantity =
      body.quantity !== undefined
        ? Math.max(0, Math.min(1000000, Number(body.quantity) || 0))
        : existing.quantity;
    const cases =
      body.cases !== undefined
        ? Math.max(0, Math.min(100000, Number(body.cases) || 0))
        : existing.cases;
    if (quantity <= 0 && cases <= 0) {
      res.status(400).json({ error: 'จำนวนหรือหีบต้องมากกว่า 0' });
      return;
    }

    const updated: DamageLogRecord = {
      ...existing,
      quantity,
      cases,
      dispatchHouse:
        typeof body.dispatchHouse === 'string' && body.dispatchHouse.trim()
          ? body.dispatchHouse.trim().slice(0, 80)
          : existing.dispatchHouse,
      expiryDate:
        typeof body.expiryDate === 'string'
          ? (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(body.expiryDate.trim())
              ? body.expiryDate.trim()
              : '')
          : existing.expiryDate || '',
      reason:
        typeof body.reason === 'string' ? body.reason.trim().slice(0, 200) : existing.reason,
      reportDate:
        typeof body.reportDate === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(body.reportDate)
          ? body.reportDate
          : existing.reportDate,
      updatedAt: new Date().toISOString(),
    };

    bucket.damageLogs[existing.id] = updated;
    await persistDb();
    broadcastWorkspaceEvent(bucket.workspace.id, 'logs_updated');
    res.json(updated);
  });

  app.delete('/api/workspaces/:wsId/damage-logs/:logId', async (req: Request, res: Response) => {
    const bucket = getOrCreateBucket(req.params.wsId || 'default');
    if (bucket.damageLogs[req.params.logId]) {
      delete bucket.damageLogs[req.params.logId];
      await persistDb();
      broadcastWorkspaceEvent(bucket.workspace.id, 'logs_updated');
    }
    res.json({ ok: true });
  });

  // Frontend middleware / static serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ScanDamage online server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
