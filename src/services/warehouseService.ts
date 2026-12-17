import {
  BLUEPRINT_LIMITS,
  type DamageLog,
  type DamageLogInput,
  type Product,
  type ProductDraft,
  type Workspace,
} from '../types';

async function apiRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `เกิดข้อผิดพลาด (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) msg = data.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export async function fetchWorkspace(workspaceId: string): Promise<Workspace> {
  return apiRequest<Workspace>(`/api/workspaces/${encodeURIComponent(workspaceId)}`);
}

export async function updateWorkspaceSettings(
  workspaceId: string,
  name: string,
  dispatchHouses: string[],
): Promise<Workspace> {
  return apiRequest<Workspace>(`/api/workspaces/${encodeURIComponent(workspaceId)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      name: name.trim().slice(0, BLUEPRINT_LIMITS.WORKSPACE_NAME_MAX),
      dispatchHouses: dispatchHouses
        .map((h) => h.trim().slice(0, BLUEPRINT_LIMITS.DISPATCH_HOUSE_LEN_MAX))
        .filter(Boolean)
        .slice(0, BLUEPRINT_LIMITS.DISPATCH_HOUSES_MAX),
    }),
  });
}

export async function fetchProducts(workspaceId: string): Promise<Product[]> {
  return apiRequest<Product[]>(`/api/workspaces/${encodeURIComponent(workspaceId)}/products`);
}

export async function upsertProductsBatch(
  workspaceId: string,
  items: ProductDraft[],
  onProgress?: (processed: number, total: number) => void,
): Promise<{ created: number; updated: number }> {
  const CHUNK_SIZE = 1000;
  let created = 0;
  let updated = 0;

  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const chunk = items.slice(i, i + CHUNK_SIZE);
    const res = await apiRequest<{ created: number; updated: number }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/products/batch`,
      {
        method: 'POST',
        body: JSON.stringify({ items: chunk }),
      },
    );
    created += res.created;
    updated += res.updated;
    onProgress?.(Math.min(i + chunk.length, items.length), items.length);
  }

  return { created, updated };
}

export async function deleteProduct(workspaceId: string, productId: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/products/${encodeURIComponent(productId)}`,
    { method: 'DELETE' },
  );
}

export async function deleteProductsBatch(
  workspaceId: string,
  productIds: string[],
  onProgress?: (deleted: number, total: number) => void,
): Promise<void> {
  const CHUNK_SIZE = 1000;
  for (let i = 0; i < productIds.length; i += CHUNK_SIZE) {
    const chunk = productIds.slice(i, i + CHUNK_SIZE);
    await apiRequest<{ deleted: number }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/products/delete-batch`,
      {
        method: 'POST',
        body: JSON.stringify({ ids: chunk }),
      },
    );
    onProgress?.(Math.min(i + chunk.length, productIds.length), productIds.length);
  }
}

export async function clearAllProducts(
  workspaceId: string,
  onProgress?: (deleted: number, total: number) => void,
  totalCount = 0,
): Promise<void> {
  await apiRequest<{ deleted: number }>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/products/delete-batch`,
    {
      method: 'POST',
      body: JSON.stringify({ all: true }),
    },
  );
  onProgress?.(totalCount, totalCount);
}

export async function fetchDailyDamageLogs(
  workspaceId: string,
  reportDate: string,
): Promise<DamageLog[]> {
  return apiRequest<DamageLog[]>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/damage-logs?date=${encodeURIComponent(reportDate)}`,
  );
}

export async function createDamageLog(
  workspaceId: string,
  input: DamageLogInput,
): Promise<DamageLog> {
  const quantity = Math.max(0, Math.min(BLUEPRINT_LIMITS.QUANTITY_MAX, Number(input.quantity) || 0));
  const cases = Math.max(0, Math.min(BLUEPRINT_LIMITS.CASES_MAX, Number(input.cases) || 0));
  if (quantity <= 0 && cases <= 0) {
    throw new Error('กรุณาระบุจำนวนสินค้าหรือจำนวนหีบอย่างน้อย 1 รายการ');
  }
  const dispatchHouse = input.dispatchHouse.trim().slice(0, BLUEPRINT_LIMITS.DISPATCH_HOUSE_LEN_MAX);
  if (!dispatchHouse) {
    throw new Error('กรุณาระบุบ้านจ่าย');
  }

  return apiRequest<DamageLog>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/damage-logs`,
    {
      method: 'POST',
      body: JSON.stringify({
        ...input,
        quantity,
        cases,
        dispatchHouse,
      }),
    },
  );
}

export async function updateDamageLog(
  workspaceId: string,
  logId: string,
  updates: {
    quantity: number;
    cases: number;
    dispatchHouse: string;
    expiryDate?: string;
    reason: string;
    reportDate: string;
  },
): Promise<DamageLog> {
  return apiRequest<DamageLog>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/damage-logs/${encodeURIComponent(logId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(updates),
    },
  );
}

export async function deleteDamageLog(workspaceId: string, logId: string): Promise<void> {
  await apiRequest<{ ok: boolean }>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/damage-logs/${encodeURIComponent(logId)}`,
    { method: 'DELETE' },
  );
}

export function subscribeWorkspaceStream(
  workspaceId: string,
  handlers: {
    onWorkspaceUpdated: () => void;
    onProductsUpdated: () => void;
    onLogsUpdated: () => void;
  },
): () => void {
  const es = new EventSource(`/api/workspaces/${encodeURIComponent(workspaceId)}/stream`);
  es.addEventListener('workspace_updated', handlers.onWorkspaceUpdated);
  es.addEventListener('products_updated', handlers.onProductsUpdated);
  es.addEventListener('logs_updated', handlers.onLogsUpdated);
  return () => es.close();
}
