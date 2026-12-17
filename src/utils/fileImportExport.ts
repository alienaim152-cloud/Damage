import * as XLSX from 'xlsx';
import { BLUEPRINT_LIMITS, type DailySkuSummary, type DamageLog, type ProductDraft } from '../types';

const BARCODE_KEYS = [
  'barcode',
  'bar_code',
  'barcodeno',
  'บาร์โค้ด',
  'รหัสบาร์โค้ด',
  'บาร์โค้ดสินค้า',
  'หมายเลขบาร์โค้ด',
  'ean',
  'ean13',
  'upc',
  'gtin',
];
const CODE_KEYS = [
  'productcode',
  'product_code',
  'sku',
  'code',
  'itemcode',
  'item_code',
  'material',
  'รหัสสินค้า',
  'รหัส',
  'รหัสวัสดุ',
];
const NAME_KEYS = [
  'productname',
  'product_name',
  'itemname',
  'item_name',
  'name',
  'title',
  'description',
  'ชื่อสินค้า',
  'รายการสินค้า',
  'รายการ',
  'รายละเอียดสินค้า',
  'สินค้า',
  'ชื่อ',
];
const UNIT_KEYS = ['unit', 'uom', 'หน่วย', 'หน่วยนับ', 'หน่วยสินค้า'];
const CATEGORY_KEYS = ['category', 'group', 'type', 'หมวดหมู่', 'ประเภท', 'กลุ่มสินค้า', 'หมวด'];

function normalizeHeader(header: unknown): string {
  return String(header ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_.:()/]+/g, '');
}

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    return Number.isInteger(val) ? val.toFixed(0) : String(val);
  }
  return String(val).trim();
}

function matchHeaderColumn(headers: string[], candidates: string[]): number {
  const candidateSet = new Set(candidates.map(normalizeHeader));
  // Exact match first
  for (let i = 0; i < headers.length; i++) {
    if (candidateSet.has(headers[i])) return i;
  }
  // Partial contains match fallback
  for (let i = 0; i < headers.length; i++) {
    if (!headers[i]) continue;
    for (const cand of candidateSet) {
      if (cand.length >= 3 && (headers[i].includes(cand) || cand.includes(headers[i]))) {
        return i;
      }
    }
  }
  return -1;
}

export interface ParsedImportResult {
  products: ProductDraft[];
  skippedRows: number;
  totalRows: number;
}

export async function parseProductFile(file: File): Promise<ParsedImportResult> {
  const buffer = await file.arrayBuffer();
  const isCsv = file.name.toLowerCase().endsWith('.csv') || file.type === 'text/csv';

  let workbook: XLSX.WorkBook;
  if (isCsv) {
    let csvText: string;
    try {
      csvText = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      // Fallback for Thai ANSI CSVs (TIS-620 / Windows-874)
      csvText = new TextDecoder('windows-874').decode(buffer);
    }
    workbook = XLSX.read(csvText, { type: 'string', raw: true });
  } else {
    workbook = XLSX.read(buffer, { type: 'array', raw: true });
  }

  // Pick first non-empty sheet
  const targetSheetName =
    workbook.SheetNames.find((name) => {
      const sheet = workbook.Sheets[name];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
      return rows.some((r) => r.some((cell) => cellToString(cell) !== ''));
    }) || workbook.SheetNames[0];

  if (!targetSheetName) {
    throw new Error('ไม่พบข้อมูลชีตในไฟล์ที่อัปโหลด');
  }

  const sheet = workbook.Sheets[targetSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true });

  if (matrix.length === 0) {
    throw new Error('ไฟล์ไม่มีรายการข้อมูลสินค้า');
  }

  // Search top 10 rows for a recognizable header row
  let headerRowIdx = -1;
  let colMap = {
    barcode: -1,
    productCode: -1,
    productName: -1,
    unit: -1,
    category: -1,
  };

  const scanLimit = Math.min(matrix.length, 10);
  for (let r = 0; r < scanLimit; r++) {
    const normalizedRow = matrix[r].map(normalizeHeader);
    const bcIdx = matchHeaderColumn(normalizedRow, BARCODE_KEYS);
    const codeIdx = matchHeaderColumn(normalizedRow, CODE_KEYS);
    const nameIdx = matchHeaderColumn(normalizedRow, NAME_KEYS);

    if (bcIdx !== -1 || codeIdx !== -1 || nameIdx !== -1) {
      const matchedCount = [bcIdx, codeIdx, nameIdx].filter((i) => i !== -1).length;
      if (matchedCount >= 2 || (bcIdx !== -1 && nameIdx !== -1) || (codeIdx !== -1 && nameIdx !== -1)) {
        headerRowIdx = r;
        colMap = {
          barcode: bcIdx,
          productCode: codeIdx,
          productName: nameIdx,
          unit: matchHeaderColumn(normalizedRow, UNIT_KEYS),
          category: matchHeaderColumn(normalizedRow, CATEGORY_KEYS),
        };
        break;
      }
    }
  }

  // If no header row found, assume positional columns starting from row 0 (or skip row 0 if it looks like text header)
  const startRow = headerRowIdx !== -1 ? headerRowIdx + 1 : 0;
  if (headerRowIdx === -1) {
    colMap = {
      barcode: 0,
      productCode: 1,
      productName: 2,
      unit: 3,
      category: 4,
    };
  }

  const deduped = new Map<string, ProductDraft>();
  let skippedRows = 0;
  let totalDataRows = 0;

  for (let r = startRow; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row || row.every((cell) => cellToString(cell) === '')) {
      continue; // ignore completely blank rows
    }
    totalDataRows++;

    let barcode = colMap.barcode >= 0 ? cellToString(row[colMap.barcode]) : '';
    let productCode = colMap.productCode >= 0 ? cellToString(row[colMap.productCode]) : '';
    let productName = colMap.productName >= 0 ? cellToString(row[colMap.productName]) : '';
    const unit = colMap.unit >= 0 ? cellToString(row[colMap.unit]) : '';
    const category = colMap.category >= 0 ? cellToString(row[colMap.category]) : '';

    // Fallbacks so valid items with partial columns are never dropped
    if (!barcode && productCode) {
      barcode = productCode;
    }
    if (!productCode && barcode) {
      productCode = barcode;
    }
    if (!productName && (productCode || barcode)) {
      productName = productCode || barcode;
    }

    if (!barcode || !productName) {
      skippedRows++;
      continue;
    }

    const cleanBarcode = barcode.slice(0, BLUEPRINT_LIMITS.BARCODE_MAX);
    const cleanCode = (productCode || cleanBarcode).slice(0, BLUEPRINT_LIMITS.PRODUCT_CODE_MAX);
    const cleanName = productName.slice(0, BLUEPRINT_LIMITS.PRODUCT_NAME_MAX);
    const cleanUnit = (unit || 'ชิ้น').slice(0, BLUEPRINT_LIMITS.UNIT_MAX);
    const cleanCategory = category.slice(0, BLUEPRINT_LIMITS.CATEGORY_MAX);

    // Key by barcode + productCode so distinct SKUs sharing a barcode are all preserved
    const uniqueKey = `${cleanBarcode}__${cleanCode}`;
    deduped.set(uniqueKey, {
      barcode: cleanBarcode,
      productCode: cleanCode,
      productName: cleanName,
      unit: cleanUnit,
      category: cleanCategory,
    });
  }

  return {
    products: Array.from(deduped.values()),
    skippedRows,
    totalRows: totalDataRows,
  };
}

export const SAMPLE_PRODUCTS: ProductDraft[] = [
  {
    barcode: '8850123456789',
    productCode: 'FG-1001',
    productName: 'น้ำดื่มบริสุทธิ์ 600 มล. (แพ็ค 12)',
    unit: 'ขวด',
    category: 'เครื่องดื่ม',
  },
  {
    barcode: '8850987654321',
    productCode: 'FG-1002',
    productName: 'นมยูเอชที รสจืด 225 มล.',
    unit: 'กล่อง',
    category: 'นมและผลิตภัณฑ์',
  },
  {
    barcode: '8851122334455',
    productCode: 'FG-2040',
    productName: 'น้ำมันพืชถั่วเหลือง 1 ลิตร',
    unit: 'ขวด',
    category: 'เครื่องปรุง',
  },
  {
    barcode: '8852233445566',
    productCode: 'FG-3015',
    productName: 'บะหมี่กึ่งสำเร็จรูป รสต้มยำกุ้ง',
    unit: 'ซอง',
    category: 'อาหารแห้ง',
  },
  {
    barcode: '8853344556677',
    productCode: 'FG-4088',
    productName: 'ผงซักฟอกสูตรเข้มข้น 900 กรัม',
    unit: 'ถุง',
    category: 'ของใช้ในบ้าน',
  },
];

export function downloadSampleTemplate(): void {
  const rows = SAMPLE_PRODUCTS.map((item) => ({
    บาร์โค้ด: item.barcode,
    รหัสสินค้า: item.productCode,
    ชื่อสินค้า: item.productName,
    หน่วยนับ: item.unit,
    หมวดหมู่: item.category,
  }));
  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet['!cols'] = [
    { wch: 18 },
    { wch: 14 },
    { wch: 36 },
    { wch: 12 },
    { wch: 18 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'ฐานข้อมูลสินค้า');
  XLSX.writeFile(workbook, 'template_product_database.xlsx');
}

export function exportDailyReportExcel(
  logs: DamageLog[],
  summaryRows: DailySkuSummary[],
  reportDate: string,
  workspaceName: string,
  dispatchHouseFilter: string,
): void {
  const summarySheetData = summaryRows.map((row, idx) => ({
    ลำดับ: idx + 1,
    บาร์โค้ด: row.barcode,
    รหัสสินค้า: row.productCode,
    ชื่อสินค้า: row.productName,
    รวมจำนวน: row.totalQuantity,
    หน่วยนับ: row.unit || 'ชิ้น',
    รวมหีบ: row.totalCases,
    จำนวนครั้งที่บันทึก: row.entryCount,
    บ้านจ่าย: row.dispatchHouses.join(', '),
  }));

  const detailSheetData = logs.map((log, idx) => ({
    ลำดับ: idx + 1,
    วันที่รายงาน: log.reportDate,
    เวลา: log.createdAt ? new Date(log.createdAt).toLocaleTimeString('th-TH', { hour12: false }) : '-',
    บ้านจ่าย: log.dispatchHouse,
    บาร์โค้ด: log.barcode,
    รหัสสินค้า: log.productCode,
    ชื่อสินค้า: log.productName,
    จำนวน: log.quantity,
    หน่วยนับ: log.unit || 'ชิ้น',
    หีบ: log.cases,
    วันหมดอายุ: log.expiryDate || '-',
    สาเหตุ: log.reason || '-',
    ผู้บันทึก: log.recordedByName,
  }));

  const workbook = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet(summarySheetData);
  wsSummary['!cols'] = [
    { wch: 8 },
    { wch: 18 },
    { wch: 14 },
    { wch: 34 },
    { wch: 12 },
    { wch: 10 },
    { wch: 10 },
    { wch: 16 },
    { wch: 24 },
  ];

  const wsDetail = XLSX.utils.json_to_sheet(detailSheetData);
  wsDetail['!cols'] = [
    { wch: 8 },
    { wch: 14 },
    { wch: 12 },
    { wch: 16 },
    { wch: 18 },
    { wch: 14 },
    { wch: 34 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 22 },
    { wch: 18 },
  ];

  XLSX.utils.book_append_sheet(workbook, wsSummary, 'สรุปรายสินค้า');
  XLSX.utils.book_append_sheet(workbook, wsDetail, 'รายการบันทึกทั้งหมด');

  const safeZone = dispatchHouseFilter === 'ALL' ? 'all' : dispatchHouseFilter.replace(/\s+/g, '_');
  const safeWs = workspaceName.replace(/[^\w\u0E00-\u0E7F]+/g, '_').slice(0, 24);
  XLSX.writeFile(workbook, `damaged_report_${reportDate}_${safeZone}_${safeWs}.xlsx`);
}

export function exportDailyReportCsv(logs: DamageLog[], reportDate: string): void {
  const headers = [
    'ลำดับ',
    'วันที่รายงาน',
    'บ้านจ่าย',
    'บาร์โค้ด',
    'รหัสสินค้า',
    'ชื่อสินค้า',
    'จำนวน',
    'หน่วยนับ',
    'หีบ',
    'วันหมดอายุ',
    'สาเหตุ',
    'ผู้บันทึก',
  ];

  const escapeCsv = (val: string | number) => {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [headers.join(',')];
  logs.forEach((log, idx) => {
    lines.push(
      [
        idx + 1,
        log.reportDate,
        log.dispatchHouse,
        log.barcode,
        log.productCode,
        log.productName,
        log.quantity,
        log.unit || 'ชิ้น',
        log.cases,
        log.expiryDate || '',
        log.reason || '',
        log.recordedByName,
      ]
        .map(escapeCsv)
        .join(','),
    );
  });

  const bom = '\uFEFF';
  const blob = new Blob([bom + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `damaged_report_${reportDate}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
