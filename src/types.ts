export const BLUEPRINT_LIMITS = {
  WORKSPACE_NAME_MAX: 100,
  DISPATCH_HOUSES_MAX: 30,
  DISPATCH_HOUSE_LEN_MAX: 80,
  BARCODE_MAX: 64,
  PRODUCT_CODE_MAX: 64,
  PRODUCT_NAME_MAX: 200,
  UNIT_MAX: 40,
  CATEGORY_MAX: 80,
  REASON_MAX: 200,
  DISPLAY_NAME_MAX: 100,
  QUANTITY_MAX: 1000000,
  CASES_MAX: 100000,
  DATE_REGEX: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
} as const;

export interface Workspace {
  id: string;
  name: string;
  dispatchHouses: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface Product {
  id: string;
  barcode: string;
  productCode: string;
  productName: string;
  unit: string;
  category: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProductDraft {
  barcode: string;
  productCode: string;
  productName: string;
  unit: string;
  category: string;
}

export interface DamageLog {
  id: string;
  barcode: string;
  productCode: string;
  productName: string;
  quantity: number;
  cases: number;
  dispatchHouse: string;
  expiryDate?: string; // YYYY-MM-DD or empty
  reason: string;
  unit: string;
  reportDate: string; // YYYY-MM-DD
  recordedByName: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface DamageLogInput {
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
}

export interface DailySkuSummary {
  key: string;
  barcode: string;
  productCode: string;
  productName: string;
  unit: string;
  totalQuantity: number;
  totalCases: number;
  entryCount: number;
  dispatchHouses: string[];
}

export type AppTab = 'scan' | 'report' | 'catalog' | 'link';
